import { Pencil, Plus, Trash2 } from 'lucide-react';
import React, { useState } from 'react';
import { BLUEPRINT_LIMITS, isValidHexColor } from '../lib/validation';
import { Tag, TaskTag } from '../types';

const PRESET_COLORS = [
  '#2563EB',
  '#0D9488',
  '#16A34A',
  '#D97706',
  '#DC2626',
  '#4F46E5',
  '#0284C7',
  '#475569',
];

interface TagsManagerProps {
  tags: Tag[];
  taskTags: TaskTag[];
  canManage: boolean;
  onCreateTag: (data: { name: string; color: string; description: string }) => Promise<void>;
  onUpdateTag: (
    tagId: string,
    data: { name: string; color: string; description: string }
  ) => Promise<void>;
  onDeleteTag: (tagId: string) => Promise<void>;
}

export const TagsManager: React.FC<TagsManagerProps> = ({
  tags,
  taskTags,
  canManage,
  onCreateTag,
  onUpdateTag,
  onDeleteTag,
}) => {
  const [name, setName] = useState('');
  const [color, setColor] = useState(PRESET_COLORS[0]);
  const [description, setDescription] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const resetForm = () => {
    setName('');
    setColor(PRESET_COLORS[0]);
    setDescription('');
    setEditingId(null);
    setError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('Tag name is required.');
      return;
    }
    if (!isValidHexColor(color)) {
      setError('Enter a valid 6-digit hex color (e.g. #2563EB).');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      if (editingId) {
        await onUpdateTag(editingId, { name, color, description });
      } else {
        await onCreateTag({ name, color, description });
      }
      resetForm();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save tag.');
    } finally {
      setSubmitting(false);
    }
  };

  const startEdit = (tag: Tag) => {
    setEditingId(tag.id);
    setName(tag.name);
    setColor(tag.color);
    setDescription(tag.description ?? '');
    setError(null);
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Project Tags
          </h2>
          <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
            {tags.length} total
          </span>
        </div>

        {tags.length === 0 ? (
          <div className="p-10 text-center">
            <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
              No tags created yet
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Tags help categorize tasks across workflows and filter boards quickly.
            </p>
          </div>
        ) : (
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400">
                <th className="py-2.5 px-5">Tag</th>
                <th className="py-2.5 px-4">Description</th>
                <th className="py-2.5 px-4 text-right">Tasks</th>
                {canManage && <th className="py-2.5 px-5 text-right">Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-sm">
              {tags.map((tag) => {
                const count = taskTags.filter((tt) => tt.tagId === tag.id).length;
                return (
                  <tr key={tag.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-3 px-5 whitespace-nowrap">
                      <span className="inline-flex items-center gap-2 font-medium text-slate-900 dark:text-slate-100">
                        <span
                          className="w-2.5 h-2.5 rounded-[2px] shrink-0"
                          style={{ backgroundColor: tag.color }}
                          aria-hidden="true"
                        />
                        <span>{tag.name}</span>
                      </span>
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-400">
                      {tag.description || '—'}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-xs text-slate-600 dark:text-slate-300">
                      {count}
                    </td>
                    {canManage && (
                      <td className="py-3 px-5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => startEdit(tag)}
                            aria-label={`Edit ${tag.name}`}
                            className="p-1.5 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 rounded hover:bg-slate-100 dark:hover:bg-slate-800"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteTag(tag.id)}
                            aria-label={`Delete ${tag.name}`}
                            className="p-1.5 text-slate-500 hover:text-red-600 dark:text-slate-400 dark:hover:text-red-400 rounded hover:bg-slate-100 dark:hover:bg-slate-800"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {canManage && (
        <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            {editingId ? 'Edit Tag' : 'Create Tag'}
          </h3>
          <form onSubmit={handleSubmit} className="mt-4 space-y-4">
            <div>
              <label
                htmlFor="tag-name"
                className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1"
              >
                Name
              </label>
              <input
                id="tag-name"
                type="text"
                required
                maxLength={BLUEPRINT_LIMITS.TAG_NAME_MAX}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Security"
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div>
              <label
                htmlFor="tag-color"
                className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1"
              >
                Color
              </label>
              <div className="flex flex-wrap items-center gap-2 mb-2">
                {PRESET_COLORS.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    onClick={() => setColor(hex)}
                    aria-label={`Select color ${hex}`}
                    className={`w-6 h-6 rounded border ${
                      color.toUpperCase() === hex
                        ? 'ring-2 ring-offset-2 ring-blue-600 dark:ring-offset-slate-900 border-white'
                        : 'border-slate-300 dark:border-slate-700'
                    }`}
                    style={{ backgroundColor: hex }}
                  />
                ))}
              </div>
              <input
                id="tag-color"
                type="text"
                maxLength={7}
                value={color}
                onChange={(e) => setColor(e.target.value)}
                className="w-full px-3 py-1.5 text-sm font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div>
              <label
                htmlFor="tag-desc"
                className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1"
              >
                Description
              </label>
              <input
                id="tag-desc"
                type="text"
                maxLength={BLUEPRINT_LIMITS.TAG_DESC_MAX}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Optional scope or usage note"
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            {error && (
              <p className="text-xs text-red-600 dark:text-red-400" role="alert">
                {error}
              </p>
            )}

            <div className="flex items-center justify-end gap-2">
              {editingId && (
                <button
                  type="button"
                  onClick={resetForm}
                  className="px-3 py-2 text-sm font-medium text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md"
                >
                  Cancel
                </button>
              )}
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white rounded-md transition-colors whitespace-nowrap"
              >
                <Plus className="w-4 h-4" />
                <span>{submitting ? 'Saving...' : editingId ? 'Save Tag' : 'Add Tag'}</span>
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
