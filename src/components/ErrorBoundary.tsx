import React from 'react';
import firebaseConfig from '../../firebase-applet-config.json';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
  isQuotaError: boolean;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = {
      hasError: false,
      message: '',
      isQuotaError: false,
    };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    const raw = error.message || 'An unexpected error occurred.';
    let parsedMessage = raw;
    let isQuotaError = raw.toLowerCase().includes('quota exceeded');

    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed.error === 'string') {
        parsedMessage = `${parsed.error}${parsed.path ? ` (${parsed.operationType} on ${parsed.path})` : ''}`;
        if (parsed.error.toLowerCase().includes('quota exceeded')) {
          isQuotaError = true;
        }
      }
    } catch {
      // Not JSON, keep raw message
    }

    return {
      hasError: true,
      message: parsedMessage,
      isQuotaError,
    };
  }

  render() {
    if (this.state.hasError) {
      const upgradeUrl = `https://console.firebase.google.com/project/${firebaseConfig.projectId}/firestore/databases/${firebaseConfig.firestoreDatabaseId}/data?openUpgradeDialog=true`;

      return (
        <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center p-6">
          <div className="max-w-lg w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-8">
            <h1 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
              {this.state.isQuotaError ? 'Firestore Daily Quota Reached' : 'Workspace Error'}
            </h1>
            <p className="mt-3 text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              {this.state.isQuotaError
                ? 'Your Firestore free-tier daily quota has been exceeded. Quota resets daily at midnight Pacific time.'
                : this.state.message}
            </p>
            {this.state.isQuotaError && (
              <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
                Manage billing or upgrade your database at{' '}
                <a
                  href={upgradeUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="text-blue-600 dark:text-blue-400 underline"
                >
                  Firebase Console
                </a>
                .
              </p>
            )}
            <div className="mt-6 flex items-center gap-3">
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="px-4 py-2 text-sm font-medium bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 rounded-md hover:bg-slate-800 dark:hover:bg-slate-200 transition-colors"
              >
                Reload Workspace
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
