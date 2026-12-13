import { Copy, Shield } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { BLUEPRINT_LIMITS } from '../lib/validation';
import {
  listAllDirectoryUsersAsAdmin,
  updateOwnProfile,
  updateUserRoleAsAdmin,
} from '../services/firestoreService';
import { UserDirectory, UserPrivate, UserRole } from '../types';

interface ProfileViewProps {
  privateUser: UserPrivate;
  onProfileUpdated: (displayName: string, avatarUrl: string) => void;
}

export const ProfileView: React.FC<ProfileViewProps> = ({ privateUser, onProfileUpdated }) => {
  const [displayName, setDisplayName] = useState(privateUser.displayName);
  const [avatarUrl, setAvatarUrl] = useState(privateUser.avatarUrl ?? '');
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const [directoryUsers, setDirectoryUsers] = useState<UserDirectory[]>([]);
  const [loadingAdminList, setLoadingAdminList] = useState(false);

  const isAdmin = privateUser.role === 'admin';

  useEffect(() => {
    setDisplayName(privateUser.displayName);
    setAvatarUrl(privateUser.avatarUrl ?? '');
  }, [privateUser]);

  useEffect(() => {
    if (!isAdmin) return;
    setLoadingAdminList(true);
    listAllDirectoryUsersAsAdmin()
      .then((list) => setDirectoryUsers(list))
      .finally(() => setLoadingAdminList(false));
  }, [isAdmin]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setMessage(null);
    setError(null);
    try {
      await updateOwnProfile(privateUser.uid, displayName, avatarUrl);
      onProfileUpdated(displayName.trim(), avatarUrl.trim());
      setMessage('Profile updated');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update profile.');
    } finally {
      setSaving(false);
    }
  };

  const handleCopyUid = async () => {
    try {
      await navigator.clipboard.writeText(privateUser.uid);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard unavailable
    }
  };

  const handleRoleChange = async (uid: string, role: UserRole) => {
    await updateUserRoleAsAdmin(uid, role);
    setDirectoryUsers((prev) =>
      prev.map((u) => (u.uid === uid ? { ...u, role } : u))
    );
  };

  return (
    <div className="space-y-8 max-w-4xl">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
          Account &amp; Roles
        </h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          Manage your profile identity and review your workspace permissions.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-6">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Profile Details
          </h2>
          <form onSubmit={handleSave} className="mt-4 space-y-4">
            <div>
              <label
                htmlFor="profile-email"
                className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1"
              >
                Email (Private)
              </label>
              <input
                id="profile-email"
                type="email"
                disabled
                value={privateUser.email}
                className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-md text-slate-500 dark:text-slate-400"
              />
            </div>

            <div>
              <label
                htmlFor="profile-name"
                className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1"
              >
                Display Name
              </label>
              <input
                id="profile-name"
                type="text"
                required
                maxLength={BLUEPRINT_LIMITS.DISPLAY_NAME_MAX}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div>
              <label
                htmlFor="profile-avatar"
                className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1"
              >
                Avatar URL (Optional)
              </label>
              <input
                id="profile-avatar"
                type="url"
                maxLength={BLUEPRINT_LIMITS.AVATAR_URL_MAX}
                value={avatarUrl}
                onChange={(e) => setAvatarUrl(e.target.value)}
                placeholder="https://..."
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            {error && (
              <p className="text-xs text-red-600 dark:text-red-400" role="alert">
                {error}
              </p>
            )}
            {message && (
              <p className="text-xs text-emerald-600 dark:text-emerald-400">{message}</p>
            )}

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 text-sm font-medium bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white rounded-md transition-colors whitespace-nowrap"
              >
                {saving ? 'Saving...' : 'Save Profile'}
              </button>
            </div>
          </form>
        </div>

        <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-6 space-y-4">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Workspace Identity
            </h2>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Global role: <span className="font-medium capitalize text-slate-800 dark:text-slate-200">{privateUser.role}</span>
            </p>
            {privateUser.username && (
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Username: <span className="font-mono font-medium text-slate-800 dark:text-slate-200">@{privateUser.username}</span>
              </p>
            )}
          </div>
          <div>
            <p className="text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
              User ID (for Project Invites)
            </p>
            <div className="flex items-center gap-2">
              <code className="flex-1 px-3 py-2 text-xs font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded text-slate-700 dark:text-slate-300 truncate">
                {privateUser.uid}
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

      {isAdmin && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 inline-flex items-center gap-2">
              <Shield className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              <span>Workspace Role Administration</span>
            </h2>
            <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
              {directoryUsers.length} users
            </span>
          </div>

          {loadingAdminList ? (
            <div className="p-6 text-sm text-slate-500">Loading workspace directory...</div>
          ) : (
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400">
                  <th className="py-2.5 px-5">User</th>
                  <th className="py-2.5 px-4">User ID</th>
                  <th className="py-2.5 px-5 text-right">Global Role</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-sm">
                {directoryUsers.map((u) => (
                  <tr key={u.uid} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-3 px-5 font-medium text-slate-900 dark:text-slate-100">
                      {u.displayName}
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-500 dark:text-slate-400">
                      {u.uid}
                    </td>
                    <td className="py-3 px-5 text-right">
                      <select
                        aria-label={`Global role for ${u.displayName}`}
                        value={u.role}
                        onChange={(e) => handleRoleChange(u.uid, e.target.value as UserRole)}
                        className="px-2.5 py-1 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded text-slate-800 dark:text-slate-200"
                      >
                        <option value="member">Member</option>
                        <option value="lead">Lead</option>
                        <option value="admin">Admin</option>
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
    </div>
  );
};
