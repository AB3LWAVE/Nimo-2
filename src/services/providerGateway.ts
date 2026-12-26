import type {
  AiModuleId,
  AiPreferences,
  HybridInferenceSource,
  InferenceModePreference,
  ProviderConfig,
  ProviderKind,
  ProviderModelOption,
  RecentActivityItem,
  ServerSecretStatus,
} from '../types';
import {
  generateHybridJson,
  generateHybridText,
  getHybridRuntimeStatus,
  isCancelledError,
} from './hybridAi';
import { DRAFT_STORAGE_KEYS } from '../utils/draftStorage';
import { extractAndParseJson } from '../utils/validation';

export const PROVIDER_KIND_META: Record<
  ProviderKind,
  {
    label: string;
    defaultBaseUrl: string;
    defaultModel: string;
    defaultSecretEnv: string;
    requiresKey: boolean;
    isLocal: boolean;
    endpointEditable: boolean;
    defaultModels: ProviderModelOption[];
  }
> = {
  gemini: {
    label: 'Google Gemini',
    defaultBaseUrl: 'https://generativelanguage.googleapis.com',
    defaultModel: 'gemini-3.5-flash-lite',
    defaultSecretEnv: 'GEMINI_API_KEY',
    requiresKey: true,
    isLocal: false,
    endpointEditable: false,
    defaultModels: [
      { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash-Lite' },
      { id: 'gemini-3.5-flash', label: 'Gemini 3.5 Flash' },
      { id: 'gemini-3.5-pro', label: 'Gemini 3.5 Pro' },
    ],
  },
  openai: {
    label: 'OpenAI',
    defaultBaseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4o-mini',
    defaultSecretEnv: 'OPENAI_API_KEY',
    requiresKey: true,
    isLocal: false,
    endpointEditable: true,
    defaultModels: [
      { id: 'gpt-4o-mini', label: 'GPT-4o mini' },
      { id: 'gpt-4o', label: 'GPT-4o' },
      { id: 'o3-mini', label: 'o3-mini' },
    ],
  },
  nvidia_nim: {
    label: 'NVIDIA NIM',
    defaultBaseUrl: 'https://integrate.api.nvidia.com/v1',
    defaultModel: 'meta/llama-3.1-70b-instruct',
    defaultSecretEnv: 'NVIDIA_NIM_API_KEY',
    requiresKey: true,
    isLocal: false,
    endpointEditable: true,
    defaultModels: [
      { id: 'meta/llama-3.1-70b-instruct', label: 'Llama 3.1 70B Instruct' },
      { id: 'meta/llama-3.1-8b-instruct', label: 'Llama 3.1 8B Instruct' },
      { id: 'nvidia/llama-3.1-nemotron-70b-instruct', label: 'Nemotron 70B Instruct' },
    ],
  },
  groq: {
    label: 'Groq',
    defaultBaseUrl: 'https://api.groq.com/openai/v1',
    defaultModel: 'llama-3.3-70b-versatile',
    defaultSecretEnv: 'GROQ_API_KEY',
    requiresKey: true,
    isLocal: false,
    endpointEditable: false,
    defaultModels: [
      { id: 'llama-3.3-70b-versatile', label: 'Llama 3.3 70B Versatile' },
      { id: 'llama-3.1-8b-instant', label: 'Llama 3.1 8B Instant' },
      { id: 'mixtral-8x7b-32768', label: 'Mixtral 8x7B' },
    ],
  },
  ollama: {
    label: 'Ollama (Local)',
    defaultBaseUrl: 'http://127.0.0.1:11434',
    defaultModel: 'llama3.2',
    defaultSecretEnv: '',
    requiresKey: false,
    isLocal: true,
    endpointEditable: true,
    defaultModels: [
      { id: 'llama3.2', label: 'Llama 3.2' },
      { id: 'qwen2.5-coder', label: 'Qwen 2.5 Coder' },
      { id: 'mistral', label: 'Mistral' },
    ],
  },
  openai_compatible: {
    label: 'OpenAI-Compatible',
    defaultBaseUrl: '',
    defaultModel: '',
    defaultSecretEnv: 'OPENAI_COMPATIBLE_API_KEY',
    requiresKey: true,
    isLocal: false,
    endpointEditable: true,
    defaultModels: [],
  },
  custom: {
    label: 'Custom API Provider',
    defaultBaseUrl: '',
    defaultModel: '',
    defaultSecretEnv: 'CUSTOM_API_KEY',
    requiresKey: false,
    isLocal: false,
    endpointEditable: true,
    defaultModels: [],
  },
};

export const DEFAULT_PROVIDERS: ProviderConfig[] = [
  {
    id: 'gemini-default',
    name: 'Google Gemini',
    kind: 'gemini',
    baseUrl: PROVIDER_KIND_META.gemini.defaultBaseUrl,
    model: PROVIDER_KIND_META.gemini.defaultModel,
    secretEnvVar: 'GEMINI_API_KEY',
    temperature: 0.7,
    maxTokens: 4096,
    enabled: true,
    connectionStatus: 'untested',
    availableModels: PROVIDER_KIND_META.gemini.defaultModels,
  },
  {
    id: 'openai-default',
    name: 'OpenAI',
    kind: 'openai',
    baseUrl: PROVIDER_KIND_META.openai.defaultBaseUrl,
    model: PROVIDER_KIND_META.openai.defaultModel,
    secretEnvVar: 'OPENAI_API_KEY',
    temperature: 0.7,
    maxTokens: 4096,
    enabled: true,
    connectionStatus: 'untested',
    availableModels: PROVIDER_KIND_META.openai.defaultModels,
  },
  {
    id: 'groq-default',
    name: 'Groq',
    kind: 'groq',
    baseUrl: PROVIDER_KIND_META.groq.defaultBaseUrl,
    model: PROVIDER_KIND_META.groq.defaultModel,
    secretEnvVar: 'GROQ_API_KEY',
    temperature: 0.7,
    maxTokens: 4096,
    enabled: true,
    connectionStatus: 'untested',
    availableModels: PROVIDER_KIND_META.groq.defaultModels,
  },
  {
    id: 'nvidia-nim-default',
    name: 'NVIDIA NIM',
    kind: 'nvidia_nim',
    baseUrl: PROVIDER_KIND_META.nvidia_nim.defaultBaseUrl,
    model: PROVIDER_KIND_META.nvidia_nim.defaultModel,
    secretEnvVar: 'NVIDIA_NIM_API_KEY',
    temperature: 0.7,
    maxTokens: 4096,
    enabled: true,
    connectionStatus: 'untested',
    availableModels: PROVIDER_KIND_META.nvidia_nim.defaultModels,
  },
  {
    id: 'ollama-local',
    name: 'Ollama (Local)',
    kind: 'ollama',
    baseUrl: PROVIDER_KIND_META.ollama.defaultBaseUrl,
    model: 'llama3.2',
    secretEnvVar: '',
    temperature: 0.7,
    maxTokens: 4096,
    enabled: true,
    connectionStatus: 'untested',
    availableModels: [],
  },
];

export const DEFAULT_AI_PREFERENCES: AiPreferences = {
  defaultProviderId: 'gemini-default',
  moduleProviders: {
    chat: null,
    learn: null,
    code: null,
    plan: null,
    create: null,
  },
  fallbackPolicy: 'ask',
  fallbackProviderId: null,
  offlineMode: false,
  preferLocal: false,
  streamingEnabled: true,
  temperature: 0.7,
  responseLength: 'balanced',
  languagePreference: 'English',
};

type GatewayListener = (snapshot: GatewayStateSnapshot) => void;

export interface GatewayStateSnapshot {
  providers: ProviderConfig[];
  preferences: AiPreferences;
  recentActivity: RecentActivityItem[];
  secrets: ServerSecretStatus[];
}

function readJsonStorage<T>(key: string, fallback: T): T {
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJsonStorage<T>(key: string, value: T): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota errors
  }
}

let providersState: ProviderConfig[] = (() => {
  const saved = readJsonStorage<ProviderConfig[] | null>(DRAFT_STORAGE_KEYS.providers, null);
  if (Array.isArray(saved) && saved.length > 0) {
    return saved.map((p) => ({
      ...p,
      connectionStatus: p.connectionStatus === 'testing' ? 'untested' : p.connectionStatus,
    }));
  }
  return DEFAULT_PROVIDERS.map((p) => ({ ...p }));
})();

let preferencesState: AiPreferences = (() => {
  const saved = readJsonStorage<Partial<AiPreferences> | null>(DRAFT_STORAGE_KEYS.aiPrefs, null);
  return {
    ...DEFAULT_AI_PREFERENCES,
    ...(saved ?? {}),
    moduleProviders: {
      ...DEFAULT_AI_PREFERENCES.moduleProviders,
      ...(saved?.moduleProviders ?? {}),
    },
  };
})();

let recentActivityState: RecentActivityItem[] = (() => {
  const saved = readJsonStorage<RecentActivityItem[] | null>(
    DRAFT_STORAGE_KEYS.recentActivity,
    null
  );
  return Array.isArray(saved) ? saved.slice(0, 12) : [];
})();

let secretsState: ServerSecretStatus[] = [];

const listeners = new Set<GatewayListener>();

function emitSnapshot(): void {
  const snap = getGatewaySnapshot();
  listeners.forEach((fn) => fn(snap));
}

export function getGatewaySnapshot(): GatewayStateSnapshot {
  return {
    providers: providersState,
    preferences: preferencesState,
    recentActivity: recentActivityState,
    secrets: secretsState,
  };
}

export function subscribeGateway(listener: GatewayListener): () => void {
  listeners.add(listener);
  listener(getGatewaySnapshot());
  return () => {
    listeners.delete(listener);
  };
}

export function saveProviders(next: ProviderConfig[]): void {
  providersState = next;
  writeJsonStorage(DRAFT_STORAGE_KEYS.providers, providersState);
  emitSnapshot();
}

export function upsertProvider(provider: ProviderConfig): void {
  const idx = providersState.findIndex((p) => p.id === provider.id);
  const next = [...providersState];
  if (idx >= 0) {
    next[idx] = provider;
  } else {
    next.push(provider);
  }
  saveProviders(next);
}

export function deleteProvider(providerId: string): void {
  const next = providersState.filter((p) => p.id !== providerId);
  if (next.length === 0) return;
  saveProviders(next);

  const nextPrefs = { ...preferencesState, moduleProviders: { ...preferencesState.moduleProviders } };
  if (nextPrefs.defaultProviderId === providerId) {
    nextPrefs.defaultProviderId = next[0].id;
  }
  if (nextPrefs.fallbackProviderId === providerId) {
    nextPrefs.fallbackProviderId = null;
  }
  (Object.keys(nextPrefs.moduleProviders) as AiModuleId[]).forEach((mod) => {
    if (nextPrefs.moduleProviders[mod] === providerId) {
      nextPrefs.moduleProviders[mod] = null;
    }
  });
  saveAiPreferences(nextPrefs);
}

export function saveAiPreferences(next: AiPreferences): void {
  preferencesState = next;
  writeJsonStorage(DRAFT_STORAGE_KEYS.aiPrefs, preferencesState);
  emitSnapshot();
}

export function recordRecentActivity(
  module: AiModuleId,
  title: string,
  detail: string
): void {
  const entry: RecentActivityItem = {
    id: `${module}-${Date.now()}`,
    module,
    title: title.trim().slice(0, 80) || module,
    detail: detail.trim().slice(0, 140),
    timestamp: Date.now(),
  };
  recentActivityState = [
    entry,
    ...recentActivityState.filter(
      (item) => !(item.module === module && item.title === entry.title)
    ),
  ].slice(0, 10);
  writeJsonStorage(DRAFT_STORAGE_KEYS.recentActivity, recentActivityState);
  emitSnapshot();
}

export function clearLocalWorkspaceData(): void {
  if (typeof window !== 'undefined') {
    Object.values(DRAFT_STORAGE_KEYS).forEach((key) => {
      try {
        window.localStorage.removeItem(key);
      } catch {
        // Ignore
      }
    });
  }
  recentActivityState = [];
  emitSnapshot();
}

export function resolveActiveProvider(
  module: AiModuleId,
  overrideProviderId?: string | null
): ProviderConfig {
  const enabledProviders = providersState.filter((p) => p.enabled);
  const pool = enabledProviders.length > 0 ? enabledProviders : providersState;

  if (preferencesState.offlineMode) {
    const localOllama = pool.find((p) => p.kind === 'ollama');
    if (overrideProviderId) {
      const explicit = pool.find((p) => p.id === overrideProviderId && p.kind === 'ollama');
      if (explicit) return explicit;
    }
    if (localOllama) return localOllama;
  }

  if (preferencesState.preferLocal && !overrideProviderId) {
    const localOllama = pool.find(
      (p) => p.kind === 'ollama' && p.connectionStatus === 'connected'
    );
    if (localOllama) return localOllama;
  }

  const candidateIds = [
    overrideProviderId,
    preferencesState.moduleProviders[module],
    preferencesState.defaultProviderId,
  ].filter((id): id is string => Boolean(id));

  for (const id of candidateIds) {
    const found = pool.find((p) => p.id === id);
    if (found) return found;
  }

  return pool[0] ?? DEFAULT_PROVIDERS[0];
}

export async function refreshServerSecrets(): Promise<ServerSecretStatus[]> {
  try {
    const res = await fetch('/api/providers/secrets');
    if (!res.ok) return secretsState;
    const data = (await res.json()) as { secrets?: ServerSecretStatus[] };
    if (Array.isArray(data.secrets)) {
      secretsState = data.secrets;
      emitSnapshot();
    }
    return secretsState;
  } catch {
    return secretsState;
  }
}

export async function testProviderConnection(
  provider: ProviderConfig
): Promise<ProviderConfig> {
  const testingState: ProviderConfig = {
    ...provider,
    connectionStatus: 'testing',
    lastError: null,
  };
  upsertProvider(testingState);

  try {
    const res = await fetch('/api/providers/test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ provider }),
    });
    const data = (await res.json()) as {
      ok?: boolean;
      message?: string;
      latencyMs?: number;
      modelsCount?: number;
    };
    const updated: ProviderConfig = {
      ...provider,
      connectionStatus: data.ok ? 'connected' : 'error',
      lastCheckedAt: Date.now(),
      lastError: data.ok ? null : data.message || 'Connection test failed.',
    };
    upsertProvider(updated);
    return updated;
  } catch (err) {
    const updated: ProviderConfig = {
      ...provider,
      connectionStatus: 'error',
      lastCheckedAt: Date.now(),
      lastError: err instanceof Error ? err.message : 'Network error testing connection.',
    };
    upsertProvider(updated);
    return updated;
  }
}

export async function fetchProviderModels(
  provider: ProviderConfig
): Promise<{ models: ProviderModelOption[]; error?: string }> {
  try {
    const res = await fetch('/api/providers/models', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ provider }),
    });
    const data = (await res.json()) as {
      models?: ProviderModelOption[];
      error?: string;
    };
    if (!res.ok) {
      return {
        models: provider.availableModels ?? PROVIDER_KIND_META[provider.kind].defaultModels,
        error: data.error || 'Unable to list models.',
      };
    }
    const models = Array.isArray(data.models) ? data.models : [];
    const updated: ProviderConfig = {
      ...provider,
      availableModels: models,
      ...(models.length > 0 && !provider.model ? { model: models[0].id } : {}),
    };
    upsertProvider(updated);
    return { models };
  } catch (err) {
    return {
      models: provider.availableModels ?? PROVIDER_KIND_META[provider.kind].defaultModels,
      error: err instanceof Error ? err.message : 'Unable to list models.',
    };
  }
}

function buildLengthGuidance(length: AiPreferences['responseLength']): string {
  if (length === 'concise') {
    return 'Keep responses concise, direct, and focused on essential facts.';
  }
  if (length === 'detailed') {
    return 'Provide thorough, well-structured explanations with clear examples.';
  }
  return '';
}

function getMaxTokensForPreference(length: AiPreferences['responseLength'], providerMax: number): number {
  const cap = length === 'concise' ? 1024 : length === 'detailed' ? 4096 : 2048;
  return Math.min(providerMax || 4096, cap);
}

export interface ExecuteAiOptions {
  module: AiModuleId;
  prompt: string;
  systemInstruction?: string;
  history?: Array<{ role: 'user' | 'assistant'; content: string }>;
  image?: { base64: string; mimeType: string };
  overrideProviderId?: string | null;
  overrideModel?: string | null;
  inferenceMode?: InferenceModePreference;
  stream?: boolean;
  onDelta?: (partialText: string) => void;
  onConfirmFallback?: (failedName: string, reason: string, fallbackName: string) => Promise<boolean>;
  jsonMode?: boolean;
}

export interface ExecuteAiResult {
  text: string;
  providerId: string;
  providerName: string;
  providerKind: ProviderKind;
  modelUsed: string;
  inferenceSource: HybridInferenceSource;
  latencyMs: number;
  usedFallback?: boolean;
  fallbackNotice?: string;
}

async function runSingleProvider(
  provider: ProviderConfig,
  options: ExecuteAiOptions,
  effectiveSystem: string | undefined,
  effectiveTemp: number,
  effectiveMaxTokens: number
): Promise<ExecuteAiResult> {
  const hybridStatus = getHybridRuntimeStatus();
  const useBrowserHybrid =
    provider.kind === 'gemini' &&
    provider.id === 'gemini-default' &&
    (!options.overrideModel || options.overrideModel === provider.model) &&
    (options.inferenceMode === 'only_on_device' ||
      (hybridStatus.deviceModelReady && options.inferenceMode !== 'only_in_cloud'));

  if (preferencesState.offlineMode) {
    if (provider.kind === 'ollama') {
      // Allowed local Ollama call (127.0.0.1)
    } else if (provider.kind === 'gemini' && hybridStatus.deviceModelReady) {
      const res = await generateHybridText({
        prompt: options.prompt,
        systemInstruction: effectiveSystem,
        history: options.history,
        image: options.image,
        mode: 'only_on_device',
      });
      if (options.onDelta && res.text) {
        options.onDelta(res.text);
      }
      return {
        text: res.text,
        providerId: provider.id,
        providerName: 'Gemini Nano (On-Device)',
        providerKind: 'gemini',
        modelUsed: res.modelUsed,
        inferenceSource: 'on_device',
        latencyMs: res.latencyMs,
      };
    } else {
      throw new Error(
        'Offline Mode is enabled. Cloud requests are blocked — configure local Ollama or initialize on-device Gemini Nano.'
      );
    }
  }

  if (useBrowserHybrid) {
    const res = await generateHybridText({
      prompt: options.prompt,
      systemInstruction: effectiveSystem,
      history: options.history,
      image: options.image,
      mode: options.inferenceMode ?? 'prefer_on_device',
    });
    if (options.onDelta && res.text) {
      options.onDelta(res.text);
    }
    return {
      text: res.text,
      providerId: provider.id,
      providerName: res.inferenceSource === 'on_device' ? 'Gemini Nano (On-Device)' : provider.name,
      providerKind: 'gemini',
      modelUsed: res.modelUsed,
      inferenceSource: res.inferenceSource,
      latencyMs: res.latencyMs,
    };
  }

  const effectiveProvider: ProviderConfig = {
    ...provider,
    model: options.overrideModel?.trim() || provider.model,
  };

  if (options.stream && preferencesState.streamingEnabled && options.onDelta && !options.jsonMode) {
    const res = await fetch('/api/ai/stream', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        provider: effectiveProvider,
        prompt: options.prompt,
        systemInstruction: effectiveSystem,
        history: options.history,
        ...(options.image
          ? { image: { data: options.image.base64, mimeType: options.image.mimeType } }
          : {}),
        temperature: effectiveTemp,
        maxTokens: effectiveMaxTokens,
      }),
    });

    if (!res.ok) {
      const errData = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(errData.error || `Provider ${provider.name} failed (HTTP ${res.status}).`);
    }

    if (res.body && res.headers.get('content-type')?.includes('text/event-stream')) {
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let accumulated = '';
      let finalPayload: {
        text?: string;
        modelUsed?: string;
        latencyMs?: number;
      } = {};

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const events = buffer.split('\n\n');
        buffer = events.pop() ?? '';
        for (const ev of events) {
          const line = ev.trim();
          if (!line.startsWith('data:')) continue;
          const raw = line.slice(5).trim();
          if (!raw) continue;
          const parsed = JSON.parse(raw) as {
            delta?: string;
            done?: boolean;
            text?: string;
            modelUsed?: string;
            latencyMs?: number;
            error?: string;
          };
          if (parsed.error) throw new Error(parsed.error);
          if (parsed.delta) {
            accumulated += parsed.delta;
            options.onDelta(accumulated);
          }
          if (parsed.done) {
            finalPayload = parsed;
          }
        }
      }

      return {
        text: finalPayload.text ?? accumulated,
        providerId: provider.id,
        providerName: provider.name,
        providerKind: provider.kind,
        modelUsed: finalPayload.modelUsed || effectiveProvider.model,
        inferenceSource: provider.kind === 'ollama' ? 'on_device' : 'in_cloud',
        latencyMs: finalPayload.latencyMs ?? 0,
      };
    }
  }

  const res = await fetch('/api/ai/generate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      provider: effectiveProvider,
      prompt: options.prompt,
      systemInstruction: effectiveSystem,
      history: options.history,
      ...(options.image
        ? { image: { data: options.image.base64, mimeType: options.image.mimeType } }
        : {}),
      temperature: effectiveTemp,
      maxTokens: effectiveMaxTokens,
      jsonMode: options.jsonMode === true,
    }),
  });

  const data = (await res.json()) as {
    text?: string;
    modelUsed?: string;
    latencyMs?: number;
    error?: string;
  };
  if (!res.ok) {
    throw new Error(data.error || `Provider ${provider.name} failed (HTTP ${res.status}).`);
  }

  return {
    text: data.text ?? '',
    providerId: provider.id,
    providerName: provider.name,
    providerKind: provider.kind,
    modelUsed: data.modelUsed || effectiveProvider.model,
    inferenceSource: provider.kind === 'ollama' ? 'on_device' : 'in_cloud',
    latencyMs: data.latencyMs ?? 0,
  };
}

export async function executeAiGeneration(
  options: ExecuteAiOptions
): Promise<ExecuteAiResult> {
  const primary = resolveActiveProvider(options.module, options.overrideProviderId);
  const lengthGuide = buildLengthGuidance(preferencesState.responseLength);
  const effectiveSystem = [options.systemInstruction, lengthGuide].filter(Boolean).join('\n\n') || undefined;
  const effectiveTemp = preferencesState.temperature;
  const effectiveMaxTokens = getMaxTokensForPreference(
    preferencesState.responseLength,
    primary.maxTokens
  );

  try {
    return await runSingleProvider(
      primary,
      options,
      effectiveSystem,
      effectiveTemp,
      effectiveMaxTokens
    );
  } catch (primaryErr) {
    if (isCancelledError(primaryErr)) throw primaryErr;

    const reason = primaryErr instanceof Error ? primaryErr.message : 'Provider unavailable.';
    const fallbackCandidate = providersState.find(
      (p) =>
        p.enabled &&
        p.id !== primary.id &&
        (preferencesState.fallbackProviderId ? p.id === preferencesState.fallbackProviderId : true) &&
        (!preferencesState.offlineMode || p.kind === 'ollama')
    );

    if (!fallbackCandidate || preferencesState.fallbackPolicy === 'disabled') {
      throw primaryErr;
    }

    if (preferencesState.fallbackPolicy === 'ask') {
      if (!options.onConfirmFallback) {
        throw new Error(
          `${primary.name} failed (${reason}). Automatic fallback is set to Ask; switch to ${fallbackCandidate.name} manually or enable Automatic Fallback in Settings.`
        );
      }
      const approved = await options.onConfirmFallback(
        primary.name,
        reason,
        fallbackCandidate.name
      );
      if (!approved) {
        throw primaryErr;
      }
    }

    const fallbackRes = await runSingleProvider(
      fallbackCandidate,
      { ...options, overrideModel: null },
      effectiveSystem,
      effectiveTemp,
      getMaxTokensForPreference(preferencesState.responseLength, fallbackCandidate.maxTokens)
    );

    return {
      ...fallbackRes,
      usedFallback: true,
      fallbackNotice: `Switched from ${primary.name} to ${fallbackCandidate.name} after error: ${reason}`,
    };
  }
}

export async function executeAiJson<T>(
  options: Omit<ExecuteAiOptions, 'stream' | 'onDelta'> & {
    validate: (raw: unknown) => T;
  }
): Promise<ExecuteAiResult & { data: T }> {
  const primary = resolveActiveProvider(options.module, options.overrideProviderId);
  const hybridStatus = getHybridRuntimeStatus();
  if (
    primary.kind === 'gemini' &&
    primary.id === 'gemini-default' &&
    !preferencesState.offlineMode &&
    hybridStatus.deviceModelReady &&
    options.inferenceMode !== 'only_in_cloud'
  ) {
    const res = await generateHybridJson<T>({
      prompt: options.prompt,
      systemInstruction: options.systemInstruction,
      mode: options.inferenceMode ?? 'prefer_on_device',
      validator: options.validate,
    });
    return {
      text: JSON.stringify(res.data),
      data: res.data,
      providerId: primary.id,
      providerName:
        res.meta.inferenceSource === 'on_device' ? 'Gemini Nano (On-Device)' : primary.name,
      providerKind: 'gemini',
      modelUsed: res.meta.modelUsed,
      inferenceSource: res.meta.inferenceSource,
      latencyMs: res.meta.latencyMs,
    };
  }

  const res = await executeAiGeneration({
    ...options,
    stream: false,
    jsonMode: true,
  });
  const parsed = extractAndParseJson<unknown>(res.text);
  return {
    ...res,
    data: options.validate(parsed),
  };
}
