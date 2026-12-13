import { Copy, Trash2, UserPlus } from 'lucide-react';
import React, { useState } from 'react';
import { ProjectMember } from '../types';

interface MembersManagerProps {
  members: ProjectMember[];
  currentUserId: string;
  isProjectOwner: boolean;
  onAddMember: (targetUid: string, role: 'editor' | 'viewer') => Promise<void>;
  onUpdateRole: (memberUid: string, role: 'editor' | 'viewer') => Promise<void>;
  onRemoveMember: (memberUid: string) => Promise<void>;
}

export const MembersManager: React.FC<MembersManagerProps> = ({
  members,
  currentUserId,
  isProjectOwner,
  onAddMember,
  onUpdateRole,
  onRemoveMember,
}) => {
  const [targetUid, setTargetUid] = useState('');
  const [role, setRole] = useState<'editor' | 'viewer'>('editor');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const handleCopyUid = async () => {
    try {
      await navigator.clipboard.writeText(currentUserId);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard unavailable
    }
  };

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetUid.trim()) {
      setError('Enter a teammate User ID.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await onAddMember(targetUid.trim(), role);
      setTargetUid('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to add member.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Project Members
          </h2>
          <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
            {members.length} active
          </span>
        </div>

        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400">
              <th className="py-2.5 px-5">Member</th>
              <th className="py-2.5 px-4">Role</th>
              <th className="py-2.5 px-5 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-sm">
            {members.map((member) => {
              const isSelf = member.userId === currentUserId;
              const isOwnerRow = member.role === 'owner';
              return (
                <tr key={member.userId} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                  <td className="py-3 px-5">
                    <p className="font-medium text-slate-900 dark:text-slate-100">
                      {member.displayName} {isSelf ? '(You)' : ''}
                    </p>
                    <p className="text-xs font-mono text-slate-500 dark:text-slate-400 truncate max-w-[220px]">
                      {member.userId}
                    </p>
                  </td>
                  <td className="py-3 px-4">
                    {isProjectOwner && !isOwnerRow ? (
                      <select
                        aria-label={`Role for ${member.displayName}`}
                        value={member.role}
                        onChange={(e) =>
                          onUpdateRole(member.userId, e.target.value as 'editor' | 'viewer')
                        }
                        className="px-2.5 py-1 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded text-slate-800 dark:text-slate-200"
                      >
                        <option value="editor">Editor</option>
                        <option value="viewer">Viewer</option>
                      </select>
                    ) : (
                      <span className="text-xs font-medium capitalize text-slate-700 dark:text-slate-300">
                        {member.role}
                      </span>
                    )}
                  </td>
                  <td className="py-3 px-5 text-right">
                    {!isOwnerRow && (isProjectOwner || isSelf) && (
                      <button
                        type="button"
                        onClick={() => onRemoveMember(member.userId)}
                        aria-label={`Remove ${member.displayName}`}
                        className="p-1.5 text-slate-500 hover:text-red-600 dark:text-slate-400 dark:hover:text-red-400 rounded hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="lg:col-span-5 space-y-4">
        {isProjectOwner && (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Add Collaborator
            </h3>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Invite another signed-in teammate using their Workspace User ID.
            </p>
            <form onSubmit={handleAdd} className="mt-4 space-y-3">
              <div>
                <label
                  htmlFor="member-uid"
                  className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1"
                >
                  Teammate User ID
                </label>
                <input
                  id="member-uid"
                  type="text"
                  value={targetUid}
                  onChange={(e) => setTargetUid(e.target.value)}
                  placeholder="Paste User ID"
                  className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              <div>
                <label
                  htmlFor="member-role"
                  className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1"
                >
                  Permission Role
                </label>
                <select
                  id="member-role"
                  value={role}
                  onChange={(e) => setRole(e.target.value as 'editor' | 'viewer')}
                  className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100"
                >
                  <option value="editor">Editor — Create &amp; edit tasks and tags</option>
                  <option value="viewer">Viewer — Comment &amp; update assigned task status</option>
                </select>
              </div>

              {error && (
                <p className="text-xs text-red-600 dark:text-red-400" role="alert">
                  {error}
                </p>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white rounded-md transition-colors whitespace-nowrap"
              >
                <UserPlus className="w-4 h-4" />
                <span>{submitting ? 'Adding...' : 'Add Member'}</span>
              </button>
            </form>
          </div>
        )}

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Your Workspace User ID
          </h3>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Share this ID with project owners to be added to their projects.
          </p>
          <div className="mt-3 flex items-center gap-2">
            <code className="flex-1 px-3 py-2 text-xs font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded text-slate-700 dark:text-slate-300 truncate">
              {currentUserId}
            </code>
            <button
              type="button"
              onClick={handleCopyUid}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-md whitespace-nowrap"
            >
              <Copy className="w-3.5 h-3.5" />
              <span>{copied ? 'Copied' : 'Copy'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
