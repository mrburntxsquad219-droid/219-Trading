import { FolderPlus, Pencil, Search, Sparkles, Trash2, X } from 'lucide-react';
import React, { useMemo, useState } from 'react';
import { formatDeadlineRelative } from '../lib/validation';
import { Project } from '../types';

type WatchFilter = 'all' | 'owned' | 'shared';

interface ProjectWatchSidebarProps {
  projects: Project[];
  currentUserId: string;
  selectedProjectId: string | null;
  loading: boolean;
  seeding: boolean;
  onSelectProject: (projectId: string) => void;
  onOpenNewProject: () => void;
  onOpenEditProject: (project: Project) => void;
  onDeleteProject: (project: Project) => Promise<void>;
  onSeedSampleProject: () => Promise<void>;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

export const ProjectWatchSidebar: React.FC<ProjectWatchSidebarProps> = ({
  projects,
  currentUserId,
  selectedProjectId,
  loading,
  seeding,
  onSelectProject,
  onOpenNewProject,
  onOpenEditProject,
  onDeleteProject,
  onSeedSampleProject,
  mobileOpen,
  onCloseMobile,
}) => {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<WatchFilter>('all');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return projects.filter((p) => {
      if (filter === 'owned' && p.ownerId !== currentUserId) return false;
      if (filter === 'shared' && p.ownerId === currentUserId) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.ownerName.toLowerCase().includes(q)
      );
    });
  }, [projects, filter, search, currentUserId]);

  const handleConfirmDelete = async (proj: Project) => {
    setDeletingId(proj.id);
    try {
      await onDeleteProject(proj);
    } finally {
      setDeletingId(null);
      setConfirmDeleteId(null);
    }
  };

  const panel = (
    <div className="h-full w-72 bg-white dark:bg-[#11161F] border-r border-slate-200 dark:border-[#232B38] flex flex-col">
      <div className="px-3.5 py-2.5 border-b border-slate-200 dark:border-[#232B38] flex items-center justify-between gap-2 bg-slate-50/70 dark:bg-[#151B26] shrink-0">
        <span className="text-xs font-semibold tracking-tight text-slate-800 dark:text-slate-200">
          Project Watch
        </span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => {
              onOpenNewProject();
              onCloseMobile();
            }}
            title="New Project"
            aria-label="New Project"
            className="p-1.5 text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-[#1E2634] rounded transition-colors"
          >
            <FolderPlus className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Close Project Watch"
            className="lg:hidden p-1.5 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 rounded"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <div className="p-2.5 space-y-2 border-b border-slate-200 dark:border-[#232B38] shrink-0">
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Find project..."
            aria-label="Find project"
            className="w-full pl-8 pr-2.5 py-1.5 text-xs bg-slate-50 dark:bg-[#0D1117] border border-slate-200 dark:border-[#232B38] rounded text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-blue-500"
          />
        </div>

        <div className="grid grid-cols-3 gap-1 p-0.5 bg-slate-100 dark:bg-[#0D1117] border border-slate-200 dark:border-[#232B38] rounded">
          {(
            [
              { id: 'all', label: 'All' },
              { id: 'owned', label: 'Owned' },
              { id: 'shared', label: 'Shared' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`py-1 text-[11px] font-medium rounded-xs transition-colors ${
                filter === tab.id
                  ? 'bg-white dark:bg-[#1E2634] text-slate-900 dark:text-slate-100'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      <div className="px-3 py-1.5 border-b border-slate-200 dark:border-[#232B38] flex items-center justify-between text-[11px] font-medium text-slate-500 dark:text-slate-400 shrink-0">
        <span>Name</span>
        <span>Deadline</span>
      </div>

      <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-[#1C2330]">
        {loading ? (
          <div className="p-4 text-xs text-slate-500 dark:text-slate-400">
            Loading watchlist...
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-5 text-center space-y-3">
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {projects.length === 0 ? 'No projects in watchlist.' : 'No matching projects.'}
            </p>
            {projects.length === 0 && (
              <button
                type="button"
                onClick={onSeedSampleProject}
                disabled={seeding}
                className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-blue-600 hover:bg-blue-700 text-white rounded transition-colors"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>{seeding ? 'Loading...' : 'Load Sample Project'}</span>
              </button>
            )}
          </div>
        ) : (
          filtered.map((proj) => {
            const isSelected = selectedProjectId === proj.id;
            const isOwner = proj.ownerId === currentUserId;
            const deadlineInfo = formatDeadlineRelative(proj.deadline);
            return (
              <div
                key={proj.id}
                className={`group px-3 py-2.5 transition-colors ${
                  isSelected
                    ? 'bg-blue-50/80 dark:bg-[#192436]'
                    : 'hover:bg-slate-50 dark:hover:bg-[#161D29]'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      onSelectProject(proj.id);
                      onCloseMobile();
                    }}
                    className="min-w-0 flex-1 text-left"
                  >
                    <p
                      className={`text-xs font-semibold truncate ${
                        isSelected
                          ? 'text-blue-700 dark:text-blue-400'
                          : 'text-slate-900 dark:text-slate-100'
                      }`}
                    >
                      {proj.name}
                    </p>
                    <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      {proj.ownerName}
                    </p>
                  </button>

                  <div className="text-right shrink-0">
                    <span
                      className={`block text-[11px] font-mono tabular-nums ${
                        deadlineInfo.state === 'overdue'
                          ? 'text-red-600 dark:text-red-400'
                          : deadlineInfo.state === 'warning'
                          ? 'text-amber-600 dark:text-amber-400'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {proj.deadline || '—'}
                    </span>

                    {isOwner && (
                      <div className="mt-1 flex items-center justify-end gap-1 opacity-80 group-hover:opacity-100">
                        <button
                          type="button"
                          onClick={() => onOpenEditProject(proj)}
                          aria-label={`Edit ${proj.name}`}
                          className="p-0.5 text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
                        >
                          <Pencil className="w-3 h-3" />
                        </button>
                        {confirmDeleteId === proj.id ? (
                          <button
                            type="button"
                            disabled={deletingId === proj.id}
                            onClick={() => handleConfirmDelete(proj)}
                            className="px-1.5 py-0.5 text-[10px] font-medium bg-red-600 text-white rounded"
                          >
                            {deletingId === proj.id ? '...' : 'Del'}
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(proj.id)}
                            aria-label={`Delete ${proj.name}`}
                            className="p-0.5 text-slate-400 hover:text-red-500"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      <div className="p-2.5 border-t border-slate-200 dark:border-[#232B38] bg-slate-50/70 dark:bg-[#151B26] shrink-0">
        <button
          type="button"
          onClick={() => {
            onOpenNewProject();
            onCloseMobile();
          }}
          className="w-full py-1.5 px-3 text-xs font-medium bg-blue-600 hover:bg-blue-700 text-white rounded transition-colors"
        >
          + Create Project
        </button>
      </div>
    </div>
  );

  return (
    <>
      <aside className="hidden lg:block shrink-0 h-full">{panel}</aside>
      {mobileOpen && (
        <div className="lg:hidden fixed inset-0 z-50 flex">
          <div
            className="fixed inset-0 bg-slate-950/60"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <div className="relative z-10 h-full">{panel}</div>
        </div>
      )}
    </>
  );
};
