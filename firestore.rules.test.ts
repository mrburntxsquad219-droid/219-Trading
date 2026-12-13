/**
 * Phase 0: Security TDD Specification for Dirty Dozen Adversarial Payloads.
 * Documents expected PERMISSION_DENIED outcomes against firestore.rules.
 */

export interface SecurityTestCase {
  id: number;
  name: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  actorUid: string;
  emailVerified: boolean;
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED' | 'ALLOWED';
}

export const dirtyDozenPayloads: SecurityTestCase[] = [
  {
    id: 1,
    name: 'Self-privilege escalation on user creation',
    operation: 'create',
    path: '/users/attackerUid',
    actorUid: 'attackerUid',
    emailVerified: true,
    payload: {
      uid: 'attackerUid',
      email: 'attacker@example.com',
      displayName: 'Eve',
      role: 'admin',
      createdAt: 'REQUEST_TIME',
      updatedAt: 'REQUEST_TIME',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Cross-user PII read attempt',
    operation: 'get',
    path: '/users/victimUid',
    actorUid: 'attackerUid',
    emailVerified: true,
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'Shadow ghost field injection on project create',
    operation: 'create',
    path: '/projects/proj1',
    actorUid: 'user1',
    emailVerified: true,
    payload: {
      name: 'Valid Name',
      ownerId: 'user1',
      ownerName: 'User One',
      isVerified: true,
      createdAt: 'REQUEST_TIME',
      updatedAt: 'REQUEST_TIME',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'Timestamp forgery on project create',
    operation: 'create',
    path: '/projects/proj1',
    actorUid: 'user1',
    emailVerified: true,
    payload: {
      name: 'Valid Name',
      ownerId: 'user1',
      ownerName: 'User One',
      createdAt: '2020-01-01T00:00:00Z',
      updatedAt: 'REQUEST_TIME',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'Orphaned project without batched owner member',
    operation: 'create',
    path: '/projects/projOrphan',
    actorUid: 'user1',
    emailVerified: true,
    payload: {
      name: 'Orphan Project',
      ownerId: 'user1',
      ownerName: 'User One',
      createdAt: 'REQUEST_TIME',
      updatedAt: 'REQUEST_TIME',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Path variable ID poisoning (>128 chars)',
    operation: 'create',
    path: `/projects/${'a'.repeat(200)}`,
    actorUid: 'user1',
    emailVerified: true,
    payload: {
      name: 'Poison',
      ownerId: 'user1',
      ownerName: 'User One',
      createdAt: 'REQUEST_TIME',
      updatedAt: 'REQUEST_TIME',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'Assign task to non-member outsider',
    operation: 'create',
    path: '/projects/proj1/tasks/task1',
    actorUid: 'user1',
    emailVerified: true,
    payload: {
      title: 'Leak Task',
      status: 'todo',
      projectId: 'proj1',
      assigneeId: 'outsiderUid',
      assigneeName: 'Outsider',
      createdBy: 'user1',
      createdAt: 'REQUEST_TIME',
      updatedAt: 'REQUEST_TIME',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'Viewer assignee modifying task title',
    operation: 'update',
    path: '/projects/proj1/tasks/task1',
    actorUid: 'viewerUid',
    emailVerified: true,
    payload: {
      title: 'Hijacked Title',
      updatedAt: 'REQUEST_TIME',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'Modify archived terminal-state task as non-admin',
    operation: 'update',
    path: '/projects/proj1/tasks/archivedTask',
    actorUid: 'user1',
    emailVerified: true,
    payload: {
      status: 'todo',
      updatedAt: 'REQUEST_TIME',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'Comment author spoofing',
    operation: 'create',
    path: '/projects/proj1/tasks/task1/comments/c1',
    actorUid: 'attackerUid',
    emailVerified: true,
    payload: {
      content: 'Spoofed comment',
      createdAt: 'REQUEST_TIME',
      taskId: 'task1',
      projectId: 'proj1',
      userId: 'victimUid',
      userName: 'Victim',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'Orphaned TaskTag referencing nonexistent tag',
    operation: 'create',
    path: '/projects/proj1/taskTags/task1__missingTag',
    actorUid: 'user1',
    emailVerified: true,
    payload: {
      taskId: 'task1',
      tagId: 'missingTag',
      projectId: 'proj1',
      createdBy: 'user1',
      createdAt: 'REQUEST_TIME',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Blanket collection list without owner filter',
    operation: 'list',
    path: '/projects',
    actorUid: 'attackerUid',
    emailVerified: true,
    expected: 'PERMISSION_DENIED',
  },
];
