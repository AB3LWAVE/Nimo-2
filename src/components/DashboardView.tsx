import React, { useEffect, useState } from 'react';
import { User } from 'firebase/auth';
import {
  collection,
  limit,
  onSnapshot,
  query,
  where,
} from 'firebase/firestore';
import {
  ArrowRight,
  CalendarRange,
  CheckCircle2,
  Code2,
  Cpu,
  GraduationCap,
  Layers,
  Loader2,
  MessageSquare,
  RefreshCw,
  Settings,
  Sparkles,
  WifiOff,
  XCircle,
} from 'lucide-react';
import { db } from '../firebase';
import {
  resolveActiveProvider,
  testProviderConnection,
} from '../services/providerGateway';
import type {
  AiModuleId,
  AiPreferences,
  ChatThread,
  HybridRuntimeStatus,
  ProviderConfig,
  RecentActivityItem,
  SessionTab,
} from '../types';
import { getTimestampMillis, sortByMostRecentTimestamp } from '../utils/historyUtils';

interface DashboardViewProps {
  user: User | null;
  providers: ProviderConfig[];
  preferences: AiPreferences;
  recentActivity: RecentActivityItem[];
  hybridStatus: HybridRuntimeStatus;
  onNavigate: (tab: SessionTab) => void;
  onOpenSettingsTab: (section: 'general' | 'api' | 'local' | 'preferences' | 'privacy') => void;
}

const MODULE_CARDS: Array<{
  id: AiModuleId;
  title: string;
  description: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  {
    id: 'chat',
    title: 'Chat',
    description: 'Multi-turn conversations with session history, Markdown, voice, and live provider switching.',
    icon: MessageSquare,
  },
  {
    id: 'learn',
    title: 'Learn',
    description: 'Subject tutoring, study notes, step-by-step explanations, language drills, and adaptive quizzes.',
    icon: GraduationCap,
  },
  {
    id: 'code',
    title: 'Code',
    description: 'Generate, debug, refactor, and test code across languages with algorithm walkthroughs.',
    icon: Code2,
  },
  {
    id: 'plan',
    title: 'Plan',
    description: 'Build editable study schedules, project roadmaps, task breakdowns, and skill learning paths.',
    icon: CalendarRange,
  },
  {
    id: 'create',
    title: 'Create',
    description: 'Draft documentation, reports, presentation outlines, and structured content workflows.',
    icon: Sparkles,
  },
];

function formatRelativeTime(ts: unknown): string {
  const ms = getTimestampMillis(ts);
  if (!ms) return 'Recently';
  const diffMin = Math.max(0, Math.round((Date.now() - ms) / 60000));
  if (diffMin < 1) return 'Just now';
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.round(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return new Date(ms).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export function DashboardView({
  user,
  providers,
  preferences,
  recentActivity,
  hybridStatus,
  onNavigate,
  onOpenSettingsTab,
}: DashboardViewProps) {
  const [recentThreads, setRecentThreads] = useState<ChatThread[]>([]);
  const [threadsLoading, setThreadsLoading] = useState(Boolean(user));
  const [testingDefault, setTestingDefault] = useState(false);

  const activeProvider = resolveActiveProvider('chat');
  const testedCount = providers.filter((p) => p.connectionStatus === 'connected').length;

  useEffect(() => {
    if (!user) {
      setRecentThreads([]);
      setThreadsLoading(false);
      return;
    }
    setThreadsLoading(true);
    const q = query(
      collection(db, 'chatThreads'),
      where('ownerId', '==', user.uid),
      limit(10)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<ChatThread, 'id'>),
        }));
        setRecentThreads(sortByMostRecentTimestamp(list).slice(0, 5));
        setThreadsLoading(false);
      },
      () => {
        setThreadsLoading(false);
      }
    );
    return () => unsub();
  }, [user]);

  const handleTestDefault = async () => {
    setTestingDefault(true);
    try {
      await testProviderConnection(activeProvider);
    } finally {
      setTestingDefault(false);
    }
  };

  const firstName = user?.displayName ? user.displayName.split(' ')[0] : null;

  return (
    <div className="flex-1 min-h-0 overflow-y-auto bg-[#F6F7F9] dark:bg-[#111317]">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-8">
        {/* Welcome & Active Provider Overview */}
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-5 pb-6 border-b border-slate-200 dark:border-[#262B35]">
          <div className="space-y-1.5 max-w-2xl">
            <h1 className="text-2xl sm:text-3xl font-bold font-display tracking-tight text-slate-900 dark:text-slate-100">
              {firstName ? `Welcome back, ${firstName}` : 'Welcome to NIMO 2.0'}
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              Modular AI workspace for chat, structured learning, programming, planning, and creation across cloud and local providers.
            </p>
          </div>

          {/* Current AI Provider & Tested Status */}
          <div className="p-4 rounded-xl bg-white dark:bg-[#181B22] border border-slate-200 dark:border-[#2A303B] min-w-[290px] sm:min-w-[340px] space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Active Default Provider
                </p>
                <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                  {activeProvider.name} · <span className="font-mono font-normal text-xs">{activeProvider.model || 'No model'}</span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => onOpenSettingsTab('api')}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-[#303744] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#222731] transition-colors whitespace-nowrap shrink-0"
              >
                <Settings className="w-3.5 h-3.5" />
                <span>Configure</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200/80 dark:border-[#262B35] text-xs">
              <div className="flex items-center gap-2">
                {preferences.offlineMode || !hybridStatus.online ? (
                  <>
                    <WifiOff className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                    <span className="text-amber-700 dark:text-amber-400 font-medium">
                      {preferences.offlineMode ? 'Offline Mode Active' : 'Network Offline'}
                    </span>
                  </>
                ) : activeProvider.connectionStatus === 'connected' ? (
                  <>
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                    <span className="text-emerald-700 dark:text-emerald-400 font-medium">
                      Connection verified
                    </span>
                  </>
                ) : activeProvider.connectionStatus === 'error' ? (
                  <>
                    <XCircle className="w-3.5 h-3.5 text-red-500 shrink-0" />
                    <span className="text-red-600 dark:text-red-400 font-medium">
                      Connection check failed
                    </span>
                  </>
                ) : (
                  <>
                    <Cpu className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    <span className="text-slate-600 dark:text-slate-400">
                      Not tested yet
                    </span>
                  </>
                )}
                <span className="text-slate-400" aria-hidden="true">·</span>
                <span className="text-slate-500 dark:text-slate-400 tabular-nums">
                  {testedCount}/{providers.length} verified
                </span>
              </div>

              <button
                type="button"
                onClick={handleTestDefault}
                disabled={testingDefault}
                className="inline-flex items-center gap-1 text-xs font-medium text-slate-700 dark:text-slate-200 hover:text-slate-950 dark:hover:text-white disabled:opacity-50 whitespace-nowrap"
              >
                {testingDefault ? (
                  <Loader2 className="w-3 h-3 animate-spin" />
                ) : (
                  <RefreshCw className="w-3 h-3" />
                )}
                <span>Test</span>
              </button>
            </div>
          </div>
        </div>

        {/* Quick Access to Modules */}
        <section aria-labelledby="dashboard-modules-heading" className="space-y-4">
          <div className="flex items-center justify-between gap-4">
            <h2
              id="dashboard-modules-heading"
              className="text-base font-semibold font-display text-slate-900 dark:text-slate-100"
            >
              Modules
            </h2>
            <button
              type="button"
              onClick={() => onOpenSettingsTab('api')}
              className="text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 transition-colors"
            >
              Assign providers per module
            </button>
          </div>

          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {MODULE_CARDS.map((mod) => {
              const Icon = mod.icon;
              const modProvider = resolveActiveProvider(mod.id);
              return (
                <button
                  key={mod.id}
                  type="button"
                  onClick={() => onNavigate(mod.id)}
                  className="group text-left p-5 rounded-xl bg-white dark:bg-[#181B22] border border-slate-200 dark:border-[#2A303B] hover:border-slate-400 dark:hover:border-slate-500 transition-colors flex flex-col justify-between gap-4"
                >
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="w-9 h-9 rounded-lg bg-slate-100 dark:bg-[#222731] flex items-center justify-center text-slate-700 dark:text-slate-200">
                        <Icon className="w-4 h-4" />
                      </div>
                      <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-slate-900 dark:group-hover:text-slate-100 transition-colors" />
                    </div>
                    <h3 className="text-base font-semibold font-display text-slate-900 dark:text-slate-100">
                      {mod.title}
                    </h3>
                    <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                      {mod.description}
                    </p>
                  </div>

                  <div className="pt-3 border-t border-slate-100 dark:border-[#232832] flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <span className="truncate">{modProvider.name}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono truncate">{modProvider.model || 'Default'}</span>
                  </div>
                </button>
              );
            })}

            <button
              type="button"
              onClick={() => onNavigate('studio')}
              className="group text-left p-5 rounded-xl bg-white dark:bg-[#181B22] border border-slate-200 dark:border-[#2A303B] hover:border-slate-400 dark:hover:border-slate-500 transition-colors flex flex-col justify-between gap-4"
            >
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="w-9 h-9 rounded-lg bg-slate-100 dark:bg-[#222731] flex items-center justify-center text-slate-700 dark:text-slate-200">
                    <Layers className="w-4 h-4" />
                  </div>
                  <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-slate-900 dark:group-hover:text-slate-100 transition-colors" />
                </div>
                <h3 className="text-base font-semibold font-display text-slate-900 dark:text-slate-100">
                  AI Tools
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  Analyze PDF/Office docs, Google Search grounding, live transcription, live translation, semantic match, and rubric decisions.
                </p>
              </div>
              <div className="pt-3 border-t border-slate-100 dark:border-[#232832] flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                <span className="truncate">Gemini Suite</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono truncate">6 tools</span>
              </div>
            </button>
          </div>
        </section>

        {/* Recent Conversations & Recently Used Tools */}
        <div className="grid lg:grid-cols-2 gap-6">
          {/* Recent Conversations */}
          <section className="p-5 rounded-xl bg-white dark:bg-[#181B22] border border-slate-200 dark:border-[#2A303B] space-y-4">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-sm font-semibold font-display text-slate-900 dark:text-slate-100">
                Recent Conversations
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('chat')}
                className="text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
              >
                Open Chat
              </button>
            </div>

            {threadsLoading ? (
              <div className="space-y-2.5">
                {[1, 2, 3].map((i) => (
                  <div
                    key={i}
                    className="h-11 rounded-lg bg-slate-100 dark:bg-[#222731] animate-pulse"
                  />
                ))}
              </div>
            ) : recentThreads.length === 0 ? (
              <div className="py-8 text-center space-y-2.5">
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {user
                    ? 'No saved conversations yet. Start a new chat session to see history here.'
                    : 'Sign in to sync chat sessions across devices, or launch Chat in guest mode.'}
                </p>
                <button
                  type="button"
                  onClick={() => onNavigate('chat')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-slate-900 dark:bg-slate-200 text-white dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-white transition-colors"
                >
                  <MessageSquare className="w-3.5 h-3.5" />
                  <span>Start Chatting</span>
                </button>
              </div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-[#232832]">
                {recentThreads.map((thread) => (
                  <button
                    key={thread.id}
                    type="button"
                    onClick={() => onNavigate('chat')}
                    className="w-full py-2.5 px-2 -mx-2 rounded-lg text-left hover:bg-slate-50 dark:hover:bg-[#20252F] transition-colors flex items-center justify-between gap-3"
                  >
                    <span className="text-sm font-medium text-slate-800 dark:text-slate-200 truncate">
                      {thread.title}
                    </span>
                    <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap shrink-0">
                      {formatRelativeTime(thread.updatedAt || thread.createdAt)}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </section>

          {/* Recently Used Tools */}
          <section className="p-5 rounded-xl bg-white dark:bg-[#181B22] border border-slate-200 dark:border-[#2A303B] space-y-4">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-sm font-semibold font-display text-slate-900 dark:text-slate-100">
                Recently Used Tools
              </h2>
              <Layers className="w-4 h-4 text-slate-400" />
            </div>

            {recentActivity.length === 0 ? (
              <div className="py-8 text-center space-y-2.5">
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Your recent prompts, code sessions, study notes, and plans will appear here as you work.
                </p>
                <div className="flex items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => onNavigate('code')}
                    className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-[#303744] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#222731]"
                  >
                    Open Code
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate('plan')}
                    className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-[#303744] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#222731]"
                  >
                    Open Plan
                  </button>
                </div>
              </div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-[#232832]">
                {recentActivity.slice(0, 6).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onNavigate(item.module)}
                    className="w-full py-2.5 px-2 -mx-2 rounded-lg text-left hover:bg-slate-50 dark:hover:bg-[#20252F] transition-colors flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-800 dark:text-slate-200 truncate">
                        {item.title}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                        <span className="capitalize">{item.module}</span>
                        <span aria-hidden="true"> · </span>
                        <span>{item.detail}</span>
                      </p>
                    </div>
                    <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap shrink-0">
                      {formatRelativeTime(item.timestamp)}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
