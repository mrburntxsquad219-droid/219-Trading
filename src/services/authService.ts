import {
  Auth,
  createUserWithEmailAndPassword,
  deleteUser,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  updateProfile,
} from 'firebase/auth';
import { doc, Firestore, getDoc, serverTimestamp, writeBatch } from 'firebase/firestore';
import { auth, db } from '../firebase';
import {
  BLUEPRINT_LIMITS,
  isValidId,
  isValidUsername,
  normalizeUsername,
  sanitizeText,
} from '../lib/validation';
import { UserRole } from '../types';

import firebaseConfig from '../../firebase-applet-config.json';

const BOOTSTRAPPED_ADMIN_EMAIL = 'mr.burntxsquad219@gmail.com';

export type AuthProviderKind = 'google' | 'facebook' | 'email_password';

export const FIREBASE_CONSOLE_PROVIDERS_URL = `https://console.firebase.google.com/project/${firebaseConfig.projectId}/authentication/providers`;
export const FIREBASE_CONSOLE_SETTINGS_URL = `https://console.firebase.google.com/project/${firebaseConfig.projectId}/authentication/settings`;
export const FIREBASE_AUTH_HANDLER_URL = `https://${firebaseConfig.authDomain}/__/auth/handler`;

export class AuthFlowError extends Error {
  code?: string;
  provider?: AuthProviderKind;

  constructor(message: string, code?: string, provider?: AuthProviderKind) {
    super(message);
    this.name = 'AuthFlowError';
    this.code = code;
    this.provider = provider;
  }
}

export function extractFirebaseAuthCode(error: unknown): string {
  if (typeof error === 'object' && error !== null && 'code' in error) {
    return String((error as { code?: unknown }).code || '');
  }
  return '';
}

const pendingRegistrationByAuth = new WeakMap<Auth, Promise<void>>();

export async function waitForPendingRegistration(targetAuth: Auth = auth): Promise<void> {
  const pending = pendingRegistrationByAuth.get(targetAuth);
  if (pending) {
    try {
      await pending;
    } catch {
      // Registration failed and rolled back; caller will see user signed out or null
    }
  }
}

export function formatFirebaseAuthError(error: unknown, provider?: AuthProviderKind): string {
  const code = extractFirebaseAuthCode(error);
  const msg = error instanceof Error ? error.message : String(error || '');
  const resolvedProvider =
    provider ??
    (error instanceof AuthFlowError ? error.provider : undefined);

  switch (code) {
    case 'auth/account-exists-with-different-credential':
      return 'An account with this email already exists using another sign-in method (such as Google or Email/Password). Sign in with that method instead.';
    case 'auth/operation-not-allowed': {
      const providerLabel =
        resolvedProvider === 'facebook'
          ? 'Facebook'
          : resolvedProvider === 'email_password'
          ? 'Email/Password'
          : resolvedProvider === 'google'
          ? 'Google'
          : 'This sign-in provider';
      return `${providerLabel} sign-in is not enabled yet in Firebase Console (project ${firebaseConfig.projectId}) → Authentication → Sign-in method.`;
    }
    case 'auth/unauthorized-domain': {
      const host = typeof window !== 'undefined' ? window.location.hostname : 'this domain';
      return `Domain "${host}" is not authorized yet in Firebase Console → Authentication → Settings → Authorized domains.`;
    }
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return 'Sign-in window was closed before completing authentication.';
    case 'auth/popup-blocked':
      return 'Sign-in popup was blocked by your browser. Allow popups for this site and try again.';
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Invalid username/email or password. Check your credentials or use Reset Password.';
    case 'auth/email-already-in-use':
      return 'An account with that email address already exists. Try signing in instead.';
    case 'auth/invalid-email':
      return 'Please enter a valid email address.';
    case 'auth/weak-password':
      return 'Password must be at least 6 characters long.';
    case 'auth/too-many-requests':
      return 'Too many failed attempts. Please wait a moment before trying again.';
    case 'auth/network-request-failed':
      return 'Network error while contacting authentication servers. Check your connection.';
    default:
      return msg || 'Authentication failed. Please try again.';
  }
}

export async function resolveLoginIdentifierToEmail(
  identifierInput: string,
  targetDb: Firestore = db
): Promise<string> {
  const clean = identifierInput.trim();
  if (!clean) {
    throw new Error('Enter your username or email address.');
  }

  if (clean.includes('@')) {
    return clean.toLowerCase();
  }

  if (!isValidUsername(clean)) {
    throw new Error(
      'Username must be 3–32 characters using letters, numbers, underscores, hyphens, or dots.'
    );
  }

  const key = normalizeUsername(clean);
  const snap = await getDoc(doc(targetDb, 'usernames', key));
  if (!snap.exists()) {
    throw new Error(`No account found for username "@${clean}".`);
  }

  const data = snap.data() as { email?: string };
  if (!data.email) {
    throw new Error(`Username "@${clean}" is missing an associated email.`);
  }
  return data.email;
}

export async function registerManualAccount(params: {
  username: string;
  email: string;
  password: string;
  displayName?: string;
  targetAuth?: Auth;
  targetDb?: Firestore;
}): Promise<{ verificationEmailSent: boolean }> {
  const targetAuth = params.targetAuth ?? auth;
  const targetDb = params.targetDb ?? db;

  const cleanUsername = params.username.trim();
  if (!isValidUsername(cleanUsername)) {
    throw new Error(
      'Username must be 3–32 characters using only letters, numbers, underscores, hyphens, or dots.'
    );
  }
  const usernameLower = normalizeUsername(cleanUsername);

  const cleanEmail = sanitizeText(params.email, BLUEPRINT_LIMITS.EMAIL_MAX).toLowerCase();
  if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    throw new Error('Enter a valid email address.');
  }

  if (!params.password || params.password.length < 6) {
    throw new Error('Password must be at least 6 characters long.');
  }

  const displayName =
    sanitizeText(params.displayName || cleanUsername, BLUEPRINT_LIMITS.DISPLAY_NAME_MAX) ||
    cleanUsername;

  // Pre-check username availability before creating Firebase Auth credential
  const existingUsernameSnap = await getDoc(doc(targetDb, 'usernames', usernameLower));
  if (existingUsernameSnap.exists()) {
    throw new Error(`Username "@${cleanUsername}" is already taken.`);
  }

  let releaseRegistration!: () => void;
  const registrationBarrier = new Promise<void>((resolve) => {
    releaseRegistration = resolve;
  });
  pendingRegistrationByAuth.set(targetAuth, registrationBarrier);

  try {
    const cred = await createUserWithEmailAndPassword(targetAuth, cleanEmail, params.password);
    const uid = cred.user.uid;
    if (!isValidId(uid)) {
      throw new Error('Invalid user ID generated.');
    }

    try {
      await updateProfile(cred.user, { displayName });
    } catch {
      // non-fatal; Firestore profile holds canonical displayName
    }

    const initialRole: UserRole =
      cleanEmail === BOOTSTRAPPED_ADMIN_EMAIL && cred.user.emailVerified ? 'admin' : 'member';

    const batch = writeBatch(targetDb);
    batch.set(doc(targetDb, 'usernames', usernameLower), {
      username: cleanUsername,
      usernameLower,
      uid,
      email: cleanEmail,
      createdAt: serverTimestamp(),
    });
    batch.set(doc(targetDb, 'users', uid), {
      uid,
      email: cleanEmail,
      username: cleanUsername,
      displayName,
      role: initialRole,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(targetDb, 'directory', uid), {
      uid,
      username: cleanUsername,
      displayName,
      role: initialRole,
      updatedAt: serverTimestamp(),
    });

    try {
      await batch.commit();
    } catch {
      try {
        await deleteUser(cred.user);
      } catch {
        // ignore rollback cleanup failure
      }
      throw new Error(
        `Unable to reserve username "@${cleanUsername}". It may have just been claimed—try another username.`
      );
    }

    let verificationEmailSent = false;
    try {
      await sendEmailVerification(cred.user);
      verificationEmailSent = true;
    } catch {
      verificationEmailSent = false;
    }

    return { verificationEmailSent };
  } catch (err) {
    throw new AuthFlowError(
      formatFirebaseAuthError(err, 'email_password'),
      extractFirebaseAuthCode(err),
      'email_password'
    );
  } finally {
    if (pendingRegistrationByAuth.get(targetAuth) === registrationBarrier) {
      pendingRegistrationByAuth.delete(targetAuth);
    }
    releaseRegistration();
  }
}

export async function signInManualAccount(params: {
  identifier: string;
  password: string;
  targetAuth?: Auth;
  targetDb?: Firestore;
}): Promise<void> {
  const targetAuth = params.targetAuth ?? auth;
  const targetDb = params.targetDb ?? db;

  if (!params.password) {
    throw new Error('Enter your password.');
  }

  try {
    const email = await resolveLoginIdentifierToEmail(params.identifier, targetDb);
    await signInWithEmailAndPassword(targetAuth, email, params.password);
  } catch (err) {
    throw new AuthFlowError(
      formatFirebaseAuthError(err, 'email_password'),
      extractFirebaseAuthCode(err),
      'email_password'
    );
  }
}

export async function sendManualPasswordReset(params: {
  identifier: string;
  targetAuth?: Auth;
  targetDb?: Firestore;
}): Promise<string> {
  const targetAuth = params.targetAuth ?? auth;
  const targetDb = params.targetDb ?? db;

  try {
    const email = await resolveLoginIdentifierToEmail(params.identifier, targetDb);
    await sendPasswordResetEmail(targetAuth, email);
    return email;
  } catch (err) {
    throw new AuthFlowError(
      formatFirebaseAuthError(err, 'email_password'),
      extractFirebaseAuthCode(err),
      'email_password'
    );
  }
}
