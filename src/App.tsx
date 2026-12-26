import React, { useEffect, useState } from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  User,
} from 'firebase/auth';
import {
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import {
  CalendarRange,
  Code2,
  Cpu,
  GraduationCap,
  Layers,
  LayoutDashboard,
  LogIn,
  LogOut,
  Menu,
  MessageSquare,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
  Shield,
  Sparkles,
  Sun,
  WifiOff,
  X,
} from 'lucide-react';
import {
  auth,
  commitFirestoreWrite,
  db,
  formatFirestoreFailure,
  googleProvider,
  OperationType,
} from './firebase';
import {
  getHybridRuntimeStatus,
  normalizeInferenceMode,
  subscribeHybridRuntimeStatus,
} from './services/hybridAi';
import {
  getGatewaySnapshot,
  refreshServerSecrets,
  resolveActiveProvider,
  subscribeGateway,
  type GatewayStateSnapshot,
} from './services/providerGateway';
import {
  HybridRuntimeStatus,
  InferenceModePreference,
  SessionTab,
} from './types';
import { AccountPrivacyModal } from './components/AccountPrivacyModal';
import { ChatSession } from './components/ChatSession';
import { CodeModule } from './components/CodeModule';
import { CreateSession } from './components/CreateSession';
import { DashboardView } from './components/DashboardView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { HybridSettingsModal } from './components/HybridSettingsModal';
import { LearnSession } from './components/LearnSession';
import { PlanModule } from './components/PlanModule';
import { StudioModule } from './components/StudioModule';
import { SettingsScreen, type SettingsSectionId } from './components/SettingsScreen';
import { logAppCheckDebugReport } from './utils/appCheckDebug';
import {
  DRAFT_STORAGE_KEYS,
  readDraft,
  useAutoSaveDraft,
} from './utils/draftStorage';

const NAV_ITEMS: Array<{
  id: SessionTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'chat', label: 'Chat', icon: MessageSquare },
  { id: 'learn', label: 'Learn', icon: GraduationCap },
  { id: 'code', label: 'Code', icon: Code2 },
  { id: 'plan', label: 'Plan', icon: CalendarRange },
  { id: 'create', label: 'Create', icon: Sparkles },
  { id: 'studio', label: 'AI Tools', icon: Layers },
  { id: 'settings', label: 'Settings', icon: Settings },
];

function isValidSessionTab(value: unknown): value is SessionTab {
  return (
    value === 'dashboard' ||
    value === 'chat' ||
    value === 'learn' ||
    value === 'code' ||
    value === 'plan' ||
    value === 'create' ||
    value === 'studio' ||
    value === 'settings'
  );
}

export default function App() {
  const [initialAppDraft] = useState(() =>
    readDraft(DRAFT_STORAGE_KEYS.app, {
      activeSession: 'dashboard' as SessionTab,
      inferenceMode: 'prefer_on_device' as InferenceModePreference,
      sidebarCollapsed: false,
    })
  );

  const [activeSession, setActiveSession] = useState<SessionTab>(() =>
    isValidSessionTab(initialAppDraft.activeSession)
      ? initialAppDraft.activeSession
      : 'dashboard'
  );
  const [settingsSection, setSettingsSection] = useState<SettingsSectionId>('general');
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(
    () => Boolean(initialAppDraft.sidebarCollapsed)
  );
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [darkMode, setDarkMode] = useState(true);

  const [inferenceMode, setInferenceMode] = useState<InferenceModePreference>(() =>
    normalizeInferenceMode(initialAppDraft.inferenceMode)
  );
  const [hybridStatus, setHybridStatus] = useState<HybridRuntimeStatus>(() =>
    getHybridRuntimeStatus()
  );
  const [gateway, setGateway] = useState<GatewayStateSnapshot>(() =>
    getGatewaySnapshot()
  );
  const [hybridSettingsOpen, setHybridSettingsOpen] = useState(false);
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const [appCheckErrorDismissed, setAppCheckErrorDismissed] = useState(false);

  useAutoSaveDraft(
    DRAFT_STORAGE_KEYS.app,
    { activeSession, inferenceMode, sidebarCollapsed },
    150
  );

  useEffect(() => {
    const unsubHybrid = subscribeHybridRuntimeStatus(setHybridStatus);
    const unsubGateway = subscribeGateway(setGateway);
    void refreshServerSecrets();
    return () => {
      unsubHybrid();
      unsubGateway();
    };
  }, []);

  useEffect(() => {
    if (import.meta.env.DEV || hybridStatus.appCheckError) {
      void logAppCheckDebugReport();
    }
  }, [hybridStatus.appCheckError]);

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) root.classList.add('dark');
    else root.classList.remove('dark');
  }, [darkMode]);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (firebaseUser) => {
      setUser(firebaseUser);
      setAuthReady(true);

      if (firebaseUser && firebaseUser.emailVerified) {
        const userRef = doc(db, 'users', firebaseUser.uid);
        const privateRef = doc(db, 'users', firebaseUser.uid, 'private', 'info');
        try {
          const snap = await getDoc(userRef);
          const safeName = (firebaseUser.displayName || 'Learner').slice(0, 100);
          const safePhoto = (firebaseUser.photoURL || '').slice(0, 500);
          if (!snap.exists()) {
            await commitFirestoreWrite(
              setDoc(userRef, {
                uid: firebaseUser.uid,
                displayName: safeName,
                ...(safePhoto ? { photoURL: safePhoto } : {}),
                preferredTheme: darkMode ? 'dark' : 'light',
                targetLanguage: 'Spanish',
                proficiencyLevel: 'Beginner',
                updatedAt: serverTimestamp(),
              }),
              OperationType.CREATE,
              `users/${firebaseUser.uid}`,
              (msg) => setAuthError(msg)
            );
          } else {
            const existingData = snap.data();
            if (existingData?.preferredTheme === 'light') {
              setDarkMode(false);
            } else if (existingData?.preferredTheme === 'dark') {
              setDarkMode(true);
            }
            await commitFirestoreWrite(
              updateDoc(userRef, {
                displayName: safeName,
                ...(safePhoto ? { photoURL: safePhoto } : {}),
                updatedAt: serverTimestamp(),
              }),
              OperationType.UPDATE,
              `users/${firebaseUser.uid}`,
              (msg) => setAuthError(msg)
            );
          }

          const privSnap = await getDoc(privateRef);
          const safeEmail = (firebaseUser.email || 'user@example.com').slice(0, 320);
          if (!privSnap.exists()) {
            await commitFirestoreWrite(
              setDoc(privateRef, {
                uid: firebaseUser.uid,
                email: safeEmail,
                updatedAt: serverTimestamp(),
              }),
              OperationType.CREATE,
              `users/${firebaseUser.uid}/private/info`,
              (msg) => setAuthError(msg)
            );
          } else {
            await commitFirestoreWrite(
              updateDoc(privateRef, {
                email: safeEmail,
                updatedAt: serverTimestamp(),
              }),
              OperationType.UPDATE,
              `users/${firebaseUser.uid}/private/info`,
              (msg) => setAuthError(msg)
            );
          }
        } catch (err) {
          const msg = formatFirestoreFailure(err, OperationType.WRITE, `users/${firebaseUser.uid}`);
          if (typeof navigator === 'undefined' || navigator.onLine) {
            setAuthError(msg);
          }
        }
      }
    });

    return () => unsub();
  }, []);

  const handleSignIn = async () => {
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const code =
        err && typeof err === 'object' && 'code' in err
          ? String((err as { code?: unknown }).code || '')
          : '';
      if (code === 'auth/unauthorized-domain') {
        const host =
          typeof window !== 'undefined' ? window.location.hostname : 'this domain';
        setAuthError(
          `Domain not authorized for Firebase sign-in: "${host}". Add the exact hostname (ending in .run.app) in Firebase Console → nimo-2 → Authentication → Settings → Authorized domains.`
        );
      } else if (code === 'auth/popup-blocked') {
        setAuthError(
          'Google Sign-In popup was blocked by the browser. Allow popups for this site and try again.'
        );
      } else if (code === 'auth/popup-closed-by-user') {
        setAuthError(null);
      } else {
        setAuthError(
          err instanceof Error ? err.message : 'Google Sign-In was cancelled or blocked.'
        );
      }
    }
  };

  const handleSignOut = async () => {
    try {
      await signOut(auth);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Unable to sign out.');
    }
  };

  const toggleTheme = async () => {
    const next = !darkMode;
    setDarkMode(next);
    if (user && user.emailVerified) {
      try {
        await updateDoc(doc(db, 'users', user.uid), {
          preferredTheme: next ? 'dark' : 'light',
          updatedAt: serverTimestamp(),
        });
      } catch {
        // Non-blocking theme preference sync
      }
    }
  };

  const openSettingsAt = (section: SettingsSectionId) => {
    setSettingsSection(section);
    setActiveSession('settings');
    setMobileNavOpen(false);
  };

  const navigateTo = (tab: SessionTab) => {
    if (tab === 'settings') {
      setSettingsSection('general');
    }
    setActiveSession(tab);
    setMobileNavOpen(false);
  };

  const activeNavMeta = NAV_ITEMS.find((item) => item.id === activeSession) ?? NAV_ITEMS[0];
  const currentModule =
    activeSession === 'chat' ||
    activeSession === 'learn' ||
    activeSession === 'code' ||
    activeSession === 'plan' ||
    activeSession === 'create'
      ? activeSession
      : 'chat';
  const activeProvider = resolveActiveProvider(currentModule);

  const isLocalNanoReady =
    hybridStatus.deviceModelReady &&
    (inferenceMode === 'prefer_on_device' || inferenceMode === 'only_on_device');

  const providerStatusSummary = gateway.preferences.offlineMode
    ? activeProvider.kind === 'ollama' || isLocalNanoReady
      ? `Offline · ${activeProvider.name}`
      : 'Offline Mode'
    : `${activeProvider.name} · ${activeProvider.model || 'Default'}`;

  const renderSidebarNav = (isMobile = false) => (
    <div className="flex flex-col h-full bg-white dark:bg-[#15181F] border-r border-slate-200 dark:border-[#242934]">
      <div
        className={`h-14 shrink-0 px-3.5 border-b border-slate-200 dark:border-[#242934] flex items-center ${
          !isMobile && sidebarCollapsed ? 'justify-center' : 'justify-between'
        }`}
      >
        <button
          type="button"
          onClick={() => navigateTo('dashboard')}
          className="inline-flex items-center gap-2.5 text-base font-bold font-display tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap"
          title="NIMO 2.0 Dashboard"
        >
          <span
            aria-hidden="true"
            className="w-6 h-6 rounded-md bg-gradient-to-br from-slate-200 via-slate-400 to-slate-600 dark:from-slate-100 dark:via-slate-300 dark:to-slate-500 text-[#111317] font-bold text-xs inline-flex items-center justify-center shrink-0"
          >
            N
          </span>
          {(isMobile || !sidebarCollapsed) && (
            <span className="flex items-baseline gap-1.5">
              <span>NIMO</span>
              <span className="text-[11px] font-mono font-medium text-slate-500 dark:text-slate-400">
                2.0
              </span>
            </span>
          )}
        </button>

        {isMobile ? (
          <button
            type="button"
            onClick={() => setMobileNavOpen(false)}
            aria-label="Close navigation menu"
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
          >
            <X className="w-4 h-4" />
          </button>
        ) : (
          !sidebarCollapsed && (
            <button
              type="button"
              onClick={() => setSidebarCollapsed(true)}
              aria-label="Collapse sidebar"
              title="Collapse sidebar"
              className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-[#1E232D] transition-colors"
            >
              <PanelLeftClose className="w-4 h-4" />
            </button>
          )
        )}
      </div>

      <nav aria-label="Primary modules" className="flex-1 overflow-y-auto px-2.5 py-3 space-y-1">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeSession === item.id;
          return (
            <button
              key={item.id}
              type="button"
              aria-current={active ? 'page' : undefined}
              onClick={() => navigateTo(item.id)}
              title={!isMobile && sidebarCollapsed ? item.label : undefined}
              className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
                !isMobile && sidebarCollapsed ? 'justify-center px-2' : ''
              } ${
                active
                  ? 'bg-slate-900 dark:bg-[#242934] text-white dark:text-slate-100'
                  : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-[#1B1F28] hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              {(isMobile || !sidebarCollapsed) && <span>{item.label}</span>}
            </button>
          );
        })}
      </nav>

      <div className="shrink-0 p-2.5 border-t border-slate-200 dark:border-[#242934] space-y-1.5">
        {!isMobile && sidebarCollapsed && (
          <button
            type="button"
            onClick={() => setSidebarCollapsed(false)}
            aria-label="Expand sidebar"
            title="Expand sidebar"
            className="w-full flex items-center justify-center p-2 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-[#1E232D] transition-colors"
          >
            <PanelLeftOpen className="w-4 h-4" />
          </button>
        )}

        {(isMobile || !sidebarCollapsed) && (
          <button
            type="button"
            onClick={() => openSettingsAt('api')}
            className="w-full text-left px-3 py-2 rounded-lg bg-slate-50 dark:bg-[#1A1E26] border border-slate-200 dark:border-[#2A303D] hover:border-slate-300 dark:hover:border-slate-600 transition-colors"
          >
            <p className="text-[11px] text-slate-500 dark:text-slate-400">Active AI Provider</p>
            <p className="text-xs font-medium text-slate-800 dark:text-slate-100 truncate mt-0.5">
              {activeProvider.name}
            </p>
            <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
              {activeProvider.model || 'Default'} ·{' '}
              {activeProvider.connectionStatus === 'connected'
                ? 'Connected'
                : activeProvider.connectionStatus === 'error'
                  ? 'Check config'
                  : 'Untested'}
            </p>
          </button>
        )}
      </div>
    </div>
  );

  return (
    <ErrorBoundary>
      <div className="h-[100dvh] flex overflow-hidden bg-[#F6F7F9] dark:bg-[#111317] text-slate-900 dark:text-slate-100">
        {/* Desktop Collapsible Left Sidebar */}
        <aside
          className={`hidden md:flex shrink-0 flex-col transition-[width] duration-200 ${
            sidebarCollapsed ? 'w-[68px]' : 'w-60'
          }`}
        >
          {renderSidebarNav(false)}
        </aside>

        {/* Mobile Slide-Over Navigation Drawer */}
        {mobileNavOpen && (
          <div className="fixed inset-0 z-50 md:hidden flex">
            <div
              className="fixed inset-0 bg-black/60"
              onClick={() => setMobileNavOpen(false)}
            />
            <aside className="relative z-10 w-64 max-w-[82vw] h-full">
              {renderSidebarNav(true)}
            </aside>
          </div>
        )}

        {/* Right Main Content Column */}
        <div className="flex-1 min-w-0 flex flex-col overflow-hidden">
          <header className="h-14 shrink-0 px-3 sm:px-6 bg-white/95 dark:bg-[#15181F]/95 border-b border-slate-200 dark:border-[#242934] flex items-center justify-between gap-3 z-30">
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                onClick={() => setMobileNavOpen(true)}
                aria-label="Open navigation menu"
                className="md:hidden p-2 rounded-lg border border-slate-200 dark:border-[#2C323F] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#1E232D]"
              >
                <Menu className="w-4 h-4" />
              </button>
              <h1 className="text-sm sm:text-base font-semibold font-display text-slate-900 dark:text-slate-100 truncate">
                {activeNavMeta.label}
              </h1>
            </div>

            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              <button
                type="button"
                onClick={() => openSettingsAt('api')}
                title="Manage AI Providers & API Connections"
                className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-[#2C323F] bg-slate-50 dark:bg-[#1A1E26] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#232833] transition-colors whitespace-nowrap shrink-0"
              >
                {gateway.preferences.offlineMode || !hybridStatus.online ? (
                  <WifiOff className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                ) : (
                  <Cpu className="w-3.5 h-3.5 text-slate-500 dark:text-slate-300 shrink-0" />
                )}
                <span className="max-w-[200px] truncate">{providerStatusSummary}</span>
              </button>

              <button
                type="button"
                onClick={() => setHybridSettingsOpen(true)}
                aria-label="Local Gemini Nano and Hybrid Mode Setup"
                title="On-Device Gemini Nano Setup"
                className="p-2 rounded-lg border border-slate-200 dark:border-[#2C323F] text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#1E232D] transition-colors"
              >
                <Cpu className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={() => setPrivacyOpen(true)}
                aria-label="Account, privacy, and data controls"
                title="Account & Privacy Controls"
                className="p-2 rounded-lg border border-slate-200 dark:border-[#2C323F] text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#1E232D] transition-colors"
              >
                <Shield className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={toggleTheme}
                aria-label={darkMode ? 'Switch to light theme' : 'Switch to dark theme'}
                className="p-2 rounded-lg border border-slate-200 dark:border-[#2C323F] text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#1E232D] transition-colors"
              >
                {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
              </button>

              {!authReady ? (
                <span className="text-xs text-slate-400 whitespace-nowrap">Loading...</span>
              ) : user ? (
                <div className="flex items-center gap-1.5 sm:gap-2">
                  {user.photoURL && (
                    <img
                      src={user.photoURL}
                      alt={user.displayName || 'User avatar'}
                      referrerPolicy="no-referrer"
                      className="w-7 h-7 rounded-full object-cover border border-slate-200 dark:border-[#2C323F]"
                    />
                  )}
                  <span className="hidden xl:inline text-xs font-medium text-slate-700 dark:text-slate-200 max-w-[110px] truncate">
                    {user.displayName || 'User'}
                  </span>
                  <button
                    type="button"
                    onClick={handleSignOut}
                    className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-[#2C323F] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#1E232D] transition-colors whitespace-nowrap shrink-0"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Sign out</span>
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={handleSignIn}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-slate-900 dark:bg-slate-200 text-white dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-white transition-colors whitespace-nowrap shrink-0"
                >
                  <LogIn className="w-3.5 h-3.5" />
                  <span>Sign in</span>
                </button>
              )}
            </div>
          </header>

          {authError && (
            <div className="px-6 py-2.5 bg-red-50 dark:bg-red-950/40 border-b border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300 flex items-center justify-between">
              <span>{authError}</span>
              <button
                type="button"
                onClick={() => setAuthError(null)}
                className="underline ml-4"
              >
                Dismiss
              </button>
            </div>
          )}

          {hybridStatus.appCheckError && !appCheckErrorDismissed && (
            <div className="px-6 py-2.5 bg-amber-50 dark:bg-amber-950/40 border-b border-amber-200 dark:border-amber-900 text-xs text-amber-800 dark:text-amber-200 flex items-center justify-between gap-4">
              <span>{hybridStatus.appCheckError}</span>
              <button
                type="button"
                onClick={() => setAppCheckErrorDismissed(true)}
                className="underline shrink-0"
              >
                Dismiss
              </button>
            </div>
          )}

          <main className="flex-1 min-h-0 flex flex-col overflow-hidden">
            {activeSession === 'dashboard' && (
              <DashboardView
                user={user}
                providers={gateway.providers}
                preferences={gateway.preferences}
                recentActivity={gateway.recentActivity}
                hybridStatus={hybridStatus}
                onNavigate={navigateTo}
                onOpenSettingsTab={openSettingsAt}
              />
            )}

            {activeSession === 'chat' && (
              <ChatSession
                user={user}
                onRequireSignIn={handleSignIn}
                inferenceMode={inferenceMode}
                onOpenHybridSettings={() => setHybridSettingsOpen(true)}
                providers={gateway.providers}
                preferences={gateway.preferences}
                onOpenApiSettings={() => openSettingsAt('api')}
              />
            )}

            {activeSession === 'learn' && (
              <LearnSession
                user={user}
                onRequireSignIn={handleSignIn}
                inferenceMode={inferenceMode}
                providers={gateway.providers}
                preferences={gateway.preferences}
                onOpenApiSettings={() => openSettingsAt('api')}
              />
            )}

            {activeSession === 'code' && (
              <CodeModule
                user={user}
                onRequireSignIn={handleSignIn}
                inferenceMode={inferenceMode}
                providers={gateway.providers}
                preferences={gateway.preferences}
                onOpenApiSettings={() => openSettingsAt('api')}
              />
            )}

            {activeSession === 'plan' && (
              <PlanModule
                user={user}
                inferenceMode={inferenceMode}
                providers={gateway.providers}
                preferences={gateway.preferences}
                onOpenApiSettings={() => openSettingsAt('api')}
              />
            )}

            {activeSession === 'create' && (
              <CreateSession
                user={user}
                onRequireSignIn={handleSignIn}
                inferenceMode={inferenceMode}
                providers={gateway.providers}
                preferences={gateway.preferences}
                onOpenApiSettings={() => openSettingsAt('api')}
              />
            )}

            {activeSession === 'studio' && <StudioModule />}

            {activeSession === 'settings' && (
              <SettingsScreen
                open={true}
                initialSection={settingsSection}
                onClose={() => navigateTo('dashboard')}
                darkMode={darkMode}
                onToggleTheme={toggleTheme}
                providers={gateway.providers}
                preferences={gateway.preferences}
                secrets={gateway.secrets}
                hybridStatus={hybridStatus}
                onOpenHybridSettings={() => setHybridSettingsOpen(true)}
                onOpenPrivacy={() => setPrivacyOpen(true)}
                user={user}
              />
            )}
          </main>
        </div>

        <HybridSettingsModal
          open={hybridSettingsOpen}
          onClose={() => setHybridSettingsOpen(false)}
          status={hybridStatus}
          mode={inferenceMode}
          onModeChange={setInferenceMode}
        />

        <AccountPrivacyModal
          open={privacyOpen}
          onClose={() => setPrivacyOpen(false)}
          user={user}
          onRequireReauth={handleSignIn}
        />
      </div>
    </ErrorBoundary>
  );
}
