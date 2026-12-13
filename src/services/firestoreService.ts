import { User as FirebaseUser } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../firebase';
import {
  BLUEPRINT_LIMITS,
  generateSafeId,
  isValidDateStr,
  isValidHexColor,
  isValidId,
  sanitizeText,
} from '../lib/validation';
import { waitForPendingRegistration } from './authService';
import {
  Comment,
  DemoAccount,
  DemoCurrency,
  DemoTrade,
  DemoTradeSide,
  Project,
  ProjectMember,
  ProjectMemberRole,
  Tag,
  Task,
  TaskStatus,
  TaskTag,
  UserDirectory,
  UserPrivate,
  UserRole,
} from '../types';

const BOOTSTRAPPED_ADMIN_EMAIL = 'mr.burntxsquad219@gmail.com';

export async function syncUserProfile(firebaseUser: FirebaseUser): Promise<{
  privateUser: UserPrivate;
  directoryUser: UserDirectory;
}> {
  await waitForPendingRegistration(auth);

  const uid = firebaseUser.uid;
  if (!isValidId(uid)) {
    throw new Error('Invalid user ID.');
  }

  const userRef = doc(db, 'users', uid);
  const dirRef = doc(db, 'directory', uid);

  let existingPrivate: UserPrivate | null = null;
  let existingDir: UserDirectory | null = null;

  try {
    const snap = await getDoc(userRef);
    if (snap.exists()) {
      existingPrivate = snap.data() as UserPrivate;
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `users/${uid}`);
  }

  try {
    const dirSnap = await getDoc(dirRef);
    if (dirSnap.exists()) {
      existingDir = dirSnap.data() as UserDirectory;
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `directory/${uid}`);
  }

  if (existingPrivate && existingDir) {
    return { privateUser: existingPrivate, directoryUser: existingDir };
  }

  const email = sanitizeText(
    firebaseUser.email || `${uid}@oauth.fieldline.local`,
    BLUEPRINT_LIMITS.EMAIL_MAX
  );
  const fallbackName = email.split('@')[0] || 'Workspace Member';
  const displayName = sanitizeText(
    firebaseUser.displayName || fallbackName,
    BLUEPRINT_LIMITS.DISPLAY_NAME_MAX
  );
  const avatarUrl = firebaseUser.photoURL
    ? sanitizeText(firebaseUser.photoURL, BLUEPRINT_LIMITS.AVATAR_URL_MAX)
    : undefined;
  const initialRole: UserRole =
    firebaseUser.email === BOOTSTRAPPED_ADMIN_EMAIL && firebaseUser.emailVerified
      ? 'admin'
      : 'member';

  if (!existingPrivate) {
    try {
      await setDoc(userRef, {
        uid,
        email,
        displayName,
        ...(avatarUrl ? { avatarUrl } : {}),
        role: initialRole,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `users/${uid}`);
    }
  }

  if (!existingDir) {
    try {
      await setDoc(dirRef, {
        uid,
        displayName,
        ...(avatarUrl ? { avatarUrl } : {}),
        role: existingPrivate?.role ?? initialRole,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `directory/${uid}`);
    }
  }

  try {
    const [uSnap, dSnap] = await Promise.all([getDoc(userRef), getDoc(dirRef)]);
    return {
      privateUser: uSnap.data() as UserPrivate,
      directoryUser: dSnap.data() as UserDirectory,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `users/${uid}`);
  }
}

export async function updateOwnProfile(
  uid: string,
  displayNameInput: string,
  avatarUrlInput: string
): Promise<void> {
  if (!isValidId(uid)) throw new Error('Invalid user ID.');
  const displayName = sanitizeText(displayNameInput, BLUEPRINT_LIMITS.DISPLAY_NAME_MAX);
  if (!displayName) throw new Error('Display name is required.');
  const avatarUrl = sanitizeText(avatarUrlInput, BLUEPRINT_LIMITS.AVATAR_URL_MAX);

  const batch = writeBatch(db);
  batch.update(doc(db, 'users', uid), {
    displayName,
    avatarUrl: avatarUrl ? avatarUrl : deleteField(),
    updatedAt: serverTimestamp(),
  });
  batch.update(doc(db, 'directory', uid), {
    displayName,
    avatarUrl: avatarUrl ? avatarUrl : deleteField(),
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${uid}`);
  }
}

export async function listAllDirectoryUsersAsAdmin(): Promise<UserDirectory[]> {
  try {
    const q = query(collection(db, 'directory'), limit(50));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as UserDirectory);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'directory');
  }
}

export async function updateUserRoleAsAdmin(uid: string, role: UserRole): Promise<void> {
  if (!isValidId(uid)) throw new Error('Invalid user ID.');
  const batch = writeBatch(db);
  batch.update(doc(db, 'users', uid), {
    role,
    updatedAt: serverTimestamp(),
  });
  batch.update(doc(db, 'directory', uid), {
    role,
    updatedAt: serverTimestamp(),
  });
  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${uid}`);
  }
}

export async function fetchUserProjects(uid: string): Promise<Project[]> {
  if (!isValidId(uid)) return [];
  const projectMap = new Map<string, Project>();

  try {
    const ownedQuery = query(
      collection(db, 'projects'),
      where('ownerId', '==', uid),
      limit(50)
    );
    const ownedSnap = await getDocs(ownedQuery);
    ownedSnap.docs.forEach((d) => {
      projectMap.set(d.id, { id: d.id, ...(d.data() as Omit<Project, 'id'>) });
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'projects');
  }

  try {
    const refsSnap = await getDocs(query(collection(db, 'users', uid, 'projectRefs'), limit(50)));
    const missingIds = refsSnap.docs
      .map((d) => d.id)
      .filter((pid) => isValidId(pid) && !projectMap.has(pid));

    await Promise.all(
      missingIds.map(async (pid) => {
        try {
          const pSnap = await getDoc(doc(db, 'projects', pid));
          if (pSnap.exists()) {
            projectMap.set(pSnap.id, {
              id: pSnap.id,
              ...(pSnap.data() as Omit<Project, 'id'>),
            });
          }
        } catch {
          // Ignore stale project references where membership was revoked
        }
      })
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `users/${uid}/projectRefs`);
  }

  return Array.from(projectMap.values()).sort((a, b) => {
    const aMs = a.createdAt?.toMillis?.() ?? 0;
    const bMs = b.createdAt?.toMillis?.() ?? 0;
    return bMs - aMs;
  });
}

export async function createProjectWithOwner(params: {
  ownerId: string;
  ownerName: string;
  ownerAvatar?: string;
  name: string;
  description?: string;
  deadline?: string;
}): Promise<string> {
  const projectId = generateSafeId('proj');
  const name = sanitizeText(params.name, BLUEPRINT_LIMITS.PROJECT_NAME_MAX);
  const ownerName = sanitizeText(params.ownerName, BLUEPRINT_LIMITS.DISPLAY_NAME_MAX);
  const description = params.description
    ? sanitizeText(params.description, BLUEPRINT_LIMITS.PROJECT_DESC_MAX)
    : '';
  const deadline = params.deadline && isValidDateStr(params.deadline) ? params.deadline : '';

  if (!name) throw new Error('Project name is required.');
  if (!isValidId(params.ownerId)) throw new Error('Invalid owner ID.');

  const batch = writeBatch(db);
  batch.set(doc(db, 'projects', projectId), {
    name,
    ownerId: params.ownerId,
    ownerName,
    ...(description ? { description } : {}),
    ...(deadline ? { deadline } : {}),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'projects', projectId, 'members', params.ownerId), {
    projectId,
    userId: params.ownerId,
    displayName: ownerName,
    ...(params.ownerAvatar ? { avatarUrl: sanitizeText(params.ownerAvatar, BLUEPRINT_LIMITS.AVATAR_URL_MAX) } : {}),
    role: 'owner' as ProjectMemberRole,
    addedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'users', params.ownerId, 'projectRefs', projectId), {
    projectId,
    userId: params.ownerId,
    role: 'owner' as ProjectMemberRole,
    addedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
    return projectId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `projects/${projectId}`);
  }
}

export async function updateProject(
  projectId: string,
  updates: { name: string; description?: string; deadline?: string }
): Promise<void> {
  if (!isValidId(projectId)) throw new Error('Invalid project ID.');
  const name = sanitizeText(updates.name, BLUEPRINT_LIMITS.PROJECT_NAME_MAX);
  if (!name) throw new Error('Project name is required.');
  const description = updates.description
    ? sanitizeText(updates.description, BLUEPRINT_LIMITS.PROJECT_DESC_MAX)
    : '';
  const deadline = updates.deadline && isValidDateStr(updates.deadline) ? updates.deadline : '';

  try {
    await updateDoc(doc(db, 'projects', projectId), {
      name,
      description: description ? description : deleteField(),
      deadline: deadline ? deadline : deleteField(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `projects/${projectId}`);
  }
}

export async function deleteProjectCascade(projectId: string, ownerId: string): Promise<void> {
  if (!isValidId(projectId)) throw new Error('Invalid project ID.');

  try {
    const [tasksSnap, tagsSnap, taskTagsSnap, membersSnap] = await Promise.all([
      getDocs(query(collection(db, 'projects', projectId, 'tasks'), limit(100))),
      getDocs(query(collection(db, 'projects', projectId, 'tags'), limit(100))),
      getDocs(query(collection(db, 'projects', projectId, 'taskTags'), limit(200))),
      getDocs(query(collection(db, 'projects', projectId, 'members'), limit(100))),
    ]);

    for (const taskDoc of tasksSnap.docs) {
      const commentsSnap = await getDocs(
        query(collection(db, 'projects', projectId, 'tasks', taskDoc.id, 'comments'), limit(100))
      );
      for (const cDoc of commentsSnap.docs) {
        await deleteDoc(cDoc.ref);
      }
      await deleteDoc(taskDoc.ref);
    }

    for (const ttDoc of taskTagsSnap.docs) {
      await deleteDoc(ttDoc.ref);
    }
    for (const tagDoc of tagsSnap.docs) {
      await deleteDoc(tagDoc.ref);
    }

    for (const mDoc of membersSnap.docs) {
      const memberData = mDoc.data() as ProjectMember;
      try {
        await deleteDoc(doc(db, 'users', memberData.userId, 'projectRefs', projectId));
      } catch {
        // Ignore if ref already absent
      }
      if (memberData.userId !== ownerId) {
        await deleteDoc(mDoc.ref);
      }
    }

    const finalBatch = writeBatch(db);
    finalBatch.delete(doc(db, 'projects', projectId, 'members', ownerId));
    finalBatch.delete(doc(db, 'projects', projectId));
    await finalBatch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `projects/${projectId}`);
  }
}

export async function addProjectMemberByUid(
  projectId: string,
  targetUid: string,
  role: 'editor' | 'viewer'
): Promise<UserDirectory> {
  const cleanUid = targetUid.trim();
  if (!isValidId(projectId) || !isValidId(cleanUid)) {
    throw new Error('Please enter a valid User ID.');
  }

  let dirSnap;
  try {
    dirSnap = await getDoc(doc(db, 'directory', cleanUid));
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `directory/${cleanUid}`);
  }

  if (!dirSnap.exists()) {
    throw new Error('No registered user found with that User ID.');
  }

  const targetUser = dirSnap.data() as UserDirectory;
  const batch = writeBatch(db);
  batch.set(doc(db, 'projects', projectId, 'members', cleanUid), {
    projectId,
    userId: cleanUid,
    displayName: sanitizeText(targetUser.displayName, BLUEPRINT_LIMITS.DISPLAY_NAME_MAX),
    ...(targetUser.avatarUrl
      ? { avatarUrl: sanitizeText(targetUser.avatarUrl, BLUEPRINT_LIMITS.AVATAR_URL_MAX) }
      : {}),
    role,
    addedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'users', cleanUid, 'projectRefs', projectId), {
    projectId,
    userId: cleanUid,
    role,
    addedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
    return targetUser;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `projects/${projectId}/members/${cleanUid}`);
  }
}

export async function updateProjectMemberRole(
  projectId: string,
  memberUid: string,
  role: 'editor' | 'viewer'
): Promise<void> {
  if (!isValidId(projectId) || !isValidId(memberUid)) throw new Error('Invalid ID.');
  const batch = writeBatch(db);
  batch.update(doc(db, 'projects', projectId, 'members', memberUid), { role });
  batch.update(doc(db, 'users', memberUid, 'projectRefs', projectId), { role });
  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `projects/${projectId}/members/${memberUid}`);
  }
}

export async function removeProjectMember(projectId: string, memberUid: string): Promise<void> {
  if (!isValidId(projectId) || !isValidId(memberUid)) throw new Error('Invalid ID.');
  const batch = writeBatch(db);
  batch.delete(doc(db, 'projects', projectId, 'members', memberUid));
  batch.delete(doc(db, 'users', memberUid, 'projectRefs', projectId));
  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `projects/${projectId}/members/${memberUid}`);
  }
}

export async function createTask(params: {
  projectId: string;
  title: string;
  status: TaskStatus;
  description?: string;
  dueDate?: string;
  assigneeId: string;
  assigneeName: string;
  createdBy: string;
}): Promise<string> {
  if (!isValidId(params.projectId) || !isValidId(params.assigneeId) || !isValidId(params.createdBy)) {
    throw new Error('Invalid task identifiers.');
  }
  const taskId = generateSafeId('task');
  const title = sanitizeText(params.title, BLUEPRINT_LIMITS.TASK_TITLE_MAX);
  if (!title) throw new Error('Task title is required.');

  const description = params.description
    ? sanitizeText(params.description, BLUEPRINT_LIMITS.TASK_DESC_MAX)
    : '';
  const dueDate = params.dueDate && isValidDateStr(params.dueDate) ? params.dueDate : '';
  const assigneeName = sanitizeText(params.assigneeName, BLUEPRINT_LIMITS.DISPLAY_NAME_MAX);

  try {
    await setDoc(doc(db, 'projects', params.projectId, 'tasks', taskId), {
      title,
      status: params.status,
      ...(description ? { description } : {}),
      ...(dueDate ? { dueDate } : {}),
      projectId: params.projectId,
      assigneeId: params.assigneeId,
      assigneeName,
      createdBy: params.createdBy,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return taskId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `projects/${params.projectId}/tasks/${taskId}`);
  }
}

export async function updateTask(
  projectId: string,
  taskId: string,
  updates: {
    title: string;
    status: TaskStatus;
    description?: string;
    dueDate?: string;
    assigneeId: string;
    assigneeName: string;
  }
): Promise<void> {
  if (!isValidId(projectId) || !isValidId(taskId) || !isValidId(updates.assigneeId)) {
    throw new Error('Invalid task identifiers.');
  }
  const title = sanitizeText(updates.title, BLUEPRINT_LIMITS.TASK_TITLE_MAX);
  if (!title) throw new Error('Task title is required.');

  const description = updates.description
    ? sanitizeText(updates.description, BLUEPRINT_LIMITS.TASK_DESC_MAX)
    : '';
  const dueDate = updates.dueDate && isValidDateStr(updates.dueDate) ? updates.dueDate : '';
  const assigneeName = sanitizeText(updates.assigneeName, BLUEPRINT_LIMITS.DISPLAY_NAME_MAX);

  try {
    await updateDoc(doc(db, 'projects', projectId, 'tasks', taskId), {
      title,
      status: updates.status,
      description: description ? description : deleteField(),
      dueDate: dueDate ? dueDate : deleteField(),
      assigneeId: updates.assigneeId,
      assigneeName,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `projects/${projectId}/tasks/${taskId}`);
  }
}

export async function updateTaskStatus(
  projectId: string,
  taskId: string,
  status: TaskStatus
): Promise<void> {
  if (!isValidId(projectId) || !isValidId(taskId)) throw new Error('Invalid task identifiers.');
  try {
    await updateDoc(doc(db, 'projects', projectId, 'tasks', taskId), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `projects/${projectId}/tasks/${taskId}`);
  }
}

export async function deleteTaskCascade(
  projectId: string,
  taskId: string,
  relatedTaskTagIds: string[]
): Promise<void> {
  if (!isValidId(projectId) || !isValidId(taskId)) throw new Error('Invalid task identifiers.');
  try {
    const commentsSnap = await getDocs(
      query(collection(db, 'projects', projectId, 'tasks', taskId, 'comments'), limit(100))
    );
    const batch = writeBatch(db);
    commentsSnap.docs.forEach((cDoc) => batch.delete(cDoc.ref));
    relatedTaskTagIds.forEach((ttId) => {
      if (isValidId(ttId)) {
        batch.delete(doc(db, 'projects', projectId, 'taskTags', ttId));
      }
    });
    batch.delete(doc(db, 'projects', projectId, 'tasks', taskId));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `projects/${projectId}/tasks/${taskId}`);
  }
}

export async function createComment(params: {
  projectId: string;
  taskId: string;
  userId: string;
  userName: string;
  userAvatar?: string;
  content: string;
}): Promise<string> {
  if (!isValidId(params.projectId) || !isValidId(params.taskId) || !isValidId(params.userId)) {
    throw new Error('Invalid comment identifiers.');
  }
  const content = sanitizeText(params.content, BLUEPRINT_LIMITS.COMMENT_MAX);
  if (!content) throw new Error('Comment cannot be empty.');
  const commentId = generateSafeId('cmt');

  try {
    await setDoc(doc(db, 'projects', params.projectId, 'tasks', params.taskId, 'comments', commentId), {
      content,
      createdAt: serverTimestamp(),
      taskId: params.taskId,
      projectId: params.projectId,
      userId: params.userId,
      userName: sanitizeText(params.userName, BLUEPRINT_LIMITS.DISPLAY_NAME_MAX),
      ...(params.userAvatar
        ? { userAvatar: sanitizeText(params.userAvatar, BLUEPRINT_LIMITS.AVATAR_URL_MAX) }
        : {}),
    });
    return commentId;
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.CREATE,
      `projects/${params.projectId}/tasks/${params.taskId}/comments/${commentId}`
    );
  }
}

export async function updateComment(
  projectId: string,
  taskId: string,
  commentId: string,
  contentInput: string
): Promise<void> {
  if (!isValidId(projectId) || !isValidId(taskId) || !isValidId(commentId)) {
    throw new Error('Invalid comment identifiers.');
  }
  const content = sanitizeText(contentInput, BLUEPRINT_LIMITS.COMMENT_MAX);
  if (!content) throw new Error('Comment cannot be empty.');

  try {
    await updateDoc(doc(db, 'projects', projectId, 'tasks', taskId, 'comments', commentId), {
      content,
    });
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `projects/${projectId}/tasks/${taskId}/comments/${commentId}`
    );
  }
}

export async function deleteComment(
  projectId: string,
  taskId: string,
  commentId: string
): Promise<void> {
  if (!isValidId(projectId) || !isValidId(taskId) || !isValidId(commentId)) {
    throw new Error('Invalid comment identifiers.');
  }
  try {
    await deleteDoc(doc(db, 'projects', projectId, 'tasks', taskId, 'comments', commentId));
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.DELETE,
      `projects/${projectId}/tasks/${taskId}/comments/${commentId}`
    );
  }
}

export async function createTag(params: {
  projectId: string;
  name: string;
  color: string;
  description?: string;
  createdBy: string;
}): Promise<string> {
  if (!isValidId(params.projectId) || !isValidId(params.createdBy)) {
    throw new Error('Invalid tag identifiers.');
  }
  const name = sanitizeText(params.name, BLUEPRINT_LIMITS.TAG_NAME_MAX);
  if (!name) throw new Error('Tag name is required.');
  if (!isValidHexColor(params.color)) throw new Error('Tag color must be a valid 6-digit hex color.');
  const description = params.description
    ? sanitizeText(params.description, BLUEPRINT_LIMITS.TAG_DESC_MAX)
    : '';
  const tagId = generateSafeId('tag');

  try {
    await setDoc(doc(db, 'projects', params.projectId, 'tags', tagId), {
      name,
      color: params.color,
      ...(description ? { description } : {}),
      projectId: params.projectId,
      createdBy: params.createdBy,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return tagId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `projects/${params.projectId}/tags/${tagId}`);
  }
}

export async function updateTag(
  projectId: string,
  tagId: string,
  updates: { name: string; color: string; description?: string }
): Promise<void> {
  if (!isValidId(projectId) || !isValidId(tagId)) throw new Error('Invalid tag identifiers.');
  const name = sanitizeText(updates.name, BLUEPRINT_LIMITS.TAG_NAME_MAX);
  if (!name) throw new Error('Tag name is required.');
  if (!isValidHexColor(updates.color)) throw new Error('Tag color must be a valid 6-digit hex color.');
  const description = updates.description
    ? sanitizeText(updates.description, BLUEPRINT_LIMITS.TAG_DESC_MAX)
    : '';

  try {
    await updateDoc(doc(db, 'projects', projectId, 'tags', tagId), {
      name,
      color: updates.color,
      description: description ? description : deleteField(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `projects/${projectId}/tags/${tagId}`);
  }
}

export async function deleteTagCascade(
  projectId: string,
  tagId: string,
  relatedTaskTagIds: string[]
): Promise<void> {
  if (!isValidId(projectId) || !isValidId(tagId)) throw new Error('Invalid tag identifiers.');
  try {
    const batch = writeBatch(db);
    relatedTaskTagIds.forEach((ttId) => {
      if (isValidId(ttId)) {
        batch.delete(doc(db, 'projects', projectId, 'taskTags', ttId));
      }
    });
    batch.delete(doc(db, 'projects', projectId, 'tags', tagId));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `projects/${projectId}/tags/${tagId}`);
  }
}

export async function attachTaskTag(params: {
  projectId: string;
  taskId: string;
  tagId: string;
  createdBy: string;
}): Promise<void> {
  if (
    !isValidId(params.projectId) ||
    !isValidId(params.taskId) ||
    !isValidId(params.tagId) ||
    !isValidId(params.createdBy)
  ) {
    throw new Error('Invalid task-tag identifiers.');
  }
  const taskTagId = `${params.taskId}__${params.tagId}`;
  try {
    await setDoc(doc(db, 'projects', params.projectId, 'taskTags', taskTagId), {
      taskId: params.taskId,
      tagId: params.tagId,
      projectId: params.projectId,
      createdBy: params.createdBy,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.CREATE,
      `projects/${params.projectId}/taskTags/${taskTagId}`
    );
  }
}

export async function detachTaskTag(
  projectId: string,
  taskId: string,
  tagId: string
): Promise<void> {
  if (!isValidId(projectId) || !isValidId(taskId) || !isValidId(tagId)) {
    throw new Error('Invalid task-tag identifiers.');
  }
  const taskTagId = `${taskId}__${tagId}`;
  try {
    await deleteDoc(doc(db, 'projects', projectId, 'taskTags', taskTagId));
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.DELETE,
      `projects/${projectId}/taskTags/${taskTagId}`
    );
  }
}

/**
 * Explicit user-triggered sample project seeding (<= 10 documents).
 * Creates 1 Project, 1 Member, 1 ProjectRef, 2 Tags, 3 Tasks, and 2 TaskTags.
 * Note: Task/Tag existence checks in taskTags rules require parent docs to exist before
 * taskTags are created, so we commit Project+Member+Tags+Tasks first, then TaskTags.
 */
export async function seedSampleProject(user: UserDirectory): Promise<string> {
  const projectId = generateSafeId('proj');
  const tagBackendId = generateSafeId('tag');
  const tagDesignId = generateSafeId('tag');
  const task1Id = generateSafeId('task');
  const task2Id = generateSafeId('task');
  const task3Id = generateSafeId('task');

  const today = new Date();
  const plusDays = (days: number) => {
    const d = new Date(today);
    d.setDate(d.getDate() + days);
    return d.toISOString().slice(0, 10);
  };

  // Batch 1: Project + Owner Member + UserProjectRef
  const batch1 = writeBatch(db);
  batch1.set(doc(db, 'projects', projectId), {
    name: 'Q4 Customer Portal Launch',
    ownerId: user.uid,
    ownerName: user.displayName,
    description: 'Cross-functional rollout of the redesigned self-service customer workspace, audit logs, and billing controls.',
    deadline: plusDays(21),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch1.set(doc(db, 'projects', projectId, 'members', user.uid), {
    projectId,
    userId: user.uid,
    displayName: user.displayName,
    ...(user.avatarUrl ? { avatarUrl: user.avatarUrl } : {}),
    role: 'owner',
    addedAt: serverTimestamp(),
  });
  batch1.set(doc(db, 'users', user.uid, 'projectRefs', projectId), {
    projectId,
    userId: user.uid,
    role: 'owner',
    addedAt: serverTimestamp(),
  });

  try {
    await batch1.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `projects/${projectId}`);
  }

  // Batch 2: 2 Tags + 3 Tasks (parent project & member now exist)
  const batch2 = writeBatch(db);
  batch2.set(doc(db, 'projects', projectId, 'tags', tagBackendId), {
    name: 'API & Data',
    color: '#2563EB',
    description: 'Schema, security rules, and query endpoints',
    projectId,
    createdBy: user.uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch2.set(doc(db, 'projects', projectId, 'tags', tagDesignId), {
    name: 'Interface',
    color: '#0D9488',
    description: 'Layout polish, accessibility, and responsive checks',
    projectId,
    createdBy: user.uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch2.set(doc(db, 'projects', projectId, 'tasks', task1Id), {
    title: 'Finalize RBAC permission matrix for workspace roles',
    status: 'in_progress',
    description: 'Verify owner, editor, and viewer permissions across task updates and tag management.',
    dueDate: plusDays(4),
    projectId,
    assigneeId: user.uid,
    assigneeName: user.displayName,
    createdBy: user.uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch2.set(doc(db, 'projects', projectId, 'tasks', task2Id), {
    title: 'Audit keyboard focus states in task drawer',
    status: 'todo',
    description: 'Ensure all interactive controls meet WCAG AA contrast and keyboard navigation.',
    dueDate: plusDays(7),
    projectId,
    assigneeId: user.uid,
    assigneeName: user.displayName,
    createdBy: user.uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch2.set(doc(db, 'projects', projectId, 'tasks', task3Id), {
    title: 'Publish onboarding checklist for beta customers',
    status: 'done',
    description: 'Drafted migration notes and verified sample workspace template.',
    dueDate: plusDays(-1),
    projectId,
    assigneeId: user.uid,
    assigneeName: user.displayName,
    createdBy: user.uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  try {
    await batch2.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `projects/${projectId}/tasks`);
  }

  // Batch 3: 2 TaskTags (tasks & tags now exist)
  const batch3 = writeBatch(db);
  batch3.set(doc(db, 'projects', projectId, 'taskTags', `${task1Id}__${tagBackendId}`), {
    taskId: task1Id,
    tagId: tagBackendId,
    projectId,
    createdBy: user.uid,
    createdAt: serverTimestamp(),
  });
  batch3.set(doc(db, 'projects', projectId, 'taskTags', `${task2Id}__${tagDesignId}`), {
    taskId: task2Id,
    tagId: tagDesignId,
    projectId,
    createdBy: user.uid,
    createdAt: serverTimestamp(),
  });

  try {
    await batch3.commit();
    return projectId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `projects/${projectId}/taskTags`);
  }
}

export async function fetchAllProjectTasksForUser(
  uid: string,
  projects: Project[]
): Promise<Array<Task & { projectName: string }>> {
  const results: Array<Task & { projectName: string }> = [];
  await Promise.all(
    projects.slice(0, 20).map(async (proj) => {
      try {
        const snap = await getDocs(
          query(
            collection(db, 'projects', proj.id, 'tasks'),
            where('assigneeId', '==', uid),
            limit(50)
          )
        );
        snap.docs.forEach((d) => {
          results.push({
            id: d.id,
            ...(d.data() as Omit<Task, 'id'>),
            projectName: proj.name,
          });
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.LIST, `projects/${proj.id}/tasks`);
      }
    })
  );
  return results.sort((a, b) => (a.dueDate || '9999-99-99').localeCompare(b.dueDate || '9999-99-99'));
}

export async function ensureDemoAccount(uid: string): Promise<DemoAccount> {
  if (!isValidId(uid)) throw new Error('Invalid user ID.');
  const accountRef = doc(db, 'users', uid, 'demoAccount', 'primary');
  try {
    const snap = await getDoc(accountRef);
    if (snap.exists()) {
      return snap.data() as DemoAccount;
    }
    await setDoc(accountRef, {
      userId: uid,
      currency: 'MXN' as DemoCurrency,
      balance: 10000,
      updatedAt: serverTimestamp(),
    });
    const created = await getDoc(accountRef);
    return created.data() as DemoAccount;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `users/${uid}/demoAccount/primary`);
  }
}

export async function updateDemoAccountSettings(
  uid: string,
  currency: DemoCurrency,
  balance: number
): Promise<void> {
  if (!isValidId(uid)) throw new Error('Invalid user ID.');
  const safeBalance = Math.max(0, Math.min(100000000, Number(balance.toFixed(2))));
  try {
    await updateDoc(doc(db, 'users', uid, 'demoAccount', 'primary'), {
      currency,
      balance: safeBalance,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${uid}/demoAccount/primary`);
  }
}

export async function openDemoTrade(params: {
  uid: string;
  symbol: string;
  symbolName: string;
  side: DemoTradeSide;
  stake: number;
  currency: DemoCurrency;
  entryPrice: number;
  stopLoss?: number;
  takeProfit?: number;
}): Promise<string> {
  if (!isValidId(params.uid)) throw new Error('Invalid user ID.');
  const tradeId = generateSafeId('trd');
  const cleanSymbol = params.symbol.toUpperCase().replace(/[^A-Z0-9_]/g, '').slice(0, 24);
  const cleanName = sanitizeText(params.symbolName, 60);
  const stake = Number(params.stake.toFixed(2));
  const entryPrice = Number(params.entryPrice.toFixed(4));

  if (!cleanSymbol || !cleanName) throw new Error('Invalid instrument symbol.');
  if (!(stake > 0 && stake <= 1000000)) throw new Error('Stake must be between 0.01 and 1,000,000.');
  if (!(entryPrice > 0)) throw new Error('Entry price must be positive.');

  try {
    await setDoc(doc(db, 'users', params.uid, 'demoTrades', tradeId), {
      userId: params.uid,
      symbol: cleanSymbol,
      symbolName: cleanName,
      side: params.side,
      stake,
      currency: params.currency,
      entryPrice,
      ...(params.stopLoss && params.stopLoss > 0
        ? { stopLoss: Number(params.stopLoss.toFixed(4)) }
        : {}),
      ...(params.takeProfit && params.takeProfit > 0
        ? { takeProfit: Number(params.takeProfit.toFixed(4)) }
        : {}),
      status: 'open',
      openedAt: serverTimestamp(),
    });
    return tradeId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `users/${params.uid}/demoTrades/${tradeId}`);
  }
}

export async function closeDemoTrade(params: {
  uid: string;
  tradeId: string;
  closePrice: number;
  pnl: number;
  currentBalance: number;
  currency: DemoCurrency;
}): Promise<void> {
  if (!isValidId(params.uid) || !isValidId(params.tradeId)) {
    throw new Error('Invalid trade identifier.');
  }
  const closePrice = Number(params.closePrice.toFixed(4));
  const pnl = Number(params.pnl.toFixed(2));
  const nextBalance = Math.max(0, Math.min(100000000, Number((params.currentBalance + pnl).toFixed(2))));

  const batch = writeBatch(db);
  batch.update(doc(db, 'users', params.uid, 'demoTrades', params.tradeId), {
    status: 'closed',
    closePrice,
    pnl,
    closedAt: serverTimestamp(),
  });
  batch.update(doc(db, 'users', params.uid, 'demoAccount', 'primary'), {
    currency: params.currency,
    balance: nextBalance,
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `users/${params.uid}/demoTrades/${params.tradeId}`
    );
  }
}

export async function deleteDemoTrade(uid: string, tradeId: string): Promise<void> {
  if (!isValidId(uid) || !isValidId(tradeId)) throw new Error('Invalid trade identifier.');
  try {
    await deleteDoc(doc(db, 'users', uid, 'demoTrades', tradeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `users/${uid}/demoTrades/${tradeId}`);
  }
}

export { collection, doc, limit, orderBy, query };
export type { Comment, DemoAccount, DemoTrade, Tag, Task, TaskTag };

