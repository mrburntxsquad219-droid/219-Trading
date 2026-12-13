# Security Specification & Threat Model

## 1. Data Invariants
1. **PII Isolation**: User email addresses are stored exclusively in `/users/{userId}` and are readable only by `request.auth.uid == userId` or verified admins. Non-PII collaborator fields (`displayName`, `avatarUrl`, `role`) live in `/directory/{userId}`.
2. **Prevent Self-Assigned Roles**: Users creating their own `/users/{userId}` or `/directory/{userId}` records cannot self-assign `role: 'admin'` or `'lead'` (must be `'member'`, unless email matches verified bootstrapped admin). Users cannot modify `role` via self-update.
3. **Atomic Project Ownership**: Creating `/projects/{projectId}` requires `ownerId == request.auth.uid`, `createdAt == request.time`, and an atomic `/projects/{projectId}/members/{request.auth.uid}` owner record (`existsAfter`).
4. **Master Gate Membership**: All reads and writes on `tasks`, `comments`, `tags`, and `taskTags` require active membership in `/projects/{projectId}/members/{request.auth.uid}` (or admin).
5. **Task Referential & Workflow Integrity**: A `Task` cannot exist without a valid parent `Project` and an `assigneeId` who is an active member of that `Project`. Once a task reaches `'archived'`, non-admins cannot modify it. Assignees with viewer role can only update `['status', 'updatedAt']`; owners/editors can update non-immutable task fields.
6. **Comment Ownership & Temporal Integrity**: Comments require `userId == request.auth.uid`, `createdAt == request.time`, and an existing parent `Task`. Only the author can edit comment `content`; author or project owner can delete.
7. **Composite TaskTag Integrity**: `TaskTag` document IDs must equal `${taskId}__${tagId}` and both referenced `Task` and `Tag` documents must exist in the same project.
8. **Strict Query Enforcement**: Every `allow list` rule enforces ownership or project membership via `resource.data` or bound parent path checks; no blanket `isSignedIn()` list rules exist.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Self-Privilege Escalation (`users/uid1`)**: `{ uid: "uid1", email: "a@b.com", displayName: "Eve", role: "admin", createdAt: NOW, updatedAt: NOW }` -> **DENIED** (role cannot be `'admin'` on self-create).
2. **PII Scraping (`GET /users/uid2` as `uid1`)**: Unprivileged user requests another user's `/users/{uid2}` -> **DENIED**.
3. **Shadow Ghost Field Injection (`POST /projects/p1`)**: Valid project fields plus `isVerified: true` -> **DENIED** (`keys().hasOnly(...)` rejects unknown keys).
4. **Client Timestamp Forgery (`POST /projects/p1`)**: `createdAt` set to past date instead of `request.time` -> **DENIED**.
5. **Orphaned Project Without Owner Member (`POST /projects/p1`)**: Creating project without batched `/members/{uid}` -> **DENIED** (`existsAfter` check fails).
6. **ID Poisoning (`POST /projects/<1500-char-id>`)**: Oversized or invalid-character document ID -> **DENIED** (`isValidId` rejects >128 chars or invalid chars).
7. **Task Assigned to Non-Member (`POST /projects/p1/tasks/t1`)**: `assigneeId` points to an outsider not in `/projects/p1/members` -> **DENIED**.
8. **Viewer Escalation on Task Update (`PATCH /projects/p1/tasks/t1`)**: Viewer-role assignee attempts to change `title` or `assigneeId` -> **DENIED** (`affectedKeys().hasOnly(['status', 'updatedAt'])`).
9. **Terminal State Violation (`PATCH /projects/p1/tasks/t1`)**: Non-admin attempts to edit a task whose existing `status == 'archived'` -> **DENIED**.
10. **Comment Identity Spoofing (`POST /projects/p1/tasks/t1/comments/c1`)**: `userId` set to another user's UID -> **DENIED** (`userId == request.auth.uid`).
11. **Orphaned TaskTag (`POST /projects/p1/taskTags/t1__nonexistent`)**: Referencing a tag ID that does not exist in `/projects/p1/tags` -> **DENIED** (`exists(...)` fails).
12. **Blanket Collection Enumeration (`LIST /users` or `LIST /projects` without owner filter)**: Querying `/projects` without `where('ownerId', '==', uid)` -> **DENIED**.
