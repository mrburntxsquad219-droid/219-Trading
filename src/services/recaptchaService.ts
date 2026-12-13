import firebaseConfig from '../../firebase-applet-config.json';

declare global {
  interface Window {
    grecaptcha?: {
      enterprise?: {
        ready: (cb: () => void) => void;
        execute: (siteKey: string, options: { action: string }) => Promise<string>;
      };
    };
  }
}

export const RECAPTCHA_ENTERPRISE_SITE_KEY =
  (
    (import.meta.env.VITE_RECAPTCHA_SITE_KEY as string | undefined) ||
    firebaseConfig.recaptchaSiteKey ||
    '6LcqOkYuAAAAADKAmOx3Y6Qf1EEA-XiDGhRrx0Wq'
  ).trim();

/**
 * Executes a reCAPTCHA Enterprise action token request without blocking auth UX
 * if the script is still loading or blocked by an extension.
 */
export async function executeRecaptchaAction(action: string): Promise<string | null> {
  if (typeof window === 'undefined' || !RECAPTCHA_ENTERPRISE_SITE_KEY) {
    return null;
  }

  const enterprise = window.grecaptcha?.enterprise;
  if (!enterprise || typeof enterprise.ready !== 'function' || typeof enterprise.execute !== 'function') {
    return null;
  }

  return new Promise<string | null>((resolve) => {
    let settled = false;
    const finish = (token: string | null) => {
      if (!settled) {
        settled = true;
        window.clearTimeout(timeout);
        resolve(token);
      }
    };

    const timeout = window.setTimeout(() => {
      finish(null);
    }, 1500);

    try {
      enterprise.ready(() => {
        try {
          Promise.resolve(enterprise.execute(RECAPTCHA_ENTERPRISE_SITE_KEY, { action }))
            .then((token) => {
              finish(token || null);
            })
            .catch(() => {
              finish(null);
            });
        } catch {
          finish(null);
        }
      });
    } catch {
      finish(null);
    }
  });
}

/**
 * Runs client-side reCAPTCHA Enterprise execution and verifies the token on /api/recaptcha/verify
 * whenever RECAPTCHA_ENTERPRISE_API_KEY is configured on the server.
 */
export async function verifyRecaptchaAction(action: string): Promise<void> {
  const token = await executeRecaptchaAction(action);
  if (!token) return;

  const res = await fetch('/api/recaptcha/verify', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token, expectedAction: action }),
  });

  if (res.status === 403) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(data.error || 'reCAPTCHA verification failed. Please try again.');
  }
}
