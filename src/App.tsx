import { onAuthStateChanged, signInWithPopup, signOut, User as FirebaseUser } from 'firebase/auth';
import {
  LogOut,
  Menu,
  Moon,
  PanelBottom,
  PanelLeft,
  PanelRight,
  Plus,
  Sparkles,
  Sun,
} from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { AuthView } from './components/AuthView';
import { DemoTradingTerminal } from './components/DemoTradingTerminal';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ProjectModal } from './components/Modals';
import { MyTasksView } from './components/MyTasksView';
import { ProfileView } from './components/ProfileView';
import { ProjectsOverview } from './components/ProjectsOverview';
import { ProjectWatchSidebar } from './components/ProjectWatchSidebar';
import { ProjectWorkspace } from './components/ProjectWorkspace';
import { auth, facebookProvider, googleProvider } from './firebase';
import {
  AuthFlowError,
  AuthProviderKind,
  extractFirebaseAuthCode,
  formatFirebaseAuthError,
  registerManualAccount,
  sendManualPasswordReset,
  signInManualAccount,
} from './services/authService';
import {
  createProjectWithOwner,
  deleteProjectCascade,
  fetchUserProjects,
  seedSampleProject,
  syncUserProfile,
  updateProject,
} from './services/firestoreService';
import { Project, UserDirectory, UserPrivate } from './types';

type AppMode = 'demo' | 'terminal' | 'overview' | 'my-tasks' | 'profile';

function WorkspaceApp() {
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [disabledProvider, setDisabledProvider] = useState<AuthProviderKind | null>(null);

  const [privateUser, setPrivateUser] = useState<UserPrivate | null>(null);
  const [directoryUser, setDirectoryUser] = useState<UserDirectory | null>(null);
  const [projects, setProjects] = useState<Project[]>([]);
  const [loadingProjects, setLoadingProjects] = useState(false);
  const [seeding, setSeeding] = useState(false);

  const [mode, setMode] = useState<AppMode>('demo');
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null);
  const [mobileWatchOpen, setMobileWatchOpen] = useState(false);

  const [showWatchlist, setShowWatchlist] = useState(true);
  const [showInspector, setShowInspector] = useState(true);
  const [bottomDockCollapsed, setBottomDockCollapsed] = useState(false);

  const [projectModalOpen, setProjectModalOpen] = useState(false);
  const [editingProject, setEditingProject] = useState<Project | null>(null);
  const [externalTaskModalOpen, setExternalTaskModalOpen] = useState(false);

  const [darkMode, setDarkMode] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    return localStorage.getItem('fieldline_theme') !== 'light';
  });

  useEffect(() => {
    if (darkMode) {
      document.documentElement.classList.add('dark');
      localStorage.setItem('fieldline_theme', 'dark');
    } else {
      document.documentElement.classList.remove('dark');
      localStorage.setItem('fieldline_theme', 'light');
    }
  }, [darkMode]);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      if (!user) {
        setPrivateUser(null);
        setDirectoryUser(null);
        setProjects([]);
        setSelectedProjectId(null);
        setMode('demo');
        setAuthReady(true);
        return;
      }

      try {
        const synced = await syncUserProfile(user);
        setPrivateUser(synced.privateUser);
        setDirectoryUser(synced.directoryUser);
        setLoadingProjects(true);
        const list = await fetchUserProjects(user.uid);
        setProjects(list);
        if (list.length > 0) {
          setSelectedProjectId(list[0].id);
        }
      } catch (err) {
        setAuthError(formatFirebaseAuthError(err));
      } finally {
        setLoadingProjects(false);
        setAuthReady(true);
      }
    });
    return unsub;
  }, []);

  const refreshProjects = async (uid: string) => {
    setLoadingProjects(true);
    try {
      const list = await fetchUserProjects(uid);
      setProjects(list);
      setSelectedProjectId((prev) => {
        if (prev && list.some((p) => p.id === prev)) return prev;
        return list[0]?.id ?? null;
      });
    } finally {
      setLoadingProjects(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setSigningIn(true);
    setAuthError(null);
    setDisabledProvider(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      if (extractFirebaseAuthCode(err) === 'auth/operation-not-allowed') {
        setDisabledProvider('google');
      }
      setAuthError(formatFirebaseAuthError(err, 'google'));
    } finally {
      setSigningIn(false);
    }
  };

  const handleFacebookSignIn = async () => {
    setSigningIn(true);
    setAuthError(null);
    setDisabledProvider(null);
    try {
      await signInWithPopup(auth, facebookProvider);
    } catch (err) {
      if (extractFirebaseAuthCode(err) === 'auth/operation-not-allowed') {
        setDisabledProvider('facebook');
      }
      setAuthError(formatFirebaseAuthError(err, 'facebook'));
    } finally {
      setSigningIn(false);
    }
  };

  const handleManualSignIn = async (identifier: string, password: string) => {
    setSigningIn(true);
    setAuthError(null);
    setDisabledProvider(null);
    try {
      await signInManualAccount({ identifier, password });
    } catch (err) {
      const code = extractFirebaseAuthCode(err);
      if (code === 'auth/operation-not-allowed') {
        setDisabledProvider('email_password');
      }
      const msg = formatFirebaseAuthError(err, 'email_password');
      setAuthError(msg);
      throw new AuthFlowError(msg, code, 'email_password');
    } finally {
      setSigningIn(false);
    }
  };

  const handleManualSignUp = async (params: {
    username: string;
    email: string;
    password: string;
    displayName?: string;
  }) => {
    setSigningIn(true);
    setAuthError(null);
    setDisabledProvider(null);
    try {
      return await registerManualAccount(params);
    } catch (err) {
      const code = extractFirebaseAuthCode(err);
      if (code === 'auth/operation-not-allowed') {
        setDisabledProvider('email_password');
      }
      const msg = formatFirebaseAuthError(err, 'email_password');
      setAuthError(msg);
      throw new AuthFlowError(msg, code, 'email_password');
    } finally {
      setSigningIn(false);
    }
  };

  const handlePasswordReset = async (identifier: string) => {
    setSigningIn(true);
    setAuthError(null);
    setDisabledProvider(null);
    try {
      return await sendManualPasswordReset({ identifier });
    } catch (err) {
      const code = extractFirebaseAuthCode(err);
      if (code === 'auth/operation-not-allowed') {
        setDisabledProvider('email_password');
      }
      const msg = formatFirebaseAuthError(err, 'email_password');
      setAuthError(msg);
      throw new AuthFlowError(msg, code, 'email_password');
    } finally {
      setSigningIn(false);
    }
  };

  const handleSignOut = async () => {
    await signOut(auth);
  };

  const selectedProject = projects.find((p) => p.id === selectedProjectId) ?? null;
  const isSignedIn = Boolean(firebaseUser && directoryUser && privateUser);

  if (!authReady) {
    return (
      <div className="h-screen flex items-center justify-center bg-slate-50 dark:bg-[#0f1720] text-slate-500 dark:text-slate-400">
        <p className="text-sm font-mono">Initializing terminal...</p>
      </div>
    );
  }

  if (!isSignedIn || !directoryUser || !privateUser) {
    return (
      <AuthView
        onGoogleSignIn={handleGoogleSignIn}
        onFacebookSignIn={handleFacebookSignIn}
        onManualSignIn={handleManualSignIn}
        onManualSignUp={handleManualSignUp}
        onPasswordReset={handlePasswordReset}
        signingIn={signingIn}
        error={authError}
        disabledProvider={disabledProvider}
        onClearError={() => {
          setAuthError(null);
          setDisabledProvider(null);
        }}
        darkMode={darkMode}
        onToggleDarkMode={() => setDarkMode((prev) => !prev)}
      />
    );
  }

  return (
    <div className="h-screen flex flex-col overflow-hidden bg-slate-50 dark:bg-[#0f1720] text-slate-900 dark:text-slate-100">
      {/* Terminal Top Bar (3-zone contract + workspace mode tabs) */}
      <header className="h-12 px-3 sm:px-4 bg-white dark:bg-[#151e29] border-b border-slate-200 dark:border-[#2b3543] flex items-center justify-between gap-4 shrink-0 z-30">
        <div className="flex items-center gap-4 min-w-0">
          <div className="flex items-center gap-2 shrink-0">
            {mode !== 'demo' && (
              <button
                type="button"
                onClick={() => setMobileWatchOpen(true)}
                aria-label="Open Project Watch"
                className="lg:hidden p-1.5 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#262f3f] rounded"
              >
                <Menu className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={() => setMode('demo')}
              className="text-sm font-semibold tracking-tight text-slate-900 dark:text-slate-100 font-display whitespace-nowrap shrink-0"
            >
              Fieldline
            </button>
          </div>

          <nav aria-label="Workspace modes" className="hidden sm:flex items-center gap-1">
            {(
              [
                { id: 'demo', label: 'Boom 50 Terminal' },
                { id: 'terminal', label: 'Projects' },
                { id: 'overview', label: 'Directory' },
                { id: 'my-tasks', label: 'My Tasks' },
                { id: 'profile', label: 'Account' },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setMode(item.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                  mode === item.id
                    ? 'bg-slate-100 dark:bg-[#262f3f] text-slate-900 dark:text-slate-100'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {mode === 'terminal' && (
            <div className="hidden md:flex items-center gap-1 pr-2 border-r border-slate-200 dark:border-[#2b3543]">
              <button
                type="button"
                onClick={() => setShowWatchlist((p) => !p)}
                title="Toggle Project Watch"
                aria-label="Toggle Project Watch"
                className={`p-1.5 rounded transition-colors ${
                  showWatchlist
                    ? 'bg-slate-100 dark:bg-[#262f3f] text-blue-600 dark:text-blue-400'
                    : 'text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-[#262f3f]'
                }`}
              >
                <PanelLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setBottomDockCollapsed((p) => !p)}
                title="Toggle Task Watch Ledger"
                aria-label="Toggle Task Watch Ledger"
                className={`p-1.5 rounded transition-colors ${
                  !bottomDockCollapsed
                    ? 'bg-slate-100 dark:bg-[#262f3f] text-blue-600 dark:text-blue-400'
                    : 'text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-[#262f3f]'
                }`}
              >
                <PanelBottom className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setShowInspector((p) => !p)}
                title="Toggle Task Ticket Inspector"
                aria-label="Toggle Task Ticket Inspector"
                className={`p-1.5 rounded transition-colors ${
                  showInspector
                    ? 'bg-slate-100 dark:bg-[#262f3f] text-blue-600 dark:text-blue-400'
                    : 'text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-[#262f3f]'
                }`}
              >
                <PanelRight className="w-4 h-4" />
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={() => setMode('profile')}
            className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 text-xs text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#262f3f] rounded whitespace-nowrap"
          >
            <span className="font-medium truncate max-w-[120px]">
              {directoryUser.username ? `@${directoryUser.username}` : directoryUser.displayName}
            </span>
            <span aria-hidden="true" className="text-slate-400">
              ·
            </span>
            <span className="capitalize text-slate-500 dark:text-slate-400">
              {directoryUser.role}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setDarkMode((prev) => !prev)}
            aria-label={darkMode ? 'Switch to light theme' : 'Switch to dark theme'}
            className="p-1.5 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#262f3f] rounded transition-colors"
          >
            {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>

          <button
            type="button"
            onClick={handleSignOut}
            aria-label="Sign out"
            title="Sign out"
            className="p-1.5 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#262f3f] rounded transition-colors"
          >
            <LogOut className="w-4 h-4" />
          </button>

          {mode === 'terminal' && selectedProject ? (
            <button
              type="button"
              onClick={() => setExternalTaskModalOpen(true)}
              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium bg-blue-600 hover:bg-blue-700 text-white rounded transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>New Task</span>
            </button>
          ) : mode !== 'demo' ? (
            <button
              type="button"
              onClick={() => {
                setEditingProject(null);
                setProjectModalOpen(true);
              }}
              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium bg-blue-600 hover:bg-blue-700 text-white rounded transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>New Project</span>
            </button>
          ) : null}
        </div>
      </header>

      {/* Mobile mode switcher bar */}
      <div className="sm:hidden px-3 py-1.5 bg-white dark:bg-[#151e29] border-b border-slate-200 dark:border-[#2b3543] flex items-center gap-1 overflow-x-auto shrink-0">
        {(
          [
            { id: 'demo', label: 'Boom 50 Terminal' },
            { id: 'terminal', label: 'Projects' },
            { id: 'overview', label: 'Directory' },
            { id: 'my-tasks', label: 'My Tasks' },
            { id: 'profile', label: 'Account' },
          ] as const
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setMode(item.id)}
            className={`px-2.5 py-1 text-xs font-medium rounded whitespace-nowrap ${
              mode === item.id
                ? 'bg-slate-100 dark:bg-[#262f3f] text-slate-900 dark:text-slate-100'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {/* Main Terminal Body */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        {(mode === 'terminal' && showWatchlist) || mobileWatchOpen ? (
          <ProjectWatchSidebar
            projects={projects}
            currentUserId={directoryUser.uid}
            selectedProjectId={selectedProjectId}
            loading={loadingProjects}
            seeding={seeding}
            onSelectProject={(projectId) => {
              setSelectedProjectId(projectId);
              setMode('terminal');
            }}
            onOpenNewProject={() => {
              setEditingProject(null);
              setProjectModalOpen(true);
            }}
            onOpenEditProject={(proj) => {
              setEditingProject(proj);
              setProjectModalOpen(true);
            }}
            onDeleteProject={async (proj) => {
              await deleteProjectCascade(proj.id, proj.ownerId);
              await refreshProjects(directoryUser.uid);
            }}
            onSeedSampleProject={async () => {
              setSeeding(true);
              try {
                const newId = await seedSampleProject(directoryUser);
                await refreshProjects(directoryUser.uid);
                setSelectedProjectId(newId);
                setMode('terminal');
              } finally {
                setSeeding(false);
              }
            }}
            mobileOpen={mobileWatchOpen}
            onCloseMobile={() => setMobileWatchOpen(false)}
          />
        ) : null}

        {mode === 'demo' ? (
          <DemoTradingTerminal
            currentUserId={directoryUser.uid}
            currentUser={directoryUser}
            onRequestSignIn={handleGoogleSignIn}
          />
        ) : mode === 'terminal' ? (
          selectedProject ? (
            <ProjectWorkspace
              project={selectedProject}
              currentUser={directoryUser}
              isGlobalAdmin={privateUser.role === 'admin'}
              onEditProject={(proj) => {
                setEditingProject(proj);
                setProjectModalOpen(true);
              }}
              externalTaskModalOpen={externalTaskModalOpen}
              onCloseExternalTaskModal={() => setExternalTaskModalOpen(false)}
              showInspector={showInspector}
              onToggleInspector={setShowInspector}
              bottomDockCollapsed={bottomDockCollapsed}
              onToggleBottomDock={() => setBottomDockCollapsed((p) => !p)}
            />
          ) : (
            <div className="flex-1 flex items-center justify-center p-6">
              <div className="max-w-md w-full bg-white dark:bg-[#151e29] border border-slate-200 dark:border-[#2b3543] rounded-md p-8 text-center space-y-4">
                <h1 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
                  {loadingProjects ? 'Loading projects...' : 'No active project in terminal'}
                </h1>
                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  Create a new project or load a sample project to inspect workflow charts, task execution columns, tags, and discussion threads.
                </p>
                {!loadingProjects && (
                  <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                    <button
                      type="button"
                      onClick={async () => {
                        setSeeding(true);
                        try {
                          const newId = await seedSampleProject(directoryUser);
                          await refreshProjects(directoryUser.uid);
                          setSelectedProjectId(newId);
                        } finally {
                          setSeeding(false);
                        }
                      }}
                      disabled={seeding}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-slate-100 dark:bg-[#262f3f] border border-slate-300 dark:border-[#2E3849] text-slate-800 dark:text-slate-100 rounded hover:bg-slate-200 dark:hover:bg-[#263042] transition-colors"
                    >
                      <Sparkles className="w-3.5 h-3.5 text-blue-500" />
                      <span>{seeding ? 'Loading Sample...' : 'Load Sample Project'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingProject(null);
                        setProjectModalOpen(true);
                      }}
                      className="px-4 py-2 text-xs font-medium bg-blue-600 hover:bg-blue-700 text-white rounded transition-colors"
                    >
                      Create Project
                    </button>
                  </div>
                )}
              </div>
            </div>
          )
        ) : (
          <main className="flex-1 overflow-y-auto p-6">
            <div className="max-w-[1200px] mx-auto">
              {mode === 'overview' && (
                <ProjectsOverview
                  projects={projects}
                  currentUserId={directoryUser.uid}
                  loading={loadingProjects}
                  seeding={seeding}
                  onSelectProject={(projectId) => {
                    setSelectedProjectId(projectId);
                    setMode('terminal');
                  }}
                  onOpenNewProject={() => {
                    setEditingProject(null);
                    setProjectModalOpen(true);
                  }}
                  onOpenEditProject={(proj) => {
                    setEditingProject(proj);
                    setProjectModalOpen(true);
                  }}
                  onDeleteProject={async (proj) => {
                    await deleteProjectCascade(proj.id, proj.ownerId);
                    await refreshProjects(directoryUser.uid);
                  }}
                  onSeedSampleProject={async () => {
                    setSeeding(true);
                    try {
                      const newId = await seedSampleProject(directoryUser);
                      await refreshProjects(directoryUser.uid);
                      setSelectedProjectId(newId);
                      setMode('terminal');
                    } finally {
                      setSeeding(false);
                    }
                  }}
                />
              )}

              {mode === 'my-tasks' && (
                <MyTasksView
                  currentUserId={directoryUser.uid}
                  projects={projects}
                  onOpenProject={(projectId) => {
                    setSelectedProjectId(projectId);
                    setMode('terminal');
                  }}
                />
              )}

              {mode === 'profile' && (
                <ProfileView
                  privateUser={privateUser}
                  onProfileUpdated={(displayName, avatarUrl) => {
                    setPrivateUser((prev) =>
                      prev ? { ...prev, displayName, avatarUrl: avatarUrl || undefined } : prev
                    );
                    setDirectoryUser((prev) =>
                      prev ? { ...prev, displayName, avatarUrl: avatarUrl || undefined } : prev
                    );
                  }}
                />
              )}
            </div>
          </main>
        )}
      </div>

      <ProjectModal
        open={projectModalOpen}
        editingProject={editingProject}
        onClose={() => {
          setProjectModalOpen(false);
          setEditingProject(null);
        }}
        onSubmit={async (data) => {
          if (editingProject) {
            await updateProject(editingProject.id, data);
            await refreshProjects(directoryUser.uid);
          } else {
            const newId = await createProjectWithOwner({
              ownerId: directoryUser.uid,
              ownerName: directoryUser.displayName,
              ownerAvatar: directoryUser.avatarUrl,
              name: data.name,
              description: data.description,
              deadline: data.deadline,
            });
            await refreshProjects(directoryUser.uid);
            setSelectedProjectId(newId);
            setMode('terminal');
          }
        }}
      />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <WorkspaceApp />
    </ErrorBoundary>
  );
}
