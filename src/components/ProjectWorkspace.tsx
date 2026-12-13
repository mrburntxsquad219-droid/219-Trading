import { onSnapshot } from 'firebase/firestore';
import {
  BarChart3,
  Calendar,
  Pencil,
  Plus,
  Search,
  SquareKanban,
  Tags,
  Users,
} from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { formatDeadlineRelative } from '../lib/validation';
import {
  addProjectMemberByUid,
  attachTaskTag,
  collection,
  createComment,
  createTag,
  createTask,
  deleteComment,
  deleteTagCascade,
  deleteTaskCascade,
  detachTaskTag,
  limit,
  query,
  removeProjectMember,
  updateComment,
  updateProjectMemberRole,
  updateTag,
  updateTask,
  updateTaskStatus,
} from '../services/firestoreService';
import {
  Project,
  ProjectMember,
  ProjectMemberRole,
  Tag,
  Task,
  TaskStatus,
  TASK_STATUS_META,
  TaskTag,
  UserDirectory,
} from '../types';
import { MembersManager } from './MembersManager';
import { TaskModal } from './Modals';
import { TagsManager } from './TagsManager';
import { TaskInspectorPanel } from './TaskInspectorPanel';
import { TerminalChart } from './TerminalChart';
import { TradeWatchBottomDock } from './TradeWatchBottomDock';

type CenterTab = 'terminal' | 'tags' | 'members';

const BOARD_COLUMNS: TaskStatus[] = ['todo', 'in_progress', 'in_review', 'done'];

interface ProjectWorkspaceProps {
  project: Project;
  currentUser: UserDirectory;
  isGlobalAdmin: boolean;
  onEditProject: (project: Project) => void;
  externalTaskModalOpen: boolean;
  onCloseExternalTaskModal: () => void;
  showInspector: boolean;
  onToggleInspector: (open: boolean) => void;
  bottomDockCollapsed: boolean;
  onToggleBottomDock: () => void;
}

export const ProjectWorkspace: React.FC<ProjectWorkspaceProps> = ({
  project,
  currentUser,
  isGlobalAdmin,
  onEditProject,
  externalTaskModalOpen,
  onCloseExternalTaskModal,
  showInspector,
  onToggleInspector,
  bottomDockCollapsed,
  onToggleBottomDock,
}) => {
  const [activeTab, setActiveTab] = useState<CenterTab>('terminal');
  const [showChart, setShowChart] = useState(true);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [tags, setTags] = useState<Tag[]>([]);
  const [taskTags, setTaskTags] = useState<TaskTag[]>([]);
  const [members, setMembers] = useState<ProjectMember[]>([]);
  const [loading, setLoading] = useState(true);

  const [searchQuery, setSearchQuery] = useState('');
  const [filterTagId, setFilterTagId] = useState<string>('all');
  const [filterAssigneeId, setFilterAssigneeId] = useState<string>('all');

  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [localTaskModalOpen, setLocalTaskModalOpen] = useState(false);
  const [taskModalDefaultStatus, setTaskModalDefaultStatus] = useState<TaskStatus>('todo');

  useEffect(() => {
    setLoading(true);
    setSelectedTaskId(null);

    const tasksPath = `projects/${project.id}/tasks`;
    const tagsPath = `projects/${project.id}/tags`;
    const taskTagsPath = `projects/${project.id}/taskTags`;
    const membersPath = `projects/${project.id}/members`;

    const unsubTasks = onSnapshot(
      query(collection(db, tasksPath), limit(100)),
      (snap) => {
        const list = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<Task, 'id'>),
        }));
        list.sort((a, b) => (a.dueDate || '9999-99-99').localeCompare(b.dueDate || '9999-99-99'));
        setTasks(list);
        setSelectedTaskId((prev) => {
          if (prev && list.some((t) => t.id === prev)) return prev;
          return list[0]?.id ?? null;
        });
        setLoading(false);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, tasksPath);
      }
    );

    const unsubTags = onSnapshot(
      query(collection(db, tagsPath), limit(50)),
      (snap) => {
        const list = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<Tag, 'id'>),
        }));
        list.sort((a, b) => a.name.localeCompare(b.name));
        setTags(list);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, tagsPath);
      }
    );

    const unsubTaskTags = onSnapshot(
      query(collection(db, taskTagsPath), limit(200)),
      (snap) => {
        setTaskTags(
          snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<TaskTag, 'id'>),
          }))
        );
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, taskTagsPath);
      }
    );

    const unsubMembers = onSnapshot(
      query(collection(db, membersPath), limit(50)),
      (snap) => {
        const list = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<ProjectMember, 'id'>),
        }));
        list.sort((a, b) => a.displayName.localeCompare(b.displayName));
        setMembers(list);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, membersPath);
      }
    );

    return () => {
      unsubTasks();
      unsubTags();
      unsubTaskTags();
      unsubMembers();
    };
  }, [project.id]);

  const myMemberRecord = members.find((m) => m.userId === currentUser.uid);
  const userProjectRole: ProjectMemberRole =
    myMemberRecord?.role ?? (project.ownerId === currentUser.uid ? 'owner' : 'viewer');
  const isOwner = project.ownerId === currentUser.uid || userProjectRole === 'owner';
  const canEditProjectOrTasks =
    userProjectRole === 'owner' || userProjectRole === 'editor' || isGlobalAdmin;

  const tagsById = useMemo(() => {
    const map = new Map<string, Tag>();
    tags.forEach((t) => map.set(t.id, t));
    return map;
  }, [tags]);

  const tagsByTaskId = useMemo(() => {
    const map = new Map<string, Tag[]>();
    taskTags.forEach((tt) => {
      const tag = tagsById.get(tt.tagId);
      if (!tag) return;
      const arr = map.get(tt.taskId) ?? [];
      arr.push(tag);
      map.set(tt.taskId, arr);
    });
    return map;
  }, [taskTags, tagsById]);

  const filteredTasks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return tasks.filter((task) => {
      if (task.status === 'archived') return false;
      if (
        q &&
        !task.title.toLowerCase().includes(q) &&
        !(task.description ?? '').toLowerCase().includes(q)
      ) {
        return false;
      }
      if (filterAssigneeId !== 'all' && task.assigneeId !== filterAssigneeId) {
        return false;
      }
      if (filterTagId !== 'all') {
        const tTags = tagsByTaskId.get(task.id) ?? [];
        if (!tTags.some((t) => t.id === filterTagId)) return false;
      }
      return true;
    });
  }, [tasks, searchQuery, filterAssigneeId, filterTagId, tagsByTaskId]);

  const selectedTask = useMemo(
    () => tasks.find((t) => t.id === selectedTaskId) ?? null,
    [tasks, selectedTaskId]
  );

  const deadlineInfo = formatDeadlineRelative(project.deadline);
  const taskModalOpen = localTaskModalOpen || externalTaskModalOpen;

  const closeTaskModal = () => {
    setLocalTaskModalOpen(false);
    onCloseExternalTaskModal();
  };

  const openNewTask = (defaultSt: TaskStatus = 'todo') => {
    setTaskModalDefaultStatus(defaultSt);
    setLocalTaskModalOpen(true);
  };

  const handleSelectTask = (taskId: string) => {
    setSelectedTaskId(taskId);
    onToggleInspector(true);
  };

  return (
    <div className="flex-1 min-w-0 h-full flex overflow-hidden">
      <div className="flex-1 min-w-0 flex flex-col overflow-hidden bg-slate-50 dark:bg-[#0D1117]">
        {/* Terminal Execution Toolbar */}
        <div className="px-4 py-2 bg-white dark:bg-[#11161F] border-b border-slate-200 dark:border-[#232B38] flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex items-center gap-2 min-w-0">
              <h1 className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                {project.name}
              </h1>
              {canEditProjectOrTasks && (
                <button
                  type="button"
                  onClick={() => onEditProject(project)}
                  aria-label="Edit project settings"
                  className="p-1 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 rounded hover:bg-slate-100 dark:hover:bg-[#1E2634]"
                >
                  <Pencil className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="hidden md:flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              <span aria-hidden="true">·</span>
              <span className="truncate">{project.ownerName}</span>
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                <Calendar className="w-3 h-3" />
                <span
                  className={
                    deadlineInfo.state === 'overdue'
                      ? 'text-red-500'
                      : deadlineInfo.state === 'warning'
                      ? 'text-amber-500'
                      : ''
                  }
                >
                  {project.deadline || 'No deadline'}
                </span>
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div
              role="tablist"
              aria-label="Center workspace tabs"
              className="inline-flex items-center p-0.5 bg-slate-100 dark:bg-[#0D1117] border border-slate-200 dark:border-[#232B38] rounded"
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'terminal'}
                onClick={() => setActiveTab('terminal')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-xs transition-colors whitespace-nowrap ${
                  activeTab === 'terminal'
                    ? 'bg-white dark:bg-[#1E2634] text-slate-900 dark:text-slate-100'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <SquareKanban className="w-3.5 h-3.5" />
                <span>Execution</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'tags'}
                onClick={() => setActiveTab('tags')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-xs transition-colors whitespace-nowrap ${
                  activeTab === 'tags'
                    ? 'bg-white dark:bg-[#1E2634] text-slate-900 dark:text-slate-100'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <Tags className="w-3.5 h-3.5" />
                <span>Tags ({tags.length})</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'members'}
                onClick={() => setActiveTab('members')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-xs transition-colors whitespace-nowrap ${
                  activeTab === 'members'
                    ? 'bg-white dark:bg-[#1E2634] text-slate-900 dark:text-slate-100'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <Users className="w-3.5 h-3.5" />
                <span>Members ({members.length})</span>
              </button>
            </div>

            {activeTab === 'terminal' && (
              <button
                type="button"
                onClick={() => setShowChart((prev) => !prev)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded border transition-colors whitespace-nowrap ${
                  showChart
                    ? 'bg-blue-50 dark:bg-[#192436] border-blue-200 dark:border-blue-800/70 text-blue-700 dark:text-blue-300'
                    : 'bg-white dark:bg-[#151B26] border-slate-200 dark:border-[#232B38] text-slate-600 dark:text-slate-400'
                }`}
              >
                <BarChart3 className="w-3.5 h-3.5" />
                <span>Chart</span>
              </button>
            )}
          </div>
        </div>

        {/* Center Main Scrollable Workspace */}
        <div className="flex-1 overflow-y-auto p-3.5 space-y-3.5">
          {activeTab === 'terminal' && (
            <>
              {/* Filter Bar */}
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex flex-wrap items-center gap-2 flex-1">
                  <div className="relative w-full sm:w-56">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="search"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Filter tasks..."
                      aria-label="Filter tasks"
                      className="w-full pl-8 pr-2.5 py-1.5 text-xs bg-white dark:bg-[#11161F] border border-slate-200 dark:border-[#232B38] rounded text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-blue-500"
                    />
                  </div>

                  <select
                    aria-label="Filter by tag"
                    value={filterTagId}
                    onChange={(e) => setFilterTagId(e.target.value)}
                    className="px-2.5 py-1.5 text-xs bg-white dark:bg-[#11161F] border border-slate-200 dark:border-[#232B38] rounded text-slate-700 dark:text-slate-300"
                  >
                    <option value="all">All Tags</option>
                    {tags.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </select>

                  <select
                    aria-label="Filter by assignee"
                    value={filterAssigneeId}
                    onChange={(e) => setFilterAssigneeId(e.target.value)}
                    className="px-2.5 py-1.5 text-xs bg-white dark:bg-[#11161F] border border-slate-200 dark:border-[#232B38] rounded text-slate-700 dark:text-slate-300"
                  >
                    <option value="all">All Assignees</option>
                    {members.map((m) => (
                      <option key={m.userId} value={m.userId}>
                        {m.displayName}
                      </option>
                    ))}
                  </select>
                </div>

                {canEditProjectOrTasks && (
                  <button
                    type="button"
                    onClick={() => openNewTask('todo')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-blue-600 hover:bg-blue-700 text-white rounded transition-colors whitespace-nowrap shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>New Task</span>
                  </button>
                )}
              </div>

              {showChart && (
                <TerminalChart
                  tasks={tasks}
                  projectName={project.name}
                  projectDeadline={project.deadline}
                />
              )}

              {/* 4-Column Execution Board */}
              {loading ? (
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
                  {BOARD_COLUMNS.map((col) => (
                    <div
                      key={col}
                      className="h-52 bg-white dark:bg-[#11161F] border border-slate-200 dark:border-[#232B38] rounded-md"
                    />
                  ))}
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3 items-start">
                  {BOARD_COLUMNS.map((colStatus) => {
                    const colTasks = filteredTasks.filter((t) => t.status === colStatus);
                    return (
                      <div
                        key={colStatus}
                        className="bg-white dark:bg-[#11161F] border border-slate-200 dark:border-[#232B38] rounded-md overflow-hidden"
                      >
                        <div className="px-3 py-2 border-b border-slate-200 dark:border-[#232B38] bg-slate-50/70 dark:bg-[#151B26] flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            <h2 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                              {TASK_STATUS_META[colStatus].label}
                            </h2>
                            <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                              {colTasks.length}
                            </span>
                          </div>
                          {canEditProjectOrTasks && (
                            <button
                              type="button"
                              onClick={() => openNewTask(colStatus)}
                              aria-label={`Add task to ${TASK_STATUS_META[colStatus].label}`}
                              className="p-1 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 rounded hover:bg-slate-200/60 dark:hover:bg-[#1E2634]"
                            >
                              <Plus className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>

                        <div className="p-2.5 space-y-2">
                          {colTasks.length === 0 ? (
                            <div className="py-6 text-center text-[11px] text-slate-500 dark:text-slate-400 border border-dashed border-slate-200 dark:border-[#232B38] rounded">
                              Empty column
                            </div>
                          ) : (
                            colTasks.map((task) => {
                              const isSelected = selectedTaskId === task.id;
                              const attachedTags = tagsByTaskId.get(task.id) ?? [];
                              const dueInfo = formatDeadlineRelative(task.dueDate);
                              const canChangeStatus =
                                canEditProjectOrTasks || task.assigneeId === currentUser.uid;

                              return (
                                <div
                                  key={task.id}
                                  onClick={() => handleSelectTask(task.id)}
                                  className={`p-2.5 rounded border cursor-pointer transition-colors ${
                                    isSelected
                                      ? 'bg-blue-50/70 dark:bg-[#192436] border-blue-300 dark:border-blue-700'
                                      : 'bg-slate-50/50 dark:bg-[#0D1117] border-slate-200 dark:border-[#232B38] hover:border-slate-300 dark:hover:border-slate-600'
                                  }`}
                                >
                                  <p className="text-xs font-medium text-slate-900 dark:text-slate-100 leading-snug">
                                    {task.title}
                                  </p>

                                  {attachedTags.length > 0 && (
                                    <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1">
                                      {attachedTags.map((tag) => (
                                        <span
                                          key={tag.id}
                                          className="inline-flex items-center gap-1 text-[11px] text-slate-600 dark:text-slate-300"
                                        >
                                          <span
                                            className="w-2 h-2 rounded-[2px] shrink-0"
                                            style={{ backgroundColor: tag.color }}
                                            aria-hidden="true"
                                          />
                                          <span>{tag.name}</span>
                                        </span>
                                      ))}
                                    </div>
                                  )}

                                  <div
                                    className="mt-2 pt-2 border-t border-slate-200/70 dark:border-[#1E2634] flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400"
                                    onClick={(e) => e.stopPropagation()}
                                  >
                                    <span className="truncate">
                                      {task.assigneeName}
                                      {task.dueDate && (
                                        <>
                                          {' · '}
                                          <span
                                            className={`font-mono tabular-nums ${
                                              dueInfo.state === 'overdue' && task.status !== 'done'
                                                ? 'text-red-500'
                                                : dueInfo.state === 'warning' && task.status !== 'done'
                                                ? 'text-amber-500'
                                                : ''
                                            }`}
                                          >
                                            {task.dueDate}
                                          </span>
                                        </>
                                      )}
                                    </span>

                                    {canChangeStatus && (
                                      <select
                                        aria-label={`Change status for ${task.title}`}
                                        value={task.status}
                                        onChange={(e) =>
                                          updateTaskStatus(
                                            project.id,
                                            task.id,
                                            e.target.value as TaskStatus
                                          )
                                        }
                                        className="px-1.5 py-0.5 text-[11px] bg-white dark:bg-[#11161F] border border-slate-200 dark:border-[#232B38] rounded text-slate-700 dark:text-slate-300 shrink-0"
                                      >
                                        {BOARD_COLUMNS.map((st) => (
                                          <option key={st} value={st}>
                                            {TASK_STATUS_META[st].label}
                                          </option>
                                        ))}
                                      </select>
                                    )}
                                  </div>
                                </div>
                              );
                            })
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}

          {activeTab === 'tags' && (
            <TagsManager
              tags={tags}
              taskTags={taskTags}
              canManage={canEditProjectOrTasks}
              onCreateTag={async (data) => {
                await createTag({
                  projectId: project.id,
                  name: data.name,
                  color: data.color,
                  description: data.description,
                  createdBy: currentUser.uid,
                });
              }}
              onUpdateTag={async (tagId, data) => {
                await updateTag(project.id, tagId, data);
              }}
              onDeleteTag={async (tagId) => {
                const relatedIds = taskTags
                  .filter((tt) => tt.tagId === tagId)
                  .map((tt) => tt.id);
                await deleteTagCascade(project.id, tagId, relatedIds);
              }}
            />
          )}

          {activeTab === 'members' && (
            <MembersManager
              members={members}
              currentUserId={currentUser.uid}
              isProjectOwner={isOwner || isGlobalAdmin}
              onAddMember={async (targetUid, role) => {
                await addProjectMemberByUid(project.id, targetUid, role);
              }}
              onUpdateRole={async (memberUid, role) => {
                await updateProjectMemberRole(project.id, memberUid, role);
              }}
              onRemoveMember={async (memberUid) => {
                await removeProjectMember(project.id, memberUid);
              }}
            />
          )}
        </div>

        {/* Bottom Trade Watch Task Ledger */}
        <TradeWatchBottomDock
          tasks={tasks}
          tagsByTaskId={tagsByTaskId}
          selectedTaskId={selectedTaskId}
          currentUserId={currentUser.uid}
          canEditTasks={canEditProjectOrTasks}
          collapsed={bottomDockCollapsed}
          onToggleCollapse={onToggleBottomDock}
          onSelectTask={handleSelectTask}
          onUpdateStatus={(taskId, status) => updateTaskStatus(project.id, taskId, status)}
        />
      </div>

      {/* Right Docked Task Ticket & Thread Inspector (desktop) */}
      {showInspector && (
        <aside className="hidden md:block w-80 xl:w-96 shrink-0 h-full overflow-hidden">
          <TaskInspectorPanel
            task={selectedTask}
            projectId={project.id}
            currentUser={currentUser}
            userProjectRole={userProjectRole}
            isGlobalAdmin={isGlobalAdmin}
            members={members}
            tags={tags}
            taskTags={taskTags}
            onClose={() => onToggleInspector(false)}
            onOpenNewTask={() => openNewTask('todo')}
            onUpdateTask={(taskId, updates) => updateTask(project.id, taskId, updates)}
            onUpdateTaskStatus={(taskId, status) => updateTaskStatus(project.id, taskId, status)}
            onDeleteTask={async (taskId) => {
              const relatedIds = taskTags
                .filter((tt) => tt.taskId === taskId)
                .map((tt) => tt.id);
              await deleteTaskCascade(project.id, taskId, relatedIds);
              setSelectedTaskId(null);
            }}
            onToggleTaskTag={async (taskId, tagId, attached) => {
              if (attached) {
                await detachTaskTag(project.id, taskId, tagId);
              } else {
                await attachTaskTag({
                  projectId: project.id,
                  taskId,
                  tagId,
                  createdBy: currentUser.uid,
                });
              }
            }}
            onCreateComment={async (taskId, content) => {
              await createComment({
                projectId: project.id,
                taskId,
                userId: currentUser.uid,
                userName: currentUser.displayName,
                userAvatar: currentUser.avatarUrl,
                content,
              });
            }}
            onUpdateComment={(taskId, commentId, content) =>
              updateComment(project.id, taskId, commentId, content)
            }
            onDeleteComment={(taskId, commentId) =>
              deleteComment(project.id, taskId, commentId)
            }
          />
        </aside>
      )}

      {/* Mobile Inspector Overlay */}
      {showInspector && selectedTask && (
        <div className="md:hidden fixed inset-0 z-50 flex justify-end bg-slate-950/60">
          <div className="flex-1" onClick={() => onToggleInspector(false)} aria-hidden="true" />
          <div className="w-full max-w-sm h-full">
            <TaskInspectorPanel
              task={selectedTask}
              projectId={project.id}
              currentUser={currentUser}
              userProjectRole={userProjectRole}
              isGlobalAdmin={isGlobalAdmin}
              members={members}
              tags={tags}
              taskTags={taskTags}
              onClose={() => onToggleInspector(false)}
              onOpenNewTask={() => openNewTask('todo')}
              onUpdateTask={(taskId, updates) => updateTask(project.id, taskId, updates)}
              onUpdateTaskStatus={(taskId, status) => updateTaskStatus(project.id, taskId, status)}
              onDeleteTask={async (taskId) => {
                const relatedIds = taskTags
                  .filter((tt) => tt.taskId === taskId)
                  .map((tt) => tt.id);
                await deleteTaskCascade(project.id, taskId, relatedIds);
                setSelectedTaskId(null);
              }}
              onToggleTaskTag={async (taskId, tagId, attached) => {
                if (attached) {
                  await detachTaskTag(project.id, taskId, tagId);
                } else {
                  await attachTaskTag({
                    projectId: project.id,
                    taskId,
                    tagId,
                    createdBy: currentUser.uid,
                  });
                }
              }}
              onCreateComment={async (taskId, content) => {
                await createComment({
                  projectId: project.id,
                  taskId,
                  userId: currentUser.uid,
                  userName: currentUser.displayName,
                  userAvatar: currentUser.avatarUrl,
                  content,
                });
              }}
              onUpdateComment={(taskId, commentId, content) =>
                updateComment(project.id, taskId, commentId, content)
              }
              onDeleteComment={(taskId, commentId) =>
                deleteComment(project.id, taskId, commentId)
              }
            />
          </div>
        </div>
      )}

      <TaskModal
        open={taskModalOpen}
        members={members}
        defaultStatus={taskModalDefaultStatus}
        currentUserId={currentUser.uid}
        onClose={closeTaskModal}
        onSubmit={async (data) => {
          const newTaskId = await createTask({
            projectId: project.id,
            title: data.title,
            status: data.status,
            description: data.description,
            dueDate: data.dueDate,
            assigneeId: data.assigneeId,
            assigneeName: data.assigneeName,
            createdBy: currentUser.uid,
          });
          setSelectedTaskId(newTaskId);
          onToggleInspector(true);
        }}
      />
    </div>
  );
};
