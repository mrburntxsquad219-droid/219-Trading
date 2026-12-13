import { ChevronDown, ChevronUp } from 'lucide-react';
import React, { useState } from 'react';
import { formatDeadlineRelative } from '../lib/validation';
import { Tag, Task, TaskStatus, TASK_STATUS_META } from '../types';

type LedgerTab = 'all' | 'mine' | 'archived';

interface TradeWatchBottomDockProps {
  tasks: Task[];
  tagsByTaskId: Map<string, Tag[]>;
  selectedTaskId: string | null;
  currentUserId: string;
  canEditTasks: boolean;
  collapsed: boolean;
  onToggleCollapse: () => void;
  onSelectTask: (taskId: string) => void;
  onUpdateStatus: (taskId: string, status: TaskStatus) => Promise<void>;
}

export const TradeWatchBottomDock: React.FC<TradeWatchBottomDockProps> = ({
  tasks,
  tagsByTaskId,
  selectedTaskId,
  currentUserId,
  canEditTasks,
  collapsed,
  onToggleCollapse,
  onSelectTask,
  onUpdateStatus,
}) => {
  const [tab, setTab] = useState<LedgerTab>('all');

  const activeCount = tasks.filter(
    (t) => t.status === 'todo' || t.status === 'in_progress' || t.status === 'in_review'
  ).length;
  const doneCount = tasks.filter((t) => t.status === 'done').length;
  const archivedCount = tasks.filter((t) => t.status === 'archived').length;
  const overdueCount = tasks.filter((t) => {
    if (t.status === 'done' || t.status === 'archived') return false;
    return formatDeadlineRelative(t.dueDate).state === 'overdue';
  }).length;

  const visibleTasks = tasks.filter((t) => {
    if (tab === 'all') return t.status !== 'archived';
    if (tab === 'mine') return t.assigneeId === currentUserId && t.status !== 'archived';
    return t.status === 'archived';
  });

  return (
    <section
      aria-label="Task Watch Ledger"
      className="bg-white dark:bg-[#11161F] border-t border-slate-200 dark:border-[#232B38] shrink-0"
    >
      <div className="px-4 h-9 flex items-center justify-between gap-4 bg-slate-50/70 dark:bg-[#151B26] border-b border-slate-200 dark:border-[#232B38]">
        <div className="flex items-center gap-4 min-w-0">
          <button
            type="button"
            onClick={onToggleCollapse}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200 whitespace-nowrap"
          >
            {collapsed ? (
              <ChevronUp className="w-3.5 h-3.5" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5" />
            )}
            <span>Task Watch</span>
          </button>

          <div className="flex items-center gap-1">
            {(
              [
                { id: 'all', label: `Active (${activeCount + doneCount})` },
                { id: 'mine', label: 'My Tasks' },
                { id: 'archived', label: `Archived (${archivedCount})` },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setTab(item.id);
                  if (collapsed) onToggleCollapse();
                }}
                className={`px-2.5 py-1 text-[11px] font-medium rounded-xs transition-colors whitespace-nowrap ${
                  tab === item.id
                    ? 'bg-white dark:bg-[#1E2634] text-slate-900 dark:text-slate-100'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>

        <div className="hidden md:flex items-center gap-4 text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-400 shrink-0">
          <span>Open: {activeCount}</span>
          <span className="text-emerald-600 dark:text-emerald-400">Done: {doneCount}</span>
          <span className={overdueCount > 0 ? 'text-red-500' : ''}>
            Overdue: {overdueCount}
          </span>
        </div>
      </div>

      {!collapsed && (
        <div className="h-52 overflow-auto">
          {visibleTasks.length === 0 ? (
            <div className="h-full flex items-center justify-center text-xs text-slate-500 dark:text-slate-400">
              No tasks in this ledger view.
            </div>
          ) : (
            <table className="w-full text-left border-collapse">
              <thead className="sticky top-0 bg-slate-50 dark:bg-[#151B26] z-10">
                <tr className="border-b border-slate-200 dark:border-[#232B38] text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  <th className="py-2 px-4">ID</th>
                  <th className="py-2 px-3">Title</th>
                  <th className="py-2 px-3">Status</th>
                  <th className="py-2 px-3">Assignee</th>
                  <th className="py-2 px-3">Tags</th>
                  <th className="py-2 px-4 text-right">Due Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-[#1C2330] text-xs">
                {visibleTasks.map((task) => {
                  const isSelected = selectedTaskId === task.id;
                  const attachedTags = tagsByTaskId.get(task.id) ?? [];
                  const dueInfo = formatDeadlineRelative(task.dueDate);
                  const canChange =
                    task.status !== 'archived' &&
                    (canEditTasks || task.assigneeId === currentUserId);

                  return (
                    <tr
                      key={task.id}
                      onClick={() => onSelectTask(task.id)}
                      className={`cursor-pointer transition-colors ${
                        isSelected
                          ? 'bg-blue-50/80 dark:bg-[#192436]'
                          : 'hover:bg-slate-50 dark:hover:bg-[#161D29]'
                      }`}
                    >
                      <td className="py-2 px-4 font-mono text-[11px] text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        {task.id.slice(0, 10)}
                      </td>
                      <td className="py-2 px-3 font-medium text-slate-900 dark:text-slate-100 max-w-xs truncate">
                        {task.title}
                      </td>
                      <td
                        className="py-2 px-3 whitespace-nowrap"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {canChange ? (
                          <select
                            aria-label={`Status for ${task.title}`}
                            value={task.status}
                            onChange={(e) =>
                              onUpdateStatus(task.id, e.target.value as TaskStatus)
                            }
                            className="px-2 py-0.5 text-[11px] bg-white dark:bg-[#0D1117] border border-slate-200 dark:border-[#232B38] rounded text-slate-800 dark:text-slate-200"
                          >
                            {(['todo', 'in_progress', 'in_review', 'done'] as TaskStatus[]).map(
                              (st) => (
                                <option key={st} value={st}>
                                  {TASK_STATUS_META[st].label}
                                </option>
                              )
                            )}
                          </select>
                        ) : (
                          <span className={TASK_STATUS_META[task.status].toneClass}>
                            {TASK_STATUS_META[task.status].label}
                          </span>
                        )}
                      </td>
                      <td className="py-2 px-3 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        {task.assigneeName}
                      </td>
                      <td className="py-2 px-3">
                        {attachedTags.length === 0 ? (
                          <span className="text-slate-400">—</span>
                        ) : (
                          <div className="flex items-center gap-2">
                            {attachedTags.map((tag) => (
                              <span
                                key={tag.id}
                                className="inline-flex items-center gap-1 text-[11px] text-slate-600 dark:text-slate-300 whitespace-nowrap"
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
                      </td>
                      <td className="py-2 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                        <span
                          className={
                            dueInfo.state === 'overdue' && task.status !== 'done'
                              ? 'text-red-500'
                              : dueInfo.state === 'warning' && task.status !== 'done'
                              ? 'text-amber-500'
                              : 'text-slate-500 dark:text-slate-400'
                          }
                        >
                          {task.dueDate || '—'}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      )}
    </section>
  );
};
