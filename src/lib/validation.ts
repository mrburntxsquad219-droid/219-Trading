/**
 * Validation constants and helpers synchronized verbatim with firebase-blueprint.json
 * and firestore.rules constraints.
 */

export const BLUEPRINT_LIMITS = {
  ID_MIN: 1,
  ID_MAX: 128,
  ID_PATTERN: /^[a-zA-Z0-9_-]+$/,

  EMAIL_MIN: 3,
  EMAIL_MAX: 254,

  DISPLAY_NAME_MIN: 1,
  DISPLAY_NAME_MAX: 80,

  USERNAME_MIN: 3,
  USERNAME_MAX: 32,
  USERNAME_PATTERN: /^[a-zA-Z0-9_.-]+$/,
  USERNAME_KEY_PATTERN: /^[a-z0-9_.-]+$/,

  AVATAR_URL_MAX: 500,

  PROJECT_NAME_MIN: 1,
  PROJECT_NAME_MAX: 120,
  PROJECT_DESC_MAX: 2000,

  DATE_PATTERN: /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/,

  TASK_TITLE_MIN: 1,
  TASK_TITLE_MAX: 160,
  TASK_DESC_MAX: 4000,

  COMMENT_MIN: 1,
  COMMENT_MAX: 2000,

  TAG_NAME_MIN: 1,
  TAG_NAME_MAX: 40,
  TAG_COLOR_PATTERN: /^#[0-9a-fA-F]{6}$/,
  TAG_DESC_MAX: 200,
} as const;

export const ALLOWED_TASK_STATUSES = ['todo', 'in_progress', 'in_review', 'done', 'archived'] as const;
export const ALLOWED_USER_ROLES = ['member', 'lead', 'admin'] as const;
export const ALLOWED_PROJECT_ROLES = ['owner', 'editor', 'viewer'] as const;

export function isValidId(id: string): boolean {
  return (
    typeof id === 'string' &&
    id.length >= BLUEPRINT_LIMITS.ID_MIN &&
    id.length <= BLUEPRINT_LIMITS.ID_MAX &&
    BLUEPRINT_LIMITS.ID_PATTERN.test(id)
  );
}

export function normalizeUsername(username: string): string {
  return username.trim().toLowerCase();
}

export function isValidUsername(username: string): boolean {
  const trimmed = username.trim();
  return (
    trimmed.length >= BLUEPRINT_LIMITS.USERNAME_MIN &&
    trimmed.length <= BLUEPRINT_LIMITS.USERNAME_MAX &&
    BLUEPRINT_LIMITS.USERNAME_PATTERN.test(trimmed)
  );
}

export function isValidDateStr(value: string): boolean {
  return (
    typeof value === 'string' &&
    value.length === 10 &&
    BLUEPRINT_LIMITS.DATE_PATTERN.test(value)
  );
}

export function isValidHexColor(value: string): boolean {
  return (
    typeof value === 'string' &&
    value.length === 7 &&
    BLUEPRINT_LIMITS.TAG_COLOR_PATTERN.test(value)
  );
}

export function sanitizeText(value: string, maxLength: number): string {
  return value.trim().slice(0, maxLength);
}

export function generateSafeId(prefix = 'id'): string {
  const randomPart =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 16)
      : Math.random().toString(36).slice(2, 14);
  return `${prefix}_${randomPart}`.slice(0, BLUEPRINT_LIMITS.ID_MAX);
}

export function formatDeadlineRelative(dateStr?: string): { text: string; state: 'normal' | 'warning' | 'overdue' } {
  if (!dateStr || !isValidDateStr(dateStr)) {
    return { text: 'No date', state: 'normal' };
  }
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const target = new Date(`${dateStr}T00:00:00`);
  const diffDays = Math.round((target.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));

  if (diffDays < 0) {
    return { text: `${dateStr} (Overdue)`, state: 'overdue' };
  }
  if (diffDays <= 3) {
    return { text: `${dateStr} (Soon)`, state: 'warning' };
  }
  return { text: dateStr, state: 'normal' };
}
