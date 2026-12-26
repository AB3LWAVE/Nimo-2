import React, { useEffect, useState } from 'react';
import { User } from 'firebase/auth';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Cpu,
  Database,
  Edit3,
  Globe,
  KeyRound,
  Loader2,
  Moon,
  Plus,
  RefreshCw,
  Shield,
  SlidersHorizontal,
  Sun,
  Trash2,
  WifiOff,
  XCircle,
} from 'lucide-react';
import {
  clearLocalWorkspaceData,
  deleteProvider,
  fetchProviderModels,
  PROVIDER_KIND_META,
  refreshServerSecrets,
  saveAiPreferences,
  testProviderConnection,
  upsertProvider,
} from '../services/providerGateway';
import type {
  AiModuleId,
  AiPreferences,
  FallbackPolicy,
  HybridRuntimeStatus,
  ProviderConfig,
  ProviderKind,
  ResponseLengthPreference,
  ServerSecretStatus,
} from '../types';

export type SettingsSectionId = 'general' | 'api' | 'local' | 'preferences' | 'privacy';

interface SettingsScreenProps {
  open: boolean;
  initialSection?: SettingsSectionId;
  onClose: () => void;
  darkMode: boolean;
  onToggleTheme: () => void;
  providers: ProviderConfig[];
  preferences: AiPreferences;
  secrets: ServerSecretStatus[];
  hybridStatus: HybridRuntimeStatus;
  onOpenHybridSettings: () => void;
  onOpenPrivacy: () => void;
  user: User | null;
}

const SECTIONS: Array<{
  id: SettingsSectionId;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'general', label: 'General', icon: SlidersHorizontal },
  { id: 'api', label: 'API Management', icon: KeyRound },
  { id: 'local', label: 'Local AI & Offline', icon: Cpu },
  { id: 'preferences', label: 'AI Preferences', icon: Globe },
  { id: 'privacy', label: 'Privacy & Data', icon: Database },
];

const MODULE_LABELS: Array<{ id: AiModuleId; label: string }> = [
  { id: 'chat', label: 'Chat' },
  { id: 'learn', label: 'Learn' },
  { id: 'code', label: 'Code' },
  { id: 'plan', label: 'Plan' },
  { id: 'create', label: 'Create' },
];

const LANGUAGES = ['English', 'Spanish', 'French', 'German', 'Japanese', 'Mandarin', 'Arabic'];

export function SettingsScreen({
  open,
  initialSection = 'general',
  onClose,
  darkMode,
  onToggleTheme,
  providers,
  preferences,
  secrets,
  hybridStatus,
  onOpenHybridSettings,
  onOpenPrivacy,
  user,
}: SettingsScreenProps) {
  const [section, setSection] = useState<SettingsSectionId>(initialSection);
  const [editingProvider, setEditingProvider] = useState<ProviderConfig | null>(null);
  const [loadingModelsId, setLoadingModelsId] = useState<string | null>(null);
  const [modelsFeedback, setModelsFeedback] = useState<string | null>(null);
  const [localClearedNotice, setLocalClearedNotice] = useState(false);

  useEffect(() => {
    setSection(initialSection);
  }, [initialSection]);

  useEffect(() => {
    if (!open) return;
    void refreshServerSecrets();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const defaultProvider =
    providers.find((p) => p.id === preferences.defaultProviderId) ?? providers[0];
  const ollamaProviders = providers.filter((p) => p.kind === 'ollama');

  const startNewProvider = (kind: ProviderKind = 'openai_compatible') => {
    const meta = PROVIDER_KIND_META[kind];
    setEditingProvider({
      id: `provider_${Date.now()}`,
      name: meta.label,
      kind,
      baseUrl: meta.defaultBaseUrl,
      model: meta.defaultModel,
      secretEnvVar: meta.defaultSecretEnv,
      temperature: preferences.temperature,
      maxTokens: 4096,
      enabled: true,
      connectionStatus: 'untested',
      lastError: null,
      availableModels: meta.defaultModels,
    });
  };

  const handleSaveProvider = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingProvider) return;
    if (!editingProvider.name.trim()) return;
    upsertProvider({
      ...editingProvider,
      name: editingProvider.name.trim(),
      baseUrl: editingProvider.baseUrl.trim(),
      model: editingProvider.model.trim(),
      secretEnvVar: editingProvider.secretEnvVar.trim(),
      connectionStatus: 'untested',
      lastError: null,
    });
    setEditingProvider(null);
  };

  const handleFetchModels = async (provider: ProviderConfig) => {
    setLoadingModelsId(provider.id);
    setModelsFeedback(null);
    try {
      const res = await fetchProviderModels(provider);
      if (res.error) {
        setModelsFeedback(`${provider.name}: ${res.error}`);
      } else {
        setModelsFeedback(`Loaded ${res.models.length} model(s) from ${provider.name}.`);
      }
    } finally {
      setLoadingModelsId(null);
    }
  };

  const isSecretConfigured = (envVar: string): boolean => {
    if (!envVar) return true;
    return secrets.some((s) => s.envVar === envVar && s.configured);
  };

  return (
    <section
      aria-label="NIMO 2.0 Settings"
      className="flex-1 min-h-0 overflow-y-auto bg-[#F6F7F9] dark:bg-[#111317]"
    >
      <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-200 dark:border-[#262B35]">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onClose}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-[#2E3440] bg-white dark:bg-[#181B22] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#222731]"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back</span>
            </button>
            <div>
              <h1 className="text-xl font-bold font-display text-slate-900 dark:text-slate-100">
                Settings &amp; API Integration
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Configure providers, server secrets, local AI, fallback behavior, and privacy.
              </p>
            </div>
          </div>
        </div>

        {/* Section Tabs */}
        <div className="flex flex-wrap items-center gap-1.5 p-1 rounded-xl bg-white dark:bg-[#181B22] border border-slate-200 dark:border-[#2A303B]">
          {SECTIONS.map((item) => {
            const Icon = item.icon;
            const active = section === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setSection(item.id)}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-slate-900 dark:bg-slate-200 text-white dark:text-slate-900'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-50 dark:hover:bg-[#222731]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>

        {/* 1. GENERAL */}
        {section === 'general' && (
          <div className="space-y-4">
            <div className="p-5 rounded-xl bg-white dark:bg-[#181B22] border border-slate-200 dark:border-[#2A303B] flex flex-wrap items-center justify-between gap-4">
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Theme Appearance
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Toggle between NIMO&apos;s dark charcoal &amp; silver theme and light mode.
                </p>
              </div>
              <button
                type="button"
                onClick={onToggleTheme}
                className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-[#2E3440] bg-slate-50 dark:bg-[#222731] text-slate-800 dark:text-slate-100"
              >
                {darkMode ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
                <span>{darkMode ? 'Switch to Light' : 'Switch to Dark Charcoal'}</span>
              </button>
            </div>

            <div className="p-5 rounded-xl bg-white dark:bg-[#181B22] border border-slate-200 dark:border-[#2A303B] grid sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Default Language Preference
                </label>
                <select
                  value={preferences.languagePreference}
                  onChange={(e) =>
                    saveAiPreferences({ ...preferences, languagePreference: e.target.value })
                  }
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-[#2E3440] bg-slate-50 dark:bg-[#111317] text-slate-900 dark:text-slate-100"
                >
                  {LANGUAGES.map((lang) => (
                    <option key={lang} value={lang}>
                      {lang}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Default AI Provider
                </label>
                <select
                  value={preferences.defaultProviderId}
                  onChange={(e) =>
                    saveAiPreferences({ ...preferences, defaultProviderId: e.target.value })
                  }
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-[#2E3440] bg-slate-50 dark:bg-[#111317] text-slate-900 dark:text-slate-100"
                >
                  {providers.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.model || 'No model'})
                    </option>
                  ))}
                </select>
              </div>

              {defaultProvider && (
                <div className="sm:col-span-2 space-y-1.5">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Default Model for {defaultProvider.name}
                  </label>
                  <input
                    type="text"
                    value={defaultProvider.model}
                    onChange={(e) =>
                      upsertProvider({
                        ...defaultProvider,
                        model: e.target.value,
                      })
                    }
                    className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-200 dark:border-[#2E3440] bg-slate-50 dark:bg-[#111317] text-slate-900 dark:text-slate-100"
                  />
                </div>
              )}
            </div>
          </div>
        )}

        {/* 2. API MANAGEMENT */}
        {section === 'api' && (
          <div className="space-y-6">
            {/* Security & Server Secrets Guidance */}
            <div className="p-5 rounded-xl bg-white dark:bg-[#181B22] border border-slate-200 dark:border-[#2A303B] space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1 max-w-2xl">
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Server-Managed API Keys &amp; Billing Notice
                  </h2>
                  <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                    Private API keys stay strictly on the server via <strong className="text-slate-900 dark:text-slate-200">AI Studio Secrets</strong> or <code className="font-mono">.env</code> and are never stored in browser code or logs. You are responsible for API usage and charges billed to your own provider keys.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void refreshServerSecrets()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-[#2E3440] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#222731]"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Refresh Secrets</span>
                </button>
              </div>

              <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2 pt-2">
                {secrets.map((sec) => (
                  <div
                    key={sec.envVar}
                    className="p-2.5 rounded-lg border border-slate-200 dark:border-[#262B35] bg-slate-50/70 dark:bg-[#13161C] flex items-center justify-between gap-2 text-xs"
                  >
                    <code className="font-mono text-[11px] font-medium text-slate-800 dark:text-slate-200 truncate">
                      {sec.envVar}
                    </code>
                    <span
                      className={`font-mono text-[11px] shrink-0 ${
                        sec.configured
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {sec.configured ? sec.maskedPreview : 'Unset'}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {/* Provider List & Editor */}
            <div className="p-5 rounded-xl bg-white dark:bg-[#181B22] border border-slate-200 dark:border-[#2A303B] space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Configured AI Providers
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Test each connection, fetch models, and set default or module-specific providers.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => startNewProvider('openai_compatible')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-slate-900 dark:bg-slate-200 text-white dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-white"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Provider</span>
                </button>
              </div>

              {modelsFeedback && (
                <p className="text-xs text-slate-600 dark:text-slate-300">{modelsFeedback}</p>
              )}

              {editingProvider && (
                <form
                  onSubmit={handleSaveProvider}
                  className="p-4 rounded-xl border border-slate-300 dark:border-slate-600 bg-slate-50 dark:bg-[#13161C] space-y-3"
                >
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      Configure Provider Adapter
                    </h3>
                    <button
                      type="button"
                      onClick={() => setEditingProvider(null)}
                      className="text-xs text-slate-500 hover:text-slate-900 dark:hover:text-white"
                    >
                      Cancel
                    </button>
                  </div>

                  <div className="grid sm:grid-cols-2 gap-3 text-xs">
                    <div className="space-y-1">
                      <label className="font-medium text-slate-700 dark:text-slate-300">
                        Provider Type
                      </label>
                      <select
                        value={editingProvider.kind}
                        onChange={(e) => {
                          const nextKind = e.target.value as ProviderKind;
                          const meta = PROVIDER_KIND_META[nextKind];
                          setEditingProvider({
                            ...editingProvider,
                            kind: nextKind,
                            name: meta.label,
                            baseUrl: meta.defaultBaseUrl,
                            model: meta.defaultModel,
                            secretEnvVar: meta.defaultSecretEnv,
                            availableModels: meta.defaultModels,
                          });
                        }}
                        className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-[#2E3440] bg-white dark:bg-[#181B22] text-slate-900 dark:text-slate-100"
                      >
                        {(Object.keys(PROVIDER_KIND_META) as ProviderKind[]).map((k) => (
                          <option key={k} value={k}>
                            {PROVIDER_KIND_META[k].label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="space-y-1">
                      <label className="font-medium text-slate-700 dark:text-slate-300">
                        Display Name
                      </label>
                      <input
                        type="text"
                        required
                        value={editingProvider.name}
                        onChange={(e) =>
                          setEditingProvider({ ...editingProvider, name: e.target.value })
                        }
                        className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-[#2E3440] bg-white dark:bg-[#181B22] text-slate-900 dark:text-slate-100"
                      />
                    </div>

                    <div className="space-y-1">
                      <label className="font-medium text-slate-700 dark:text-slate-300">
                        Base URL / Endpoint
                      </label>
                      <input
                        type="url"
                        value={editingProvider.baseUrl}
                        disabled={!PROVIDER_KIND_META[editingProvider.kind].endpointEditable}
                        onChange={(e) =>
                          setEditingProvider({ ...editingProvider, baseUrl: e.target.value })
                        }
                        placeholder="https://api.example.com/v1"
                        className="w-full px-3 py-2 font-mono rounded-lg border border-slate-200 dark:border-[#2E3440] bg-white dark:bg-[#181B22] text-slate-900 dark:text-slate-100 disabled:opacity-60"
                      />
                    </div>

                    <div className="space-y-1">
                      <label className="font-medium text-slate-700 dark:text-slate-300">
                        Model Identifier
                      </label>
                      <input
                        type="text"
                        value={editingProvider.model}
                        onChange={(e) =>
                          setEditingProvider({ ...editingProvider, model: e.target.value })
                        }
                        placeholder="gpt-4o-mini / llama3.2"
                        className="w-full px-3 py-2 font-mono rounded-lg border border-slate-200 dark:border-[#2E3440] bg-white dark:bg-[#181B22] text-slate-900 dark:text-slate-100"
                      />
                    </div>

                    <div className="space-y-1 sm:col-span-2">
                      <label className="font-medium text-slate-700 dark:text-slate-300">
                        Server Secret Variable Name (set value in AI Studio Secrets or .env)
                      </label>
                      <input
                        type="text"
                        value={editingProvider.secretEnvVar}
                        onChange={(e) =>
                          setEditingProvider({
                            ...editingProvider,
                            secretEnvVar: e.target.value.toUpperCase(),
                          })
                        }
                        placeholder="OPENAI_API_KEY (leave blank for local Ollama)"
                        className="w-full px-3 py-2 font-mono rounded-lg border border-slate-200 dark:border-[#2E3440] bg-white dark:bg-[#181B22] text-slate-900 dark:text-slate-100"
                      />
                    </div>
                  </div>

                  <div className="flex justify-end gap-2 pt-2">
                    <button
                      type="submit"
                      className="px-4 py-2 text-xs font-semibold rounded-lg bg-slate-900 dark:bg-slate-200 text-white dark:text-slate-900"
                    >
                      Save Provider
                    </button>
                  </div>
                </form>
              )}

              <div className="divide-y divide-slate-200 dark:divide-[#262B35] border border-slate-200 dark:border-[#262B35] rounded-xl overflow-hidden">
                {providers.map((provider) => {
                  const isDefault = preferences.defaultProviderId === provider.id;
                  const secretSet = isSecretConfigured(provider.secretEnvVar);
                  return (
                    <div
                      key={provider.id}
                      className="p-4 bg-white dark:bg-[#181B22] flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4"
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2 text-sm">
                          <span className="font-semibold text-slate-900 dark:text-slate-100">
                            {provider.name}
                          </span>
                          <span className="text-xs text-slate-400" aria-hidden="true">·</span>
                          <span className="text-xs font-mono text-slate-600 dark:text-slate-300">
                            {provider.model || 'No model set'}
                          </span>
                          {isDefault && (
                            <>
                              <span className="text-xs text-slate-400" aria-hidden="true">·</span>
                              <span className="text-xs font-medium text-slate-900 dark:text-slate-100">
                                Default
                              </span>
                            </>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                          <span className="font-mono truncate max-w-xs">
                            {provider.baseUrl || 'Endpoint not configured'}
                          </span>
                          {provider.secretEnvVar && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono">
                                {provider.secretEnvVar} ({secretSet ? '••••' : 'Unset'})
                              </span>
                            </>
                          )}
                          <span aria-hidden="true">·</span>
                          {provider.connectionStatus === 'connected' ? (
                            <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-medium">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              Connected
                            </span>
                          ) : provider.connectionStatus === 'testing' ? (
                            <span className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-300">
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              Testing...
                            </span>
                          ) : provider.connectionStatus === 'error' ? (
                            <span className="inline-flex items-center gap-1 text-red-600 dark:text-red-400 font-medium">
                              <XCircle className="w-3.5 h-3.5" />
                              Error
                            </span>
                          ) : (
                            <span>Not tested</span>
                          )}
                        </div>

                        {provider.lastError && (
                          <p className="text-xs text-red-600 dark:text-red-400 pt-0.5">
                            {provider.lastError}
                          </p>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {!isDefault && (
                          <button
                            type="button"
                            onClick={() =>
                              saveAiPreferences({ ...preferences, defaultProviderId: provider.id })
                            }
                            className="px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-[#2E3440] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#222731]"
                          >
                            Set Default
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => void handleFetchModels(provider)}
                          disabled={loadingModelsId === provider.id}
                          className="px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-[#2E3440] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#222731] disabled:opacity-50"
                        >
                          {loadingModelsId === provider.id ? 'Loading...' : 'List Models'}
                        </button>
                        <button
                          type="button"
                          onClick={() => void testProviderConnection(provider)}
                          disabled={provider.connectionStatus === 'testing'}
                          className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-slate-900 dark:bg-slate-200 text-white dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-white disabled:opacity-50"
                        >
                          Test Connection
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingProvider(provider)}
                          aria-label={`Edit ${provider.name}`}
                          className="p-1.5 rounded-lg border border-slate-200 dark:border-[#2E3440] text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-[#222731]"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        {providers.length > 1 && (
                          <button
                            type="button"
                            onClick={() => deleteProvider(provider.id)}
                            aria-label={`Remove ${provider.name}`}
                            className="p-1.5 rounded-lg border border-slate-200 dark:border-[#2E3440] text-slate-500 hover:text-red-500"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Module-Specific Provider Assignments */}
            <div className="p-5 rounded-xl bg-white dark:bg-[#181B22] border border-slate-200 dark:border-[#2A303B] space-y-4">
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Module-Specific Provider Assignments
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Assign different AI providers to individual modules, or inherit the global default.
                </p>
              </div>
              <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {MODULE_LABELS.map((mod) => (
                  <div key={mod.id} className="space-y-1">
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                      {mod.label}
                    </label>
                    <select
                      value={preferences.moduleProviders[mod.id] ?? ''}
                      onChange={(e) =>
                        saveAiPreferences({
                          ...preferences,
                          moduleProviders: {
                            ...preferences.moduleProviders,
                            [mod.id]: e.target.value || null,
                          },
                        })
                      }
                      className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-[#2E3440] bg-slate-50 dark:bg-[#111317] text-slate-900 dark:text-slate-100"
                    >
                      <option value="">Use Default ({defaultProvider?.name})</option>
                      {providers.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} ({p.model || 'Default'})
                        </option>
                      ))}
                    </select>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* 3. LOCAL AI & OFFLINE */}
        {section === 'local' && (
          <div className="space-y-4">
            <div className="p-5 rounded-xl bg-white dark:bg-[#181B22] border border-slate-200 dark:border-[#2A303B] space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-start gap-2.5">
                  <WifiOff className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
                  <div>
                    <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Offline Mode
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Blocks all cloud API requests. Only local Ollama or initialized on-device Gemini Nano will execute. Cloud-only features (TTS, Speech-to-Text, Live Voice, Cloud Firestore sync) are unavailable offline.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    saveAiPreferences({ ...preferences, offlineMode: !preferences.offlineMode })
                  }
                  className={`px-3.5 py-2 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap ${
                    preferences.offlineMode
                      ? 'border-amber-500 bg-amber-500/15 text-amber-700 dark:text-amber-300'
                      : 'border-slate-200 dark:border-[#2E3440] text-slate-700 dark:text-slate-200'
                  }`}
                >
                  {preferences.offlineMode ? 'Offline Mode: ON' : 'Offline Mode: OFF'}
                </button>
              </div>
            </div>

            {/* Ollama Local Engine */}
            <div className="p-5 rounded-xl bg-white dark:bg-[#181B22] border border-slate-200 dark:border-[#2A303B] space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Ollama Local Inference
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Detect local Ollama models running on <code className="font-mono">http://127.0.0.1:11434</code>.
                  </p>
                </div>
                {ollamaProviders[0] && (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleFetchModels(ollamaProviders[0])}
                      className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-[#2E3440] text-slate-700 dark:text-slate-200"
                    >
                      Detect Local Models
                    </button>
                    <button
                      type="button"
                      onClick={() => void testProviderConnection(ollamaProviders[0])}
                      className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-slate-900 dark:bg-slate-200 text-white dark:text-slate-900"
                    >
                      Check Availability
                    </button>
                  </div>
                )}
              </div>

              {ollamaProviders.map((ollama) => (
                <div
                  key={ollama.id}
                  className="p-3.5 rounded-lg border border-slate-200 dark:border-[#262B35] bg-slate-50/70 dark:bg-[#13161C] space-y-2 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium text-slate-800 dark:text-slate-200">
                      Status:{' '}
                      {ollama.connectionStatus === 'connected'
                        ? 'Available locally'
                        : ollama.connectionStatus === 'error'
                          ? 'Unavailable'
                          : 'Not checked'}
                    </span>
                    <span className="font-mono text-slate-500 dark:text-slate-400">
                      Active model: {ollama.model || 'None selected'}
                    </span>
                  </div>
                  {ollama.lastError && (
                    <p className="text-amber-700 dark:text-amber-300">{ollama.lastError}</p>
                  )}
                  {ollama.availableModels && ollama.availableModels.length > 0 && (
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <span className="text-slate-500 dark:text-slate-400">Detected models:</span>
                      {ollama.availableModels.map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => upsertProvider({ ...ollama, model: m.id })}
                          className={`px-2.5 py-1 rounded-md font-mono text-[11px] border ${
                            ollama.model === m.id
                              ? 'border-slate-900 dark:border-slate-200 bg-slate-900 dark:bg-slate-200 text-white dark:text-slate-900'
                              : 'border-slate-200 dark:border-[#2E3440] text-slate-700 dark:text-slate-300'
                          }`}
                        >
                          {m.label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>

            {/* Browser Gemini Nano Hybrid */}
            <div className="p-5 rounded-xl bg-white dark:bg-[#181B22] border border-slate-200 dark:border-[#2A303B] flex flex-wrap items-center justify-between gap-4">
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Browser On-Device AI (Chrome Gemini Nano)
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Current status: {hybridStatus.deviceModelReady ? 'Ready on-device' : hybridStatus.onDeviceAvailability}
                </p>
              </div>
              <button
                type="button"
                onClick={onOpenHybridSettings}
                className="px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-[#2E3440] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#222731]"
              >
                Open Hybrid Runtime Controls
              </button>
            </div>
          </div>
        )}

        {/* 4. AI PREFERENCES */}
        {section === 'preferences' && (
          <div className="p-5 rounded-xl bg-white dark:bg-[#181B22] border border-slate-200 dark:border-[#2A303B] space-y-5">
            <div className="grid sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Response Length
                </label>
                <select
                  value={preferences.responseLength}
                  onChange={(e) =>
                    saveAiPreferences({
                      ...preferences,
                      responseLength: e.target.value as ResponseLengthPreference,
                    })
                  }
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-[#2E3440] bg-slate-50 dark:bg-[#111317] text-slate-900 dark:text-slate-100"
                >
                  <option value="concise">Concise (shorter direct answers)</option>
                  <option value="balanced">Balanced (default)</option>
                  <option value="detailed">Detailed (deep explanations)</option>
                </select>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Creativity / Temperature ({preferences.temperature.toFixed(1)})
                </label>
                <input
                  type="range"
                  min={0}
                  max={1.5}
                  step={0.1}
                  value={preferences.temperature}
                  onChange={(e) =>
                    saveAiPreferences({
                      ...preferences,
                      temperature: Number(e.target.value),
                    })
                  }
                  className="w-full accent-slate-700 dark:accent-slate-300"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Provider Fallback Policy
                </label>
                <select
                  value={preferences.fallbackPolicy}
                  onChange={(e) =>
                    saveAiPreferences({
                      ...preferences,
                      fallbackPolicy: e.target.value as FallbackPolicy,
                    })
                  }
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-[#2E3440] bg-slate-50 dark:bg-[#111317] text-slate-900 dark:text-slate-100"
                >
                  <option value="ask">Ask before switching providers (Recommended)</option>
                  <option value="auto">Automatic fallback to backup provider</option>
                  <option value="disabled">Disabled (never switch automatically)</option>
                </select>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Backup Fallback Provider
                </label>
                <select
                  value={preferences.fallbackProviderId ?? ''}
                  onChange={(e) =>
                    saveAiPreferences({
                      ...preferences,
                      fallbackProviderId: e.target.value || null,
                    })
                  }
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-[#2E3440] bg-slate-50 dark:bg-[#111317] text-slate-900 dark:text-slate-100"
                >
                  <option value="">First available enabled provider</option>
                  {providers.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.model})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-6 pt-2 border-t border-slate-200 dark:border-[#262B35] text-xs">
              <label className="inline-flex items-center gap-2 text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={preferences.streamingEnabled}
                  onChange={(e) =>
                    saveAiPreferences({ ...preferences, streamingEnabled: e.target.checked })
                  }
                />
                <span>Enable streaming responses where supported</span>
              </label>

              <label className="inline-flex items-center gap-2 text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={preferences.preferLocal}
                  onChange={(e) =>
                    saveAiPreferences({ ...preferences, preferLocal: e.target.checked })
                  }
                />
                <span>Prefer connected local Ollama model when available</span>
              </label>
            </div>
          </div>
        )}

        {/* 5. PRIVACY & DATA */}
        {section === 'privacy' && (
          <div className="space-y-4">
            <div className="p-5 rounded-xl bg-white dark:bg-[#181B22] border border-slate-200 dark:border-[#2A303B] space-y-2 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Data Storage &amp; External Provider Disclosure
              </h2>
              <p>
                Drafts, module preferences, provider endpoints, and recent tool activity are stored locally in your browser&apos;s <code className="font-mono">localStorage</code>. No API keys are ever stored in browser storage.
              </p>
              <p>
                When signed in with Google, your chats, notes, vocabulary, quiz history, snippets, and plans sync to your user-isolated Cloud Firestore collections. Requests sent to cloud providers (Google Gemini, OpenAI, NVIDIA NIM, Groq, or custom endpoints) are processed according to each provider&apos;s privacy policy.
              </p>
            </div>

            <div className="p-5 rounded-xl bg-white dark:bg-[#181B22] border border-slate-200 dark:border-[#2A303B] flex flex-wrap items-center justify-between gap-4">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Clear Local Browser Data
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Removes local drafts, recent activity, and saved local plans from this browser.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  clearLocalWorkspaceData();
                  setLocalClearedNotice(true);
                  setTimeout(() => setLocalClearedNotice(false), 3000);
                }}
                className="px-3.5 py-2 text-xs font-medium rounded-lg border border-red-300 dark:border-red-900 text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-950/30"
              >
                {localClearedNotice ? 'Local Data Cleared' : 'Clear Local Storage'}
              </button>
            </div>

            <div className="p-5 rounded-xl bg-white dark:bg-[#181B22] border border-slate-200 dark:border-[#2A303B] flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-2.5">
                <Shield className="w-4 h-4 text-slate-500 dark:text-slate-400" />
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Cloud Conversations &amp; Account Deletion
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {user
                      ? `Signed in as ${user.email}. Manage or permanently wipe Cloud Firestore records.`
                      : 'Sign in to manage cloud-synced Firestore history.'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onOpenPrivacy}
                className="px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-[#2E3440] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#222731]"
              >
                Manage Account &amp; Cloud Data
              </button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
