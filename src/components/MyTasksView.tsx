import { RefreshCw } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { formatDeadlineRelative } from '../lib/validation';
import { fetchAllProjectTasksForUser, updateTaskStatus } from '../services/firestoreService';
import { Project, Task, TaskStatus, TASK_STATUS_META } from '../types';

interface MyTasksViewProps {
  currentUserId: string;
  projects: Project[];
  onOpenProject: (projectId: string) => void;
}

export const MyTasksView: React.FC<MyTasksViewProps> = ({
  currentUserId,
  projects,
  onOpenProject,
}) => {
  const [tasks, setTasks] = useState<Array<Task & { projectName: string }>>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<'active' | 'done' | 'all'>('active');

  const loadTasks = async () => {
    setLoading(true);
    try {
      const items = await fetchAllProjectTasksForUser(currentUserId, projects);
      setTasks(items);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadTasks();
  }, [currentUserId, projects.length]);

  const visibleTasks = tasks.filter((t) => {
    if (statusFilter === 'active') {
      return t.status === 'todo' || t.status === 'in_progress' || t.status === 'in_review';
    }
    if (statusFilter === 'done') {
      return t.status === 'done' || t.status === 'archived';
    }
    return true;
  });

  const handleStatusChange = async (projectId: string, taskId: string, status: TaskStatus) => {
    await updateTaskStatus(projectId, taskId, status);
    setTasks((prev) =>
      prev.map((t) => (t.id === taskId ? { ...t, status } : t))
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            My Assigned Tasks
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Tasks assigned to you across all projects you belong to.
          </p>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <div className="inline-flex items-center p-1 bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg">
            {(['active', 'done', 'all'] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => setStatusFilter(mode)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md capitalize transition-colors whitespace-nowrap ${
                  statusFilter === mode
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                {mode}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={loadTasks}
            aria-label="Refresh assigned tasks"
            className="p-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
        {loading ? (
          <div className="p-8 text-sm text-slate-500 dark:text-slate-400">
            Loading assigned tasks...
          </div>
        ) : visibleTasks.length === 0 ? (
          <div className="p-12 text-center">
            <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
              No tasks found in this view
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Tasks assigned to you in any project will appear here.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400">
                  <th className="py-3 px-5">Task</th>
                  <th className="py-3 px-4">Project</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-5 text-right">Due Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-sm">
                {visibleTasks.map((task) => {
                  const dueInfo = formatDeadlineRelative(task.dueDate);
                  return (
                    <tr key={task.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="py-3 px-5 font-medium text-slate-900 dark:text-slate-100">
                        {task.title}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => onOpenProject(task.projectId)}
                          className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
                        >
                          {task.projectName}
                        </button>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        {task.status === 'archived' ? (
                          <span className="text-xs text-slate-500">Archived</span>
                        ) : (
                          <select
                            aria-label={`Status for ${task.title}`}
                            value={task.status}
                            onChange={(e) =>
                              handleStatusChange(
                                task.projectId,
                                task.id,
                                e.target.value as TaskStatus
                              )
                            }
                            className="px-2 py-1 text-xs bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded text-slate-800 dark:text-slate-200"
                          >
                            {(['todo', 'in_progress', 'in_review', 'done'] as TaskStatus[]).map(
                              (st) => (
                                <option key={st} value={st}>
                                  {TASK_STATUS_META[st].label}
                                </option>
                              )
                            )}
                          </select>
                        )}
                      </td>
                      <td className="py-3 px-5 text-right font-mono tabular-nums text-xs whitespace-nowrap">
                        <span
                          className={
                            dueInfo.state === 'overdue' && task.status !== 'done'
                              ? 'text-red-600 dark:text-red-400 font-medium'
                              : dueInfo.state === 'warning' && task.status !== 'done'
                              ? 'text-amber-600 dark:text-amber-400 font-medium'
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
          </div>
        )}
      </div>
    </div>
  );
};
