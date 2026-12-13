import { onSnapshot } from 'firebase/firestore';
import { Archive, Check, MessageSquare, Pencil, Plus, Send, Trash2, X } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { BLUEPRINT_LIMITS } from '../lib/validation';
import { collection, limit, orderBy, query } from '../services/firestoreService';
import {
  Comment,
  ProjectMember,
  ProjectMemberRole,
  Tag,
  Task,
  TaskStatus,
  TASK_STATUS_META,
  TaskTag,
  UserDirectory,
} from '../types';

interface TaskInspectorPanelProps {
  task: Task | null;
  projectId: string;
  currentUser: UserDirectory;
  userProjectRole: ProjectMemberRole;
  isGlobalAdmin: boolean;
  members: ProjectMember[];
  tags: Tag[];
  taskTags: TaskTag[];
  onClose: () => void;
  onOpenNewTask: () => void;
  onUpdateTask: (
    taskId: string,
    updates: {
      title: string;
      status: TaskStatus;
      description?: string;
      dueDate?: string;
      assigneeId: string;
      assigneeName: string;
    }
  ) => Promise<void>;
  onUpdateTaskStatus: (taskId: string, status: TaskStatus) => Promise<void>;
  onDeleteTask: (taskId: string) => Promise<void>;
  onToggleTaskTag: (taskId: string, tagId: string, attached: boolean) => Promise<void>;
  onCreateComment: (taskId: string, content: string) => Promise<void>;
  onUpdateComment: (taskId: string, commentId: string, content: string) => Promise<void>;
  onDeleteComment: (taskId: string, commentId: string) => Promise<void>;
}

export const TaskInspectorPanel: React.FC<TaskInspectorPanelProps> = ({
  task,
  projectId,
  currentUser,
  userProjectRole,
  isGlobalAdmin,
  members,
  tags,
  taskTags,
  onClose,
  onOpenNewTask,
  onUpdateTask,
  onUpdateTaskStatus,
  onDeleteTask,
  onToggleTaskTag,
  onCreateComment,
  onUpdateComment,
  onDeleteComment,
}) => {
  const [title, setTitle] = useState('');
  const [status, setStatus] = useState<TaskStatus>('todo');
  const [description, setDescription] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [assigneeId, setAssigneeId] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const [comments, setComments] = useState<Comment[]>([]);
  const [newComment, setNewComment] = useState('');
  const [postingComment, setPostingComment] = useState(false);
  const [editingCommentId, setEditingCommentId] = useState<string | null>(null);
  const [editingCommentText, setEditingCommentText] = useState('');
  const [tagBusyId, setTagBusyId] = useState<string | null>(null);

  useEffect(() => {
    if (!task) return;
    setTitle(task.title);
    setStatus(task.status);
    setDescription(task.description ?? '');
    setDueDate(task.dueDate ?? '');
    setAssigneeId(task.assigneeId);
    setSaveMessage(null);
    setConfirmDelete(false);
    setEditingCommentId(null);
  }, [task]);

  useEffect(() => {
    if (!task) {
      setComments([]);
      return;
    }
    const commentsPath = `projects/${projectId}/tasks/${task.id}/comments`;
    const q = query(collection(db, commentsPath), orderBy('createdAt', 'asc'), limit(100));
    const unsub = onSnapshot(
      q,
      (snap) => {
        setComments(
          snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<Comment, 'id'>),
          }))
        );
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, commentsPath);
      }
    );
    return unsub;
  }, [projectId, task?.id]);

  if (!task) {
    return (
      <div className="h-full bg-white dark:bg-[#11161F] border-l border-slate-200 dark:border-[#232B38] flex flex-col">
        <div className="px-3.5 py-2.5 border-b border-slate-200 dark:border-[#232B38] flex items-center justify-between bg-slate-50/70 dark:bg-[#151B26]">
          <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
            Task Ticket
          </span>
          <button
            type="button"
            onClick={onClose}
            aria-label="Hide inspector"
            className="p-1 text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 rounded"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
        <div className="flex-1 flex flex-col items-center justify-center p-6 text-center space-y-3">
          <p className="text-xs font-medium text-slate-700 dark:text-slate-300">
            No task selected
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-[220px]">
            Select any task on the board or bottom ledger to edit fields, attach tags, and post comments.
          </p>
          {(userProjectRole === 'owner' || userProjectRole === 'editor' || isGlobalAdmin) && (
            <button
              type="button"
              onClick={onOpenNewTask}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-blue-600 hover:bg-blue-700 text-white rounded transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Create Task</span>
            </button>
          )}
        </div>
      </div>
    );
  }

  const isLockedArchived = task.status === 'archived' && !isGlobalAdmin;
  const canEditFull =
    !isLockedArchived &&
    (userProjectRole === 'owner' || userProjectRole === 'editor' || isGlobalAdmin);
  const canEditStatusOnly =
    !canEditFull && !isLockedArchived && task.assigneeId === currentUser.uid;
  const canDelete =
    userProjectRole === 'owner' || userProjectRole === 'editor' || isGlobalAdmin;

  const attachedTagIds = new Set(
    taskTags.filter((tt) => tt.taskId === task.id).map((tt) => tt.tagId)
  );

  const handleSaveDetails = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEditFull && !canEditStatusOnly) return;
    setSaving(true);
    setSaveMessage(null);
    try {
      if (canEditFull) {
        const chosen = members.find((m) => m.userId === assigneeId) ?? members[0];
        await onUpdateTask(task.id, {
          title,
          status,
          description,
          dueDate,
          assigneeId: chosen?.userId ?? task.assigneeId,
          assigneeName: chosen?.displayName ?? task.assigneeName,
        });
      } else if (canEditStatusOnly) {
        await onUpdateTaskStatus(task.id, status);
      }
      setSaveMessage('Updated');
    } finally {
      setSaving(false);
    }
  };

  const handleQuickStatus = async (nextStatus: TaskStatus) => {
    if (!canEditFull && !canEditStatusOnly) return;
    if (nextStatus === 'archived' && !canEditFull && !isGlobalAdmin) return;
    setStatus(nextStatus);
    await onUpdateTaskStatus(task.id, nextStatus);
  };

  const handlePostComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newComment.trim()) return;
    setPostingComment(true);
    try {
      await onCreateComment(task.id, newComment);
      setNewComment('');
    } finally {
      setPostingComment(false);
    }
  };

  const handleSaveCommentEdit = async (commentId: string) => {
    if (!editingCommentText.trim()) return;
    await onUpdateComment(task.id, commentId, editingCommentText);
    setEditingCommentId(null);
    setEditingCommentText('');
  };

  const handleToggleTag = async (tagId: string) => {
    if (!canEditFull) return;
    setTagBusyId(tagId);
    try {
      await onToggleTaskTag(task.id, tagId, attachedTagIds.has(tagId));
    } finally {
      setTagBusyId(null);
    }
  };

  return (
    <div className="h-full bg-white dark:bg-[#11161F] border-l border-slate-200 dark:border-[#232B38] flex flex-col overflow-hidden">
      <div className="px-3.5 py-2.5 border-b border-slate-200 dark:border-[#232B38] flex items-center justify-between gap-2 bg-slate-50/70 dark:bg-[#151B26] shrink-0">
        <div className="min-w-0">
          <span className="text-xs font-semibold text-slate-900 dark:text-slate-100 block truncate">
            Task Ticket
          </span>
          <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 block truncate">
            {task.id}
          </span>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {canEditFull && task.status === 'done' && (
            <button
              type="button"
              onClick={() => handleQuickStatus('archived')}
              title="Archive & Lock"
              aria-label="Archive task"
              className="p-1.5 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 rounded hover:bg-slate-200/60 dark:hover:bg-[#1E2634]"
            >
              <Archive className="w-3.5 h-3.5" />
            </button>
          )}
          {canDelete && (
            confirmDelete ? (
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => onDeleteTask(task.id)}
                  className="px-2 py-1 text-[11px] font-medium bg-red-600 text-white rounded"
                >
                  Confirm
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDelete(false)}
                  className="px-1.5 py-1 text-[11px] text-slate-400"
                >
                  No
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                aria-label="Delete task"
                className="p-1.5 text-slate-500 hover:text-red-500 rounded hover:bg-slate-200/60 dark:hover:bg-[#1E2634]"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close inspector"
            className="p-1.5 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 rounded hover:bg-slate-200/60 dark:hover:bg-[#1E2634]"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-5">
        {isLockedArchived && (
          <div className="p-2.5 border border-slate-200 dark:border-[#232B38] bg-slate-50 dark:bg-[#0D1117] rounded text-[11px] text-slate-500 dark:text-slate-400">
            Archived tasks are locked against further modification.
          </div>
        )}

        {(canEditFull || canEditStatusOnly) && !isLockedArchived && (
          <div className="grid grid-cols-4 gap-1 p-0.5 bg-slate-100 dark:bg-[#0D1117] border border-slate-200 dark:border-[#232B38] rounded">
            {(['todo', 'in_progress', 'in_review', 'done'] as TaskStatus[]).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => handleQuickStatus(st)}
                className={`py-1.5 px-1 text-[11px] font-medium rounded-xs transition-colors whitespace-nowrap truncate ${
                  status === st
                    ? st === 'done'
                      ? 'bg-emerald-600 text-white'
                      : st === 'in_review'
                      ? 'bg-amber-600 text-white'
                      : 'bg-blue-600 text-white'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {TASK_STATUS_META[st].label}
              </button>
            ))}
          </div>
        )}

        <form onSubmit={handleSaveDetails} className="space-y-3">
          <div>
            <label
              htmlFor="inspector-title"
              className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1"
            >
              Title
            </label>
            <input
              id="inspector-title"
              type="text"
              disabled={!canEditFull}
              maxLength={BLUEPRINT_LIMITS.TASK_TITLE_MAX}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full px-2.5 py-1.5 text-sm font-medium bg-slate-50 dark:bg-[#0D1117] border border-slate-200 dark:border-[#232B38] rounded text-slate-900 dark:text-slate-100 disabled:opacity-70 focus:outline-none focus:ring-1 focus:ring-blue-500"
            />
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label
                htmlFor="inspector-assignee"
                className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1"
              >
                Assignee
              </label>
              <select
                id="inspector-assignee"
                disabled={!canEditFull}
                value={assigneeId}
                onChange={(e) => setAssigneeId(e.target.value)}
                className="w-full px-2 py-1.5 text-xs bg-slate-50 dark:bg-[#0D1117] border border-slate-200 dark:border-[#232B38] rounded text-slate-900 dark:text-slate-100 disabled:opacity-70"
              >
                {members.map((m) => (
                  <option key={m.userId} value={m.userId}>
                    {m.displayName}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="inspector-due"
                className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1"
              >
                Due Date
              </label>
              <input
                id="inspector-due"
                type="date"
                disabled={!canEditFull}
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="w-full px-2 py-1.5 text-xs font-mono tabular-nums bg-slate-50 dark:bg-[#0D1117] border border-slate-200 dark:border-[#232B38] rounded text-slate-900 dark:text-slate-100 disabled:opacity-70"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="inspector-desc"
              className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1"
            >
              Specification
            </label>
            <textarea
              id="inspector-desc"
              rows={3}
              disabled={!canEditFull}
              maxLength={BLUEPRINT_LIMITS.TASK_DESC_MAX}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Notes & acceptance criteria..."
              className="w-full px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-[#0D1117] border border-slate-200 dark:border-[#232B38] rounded text-slate-900 dark:text-slate-100 disabled:opacity-70 focus:outline-none focus:ring-1 focus:ring-blue-500"
            />
          </div>

          {(canEditFull || canEditStatusOnly) && (
            <div className="flex items-center justify-between">
              <span className="text-[11px] text-emerald-500">{saveMessage ?? ''}</span>
              <button
                type="submit"
                disabled={saving}
                className="px-3 py-1.5 text-xs font-medium bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white rounded transition-colors"
              >
                {saving ? 'Saving...' : 'Commit Changes'}
              </button>
            </div>
          )}
        </form>

        <div className="pt-4 border-t border-slate-200 dark:border-[#232B38] space-y-2">
          <h3 className="text-xs font-semibold text-slate-800 dark:text-slate-200">
            Task Tags
          </h3>
          {tags.length === 0 ? (
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              No project tags yet.
            </p>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {tags.map((tag) => {
                const isAttached = attachedTagIds.has(tag.id);
                return (
                  <button
                    key={tag.id}
                    type="button"
                    disabled={!canEditFull || tagBusyId === tag.id}
                    onClick={() => handleToggleTag(tag.id)}
                    className={`inline-flex items-center gap-1.5 px-2 py-1 text-[11px] font-medium rounded border transition-colors whitespace-nowrap ${
                      isAttached
                        ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 border-slate-900 dark:border-slate-100'
                        : 'bg-slate-50 dark:bg-[#0D1117] text-slate-700 dark:text-slate-300 border-slate-200 dark:border-[#232B38] hover:border-slate-300 dark:hover:border-slate-600'
                    } disabled:opacity-60`}
                  >
                    <span
                      className="w-2 h-2 rounded-[2px] shrink-0"
                      style={{ backgroundColor: tag.color }}
                      aria-hidden="true"
                    />
                    <span>{tag.name}</span>
                    {isAttached && <Check className="w-3 h-3 shrink-0" />}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="pt-4 border-t border-slate-200 dark:border-[#232B38] space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold text-slate-800 dark:text-slate-200 inline-flex items-center gap-1.5">
              <MessageSquare className="w-3.5 h-3.5 text-slate-400" />
              <span>Thread</span>
              <span className="font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400">
                ({comments.length})
              </span>
            </h3>
          </div>

          {comments.length === 0 ? (
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              No discussion entries yet.
            </p>
          ) : (
            <ul className="space-y-3">
              {comments.map((comment) => {
                const isAuthor = comment.userId === currentUser.uid;
                const canRemove = isAuthor || userProjectRole === 'owner' || isGlobalAdmin;
                const timestampStr = comment.createdAt?.toDate
                  ? comment.createdAt.toDate().toLocaleString([], {
                      month: 'short',
                      day: 'numeric',
                      hour: '2-digit',
                      minute: '2-digit',
                    })
                  : 'Just now';

                return (
                  <li
                    key={comment.id}
                    className="pb-2.5 border-b border-slate-100 dark:border-[#1C2330] last:border-b-0 last:pb-0"
                  >
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="font-medium text-slate-900 dark:text-slate-100 truncate">
                          {comment.userName}
                        </span>
                        <span aria-hidden="true" className="text-slate-500">
                          ·
                        </span>
                        <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400 shrink-0">
                          {timestampStr}
                        </span>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        {isAuthor && editingCommentId !== comment.id && (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingCommentId(comment.id);
                              setEditingCommentText(comment.content);
                            }}
                            aria-label="Edit comment"
                            className="p-0.5 text-slate-400 hover:text-slate-200"
                          >
                            <Pencil className="w-3 h-3" />
                          </button>
                        )}
                        {canRemove && (
                          <button
                            type="button"
                            onClick={() => onDeleteComment(task.id, comment.id)}
                            aria-label="Delete comment"
                            className="p-0.5 text-slate-400 hover:text-red-500"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    </div>

                    {editingCommentId === comment.id ? (
                      <div className="mt-1.5 space-y-1.5">
                        <textarea
                          rows={2}
                          maxLength={BLUEPRINT_LIMITS.COMMENT_MAX}
                          value={editingCommentText}
                          onChange={(e) => setEditingCommentText(e.target.value)}
                          className="w-full px-2 py-1.5 text-xs bg-slate-50 dark:bg-[#0D1117] border border-slate-300 dark:border-[#232B38] rounded text-slate-900 dark:text-slate-100"
                        />
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => handleSaveCommentEdit(comment.id)}
                            className="px-2.5 py-1 text-[11px] font-medium bg-blue-600 text-white rounded"
                          >
                            Save
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingCommentId(null)}
                            className="px-2 py-1 text-[11px] text-slate-400"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : (
                      <p className="mt-1 text-xs text-slate-700 dark:text-slate-300 whitespace-pre-wrap leading-relaxed">
                        {comment.content}
                      </p>
                    )}
                  </li>
                );
              })}
            </ul>
          )}

          <form onSubmit={handlePostComment} className="space-y-2">
            <textarea
              rows={2}
              maxLength={BLUEPRINT_LIMITS.COMMENT_MAX}
              value={newComment}
              onChange={(e) => setNewComment(e.target.value)}
              placeholder="Post update..."
              aria-label="Post update"
              className="w-full px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-[#0D1117] border border-slate-200 dark:border-[#232B38] rounded text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-blue-500"
            />
            <button
              type="submit"
              disabled={postingComment || !newComment.trim()}
              className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-slate-200 disabled:opacity-50 rounded transition-colors"
            >
              <Send className="w-3 h-3" />
              <span>{postingComment ? 'Posting...' : 'Send Comment'}</span>
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};
