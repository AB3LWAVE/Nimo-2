import { GoogleGenAI, type Content, type Part } from '@google/genai';
import dns from 'dns/promises';
import net from 'net';

export type ProviderKind =
  | 'gemini'
  | 'openai'
  | 'nvidia_nim'
  | 'groq'
  | 'ollama'
  | 'openai_compatible'
  | 'custom';

export interface ProviderRuntimeConfig {
  id: string;
  name: string;
  kind: ProviderKind;
  baseUrl?: string;
  model: string;
  secretEnvVar?: string;
  temperature?: number;
  maxTokens?: number;
  timeoutMs?: number;
}

export interface ProviderMessageTurn {
  role: 'user' | 'assistant';
  content: string;
}

export interface ProviderGenerateInput {
  prompt: string;
  systemInstruction?: string;
  history?: ProviderMessageTurn[];
  image?: { data: string; mimeType: string };
  temperature?: number;
  maxTokens?: number;
  jsonMode?: boolean;
}

export interface ProviderGenerateResult {
  text: string;
  modelUsed: string;
  providerKind: ProviderKind;
  latencyMs: number;
}

export interface ProviderModelInfo {
  id: string;
  label: string;
  ownedBy?: string;
}

export interface ProviderConnectionTestResult {
  ok: boolean;
  status: 'connected' | 'error';
  message: string;
  latencyMs: number;
  errorCode?: string;
  modelsCount?: number;
}

export interface ProviderCapabilities {
  streaming: boolean;
  vision: boolean;
  listModels: boolean;
  requiresApiKey: boolean;
  isLocal: boolean;
}

export interface ProviderAdapter {
  readonly kind: ProviderKind;
  readonly capabilities: ProviderCapabilities;
  generateResponse(
    config: ProviderRuntimeConfig,
    input: ProviderGenerateInput
  ): Promise<ProviderGenerateResult>;
  streamResponse(
    config: ProviderRuntimeConfig,
    input: ProviderGenerateInput,
    onDelta: (chunk: string) => void
  ): Promise<ProviderGenerateResult>;
  listModels(config: ProviderRuntimeConfig): Promise<ProviderModelInfo[]>;
  testConnection(config: ProviderRuntimeConfig): Promise<ProviderConnectionTestResult>;
}

export class ProviderAdapterError extends Error {
  readonly statusCode: number;
  readonly errorCode: string;
  readonly retryable: boolean;

  constructor(
    message: string,
    options: { statusCode?: number; errorCode?: string; retryable?: boolean } = {}
  ) {
    super(message);
    this.name = 'ProviderAdapterError';
    this.statusCode = options.statusCode ?? 502;
    this.errorCode = options.errorCode ?? 'provider_error';
    this.retryable = options.retryable ?? false;
  }
}

export const ALLOWED_PROVIDER_SECRET_ENV_VARS = [
  'GEMINI_API_KEY',
  'OPENAI_API_KEY',
  'NVIDIA_NIM_API_KEY',
  'GROQ_API_KEY',
  'OPENAI_COMPATIBLE_API_KEY',
  'CUSTOM_API_KEY',
  'ELEVENLABS_API_KEY',
] as const;

const ALLOWED_SECRET_SET = new Set<string>(ALLOWED_PROVIDER_SECRET_ENV_VARS);

export const DEFAULT_BASE_URLS: Record<ProviderKind, string> = {
  gemini: 'https://generativelanguage.googleapis.com',
  openai: 'https://api.openai.com/v1',
  nvidia_nim: 'https://integrate.api.nvidia.com/v1',
  groq: 'https://api.groq.com/openai/v1',
  ollama: 'http://127.0.0.1:11434',
  openai_compatible: '',
  custom: '',
};

export const DEFAULT_SECRET_ENV_BY_KIND: Record<ProviderKind, string> = {
  gemini: 'GEMINI_API_KEY',
  openai: 'OPENAI_API_KEY',
  nvidia_nim: 'NVIDIA_NIM_API_KEY',
  groq: 'GROQ_API_KEY',
  ollama: '',
  openai_compatible: 'OPENAI_COMPATIBLE_API_KEY',
  custom: 'CUSTOM_API_KEY',
};

export const KNOWN_MODELS_BY_KIND: Record<ProviderKind, ProviderModelInfo[]> = {
  gemini: [
    { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash-Lite' },
    { id: 'gemini-3.5-flash', label: 'Gemini 3.5 Flash' },
    { id: 'gemini-3.5-pro', label: 'Gemini 3.5 Pro' },
  ],
  openai: [
    { id: 'gpt-4o-mini', label: 'GPT-4o mini' },
    { id: 'gpt-4o', label: 'GPT-4o' },
    { id: 'o3-mini', label: 'o3-mini' },
  ],
  nvidia_nim: [
    { id: 'meta/llama-3.1-70b-instruct', label: 'Llama 3.1 70B Instruct (NIM)' },
    { id: 'meta/llama-3.1-8b-instruct', label: 'Llama 3.1 8B Instruct (NIM)' },
    { id: 'nvidia/llama-3.1-nemotron-70b-instruct', label: 'Nemotron 70B Instruct (NIM)' },
  ],
  groq: [
    { id: 'llama-3.3-70b-versatile', label: 'Llama 3.3 70B Versatile' },
    { id: 'llama-3.1-8b-instant', label: 'Llama 3.1 8B Instant' },
    { id: 'mixtral-8x7b-32768', label: 'Mixtral 8x7B' },
  ],
  ollama: [],
  openai_compatible: [],
  custom: [],
};

export function isAllowedSecretEnvVar(envName: unknown): envName is string {
  if (typeof envName !== 'string') return false;
  const trimmed = envName.trim();
  if (ALLOWED_SECRET_SET.has(trimmed)) return true;
  return /^NIMO_PROVIDER_[A-Z0-9_]{1,40}_KEY$/.test(trimmed);
}

export function resolveProviderSecret(config: ProviderRuntimeConfig): string | null {
  const candidateEnv = (config.secretEnvVar || DEFAULT_SECRET_ENV_BY_KIND[config.kind] || '').trim();
  if (!candidateEnv) return null;
  if (!isAllowedSecretEnvVar(candidateEnv)) {
    throw new ProviderAdapterError(
      `Secret environment variable "${candidateEnv}" is not in the permitted allowlist.`,
      { statusCode: 400, errorCode: 'disallowed_secret_env' }
    );
  }
  const value = (process.env[candidateEnv] || '').trim();
  if (!value || value === 'MY_GEMINI_API_KEY') return null;
  return value;
}

export function getServerSecretStatuses(): Array<{
  envVar: string;
  configured: boolean;
  maskedPreview: string;
}> {
  const dynamicKeys = Object.keys(process.env)
    .filter((key) => /^NIMO_PROVIDER_[A-Z0-9_]{1,40}_KEY$/.test(key))
    .sort();
  const vars = Array.from(new Set([...ALLOWED_PROVIDER_SECRET_ENV_VARS, ...dynamicKeys]));
  return vars.map((envVar) => {
    const raw = (process.env[envVar] || '').trim();
    const configured = Boolean(raw && raw !== 'MY_GEMINI_API_KEY');
    return {
      envVar,
      configured,
      maskedPreview: configured ? '••••••••••••' : 'Not set',
    };
  });
}

function isPrivateOrBlockedIp(ip: string): boolean {
  const normalized = ip.replace(/^::ffff:/i, '').toLowerCase();
  if (net.isIPv4(normalized)) {
    const octets = normalized.split('.').map((n) => Number(n));
    if (octets.length !== 4 || octets.some((n) => Number.isNaN(n))) return true;
    const [a, b] = octets;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true; // link-local / cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
    if (a >= 224) return true; // multicast / reserved
    return false;
  }
  if (net.isIPv6(normalized)) {
    if (normalized === '::' || normalized === '::1') return true;
    if (normalized.startsWith('fe80:') || normalized.startsWith('fc') || normalized.startsWith('fd')) {
      return true;
    }
    return false;
  }
  return true;
}

export async function validateSafeExternalEndpointUrl(rawUrl: string): Promise<string> {
  const trimmed = rawUrl.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new ProviderAdapterError('Invalid endpoint URL format.', {
      statusCode: 400,
      errorCode: 'invalid_url',
    });
  }

  if (parsed.protocol !== 'https:') {
    throw new ProviderAdapterError(
      'Custom external endpoints must use HTTPS to protect credentials in transit.',
      { statusCode: 400, errorCode: 'ssrf_blocked' }
    );
  }

  if (parsed.username || parsed.password) {
    throw new ProviderAdapterError('Endpoint URLs must not contain embedded credentials.', {
      statusCode: 400,
      errorCode: 'ssrf_blocked',
    });
  }

  const hostname = parsed.hostname.toLowerCase();
  if (
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal') ||
    hostname === 'metadata.google.internal'
  ) {
    throw new ProviderAdapterError(
      'Private or loopback hostnames are blocked for external provider endpoints.',
      { statusCode: 400, errorCode: 'ssrf_blocked' }
    );
  }

  if (net.isIP(hostname)) {
    if (isPrivateOrBlockedIp(hostname)) {
      throw new ProviderAdapterError(
        'Private, loopback, or metadata IP addresses are blocked for external endpoints.',
        { statusCode: 400, errorCode: 'ssrf_blocked' }
      );
    }
  } else {
    try {
      const records = await dns.lookup(hostname, { all: true });
      if (records.length === 0 || records.some((r) => isPrivateOrBlockedIp(r.address))) {
        throw new ProviderAdapterError(
          'Endpoint hostname resolved to a blocked private or internal IP address.',
          { statusCode: 400, errorCode: 'ssrf_blocked' }
        );
      }
    } catch (err) {
      if (err instanceof ProviderAdapterError) throw err;
      throw new ProviderAdapterError(`Unable to resolve endpoint hostname "${hostname}".`, {
        statusCode: 400,
        errorCode: 'network_error',
      });
    }
  }

  return parsed.toString().replace(/\/+$/, '');
}

export function resolveOllamaEndpoint(rawUrl?: string): string {
  const configuredEnv = (process.env.OLLAMA_BASE_URL || '').trim();
  const candidate = (rawUrl || configuredEnv || DEFAULT_BASE_URLS.ollama).trim();
  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    throw new ProviderAdapterError('Invalid Ollama URL format.', {
      statusCode: 400,
      errorCode: 'invalid_url',
    });
  }
  const host = parsed.hostname.toLowerCase();
  const port = parsed.port || (parsed.protocol === 'https:' ? '443' : '80');
  const isLocalOllama =
    (host === '127.0.0.1' || host === 'localhost') &&
    (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
    port === '11434';
  const matchesEnv = configuredEnv && candidate.replace(/\/+$/, '') === configuredEnv.replace(/\/+$/, '');

  if (!isLocalOllama && !matchesEnv) {
    throw new ProviderAdapterError(
      'Ollama endpoint must be local (http://127.0.0.1:11434) or match OLLAMA_BASE_URL configured on the server.',
      { statusCode: 400, errorCode: 'ssrf_blocked' }
    );
  }
  return parsed.toString().replace(/\/+$/, '');
}

export async function resolveValidatedBaseUrl(config: ProviderRuntimeConfig): Promise<string> {
  if (config.kind === 'ollama') {
    return resolveOllamaEndpoint(config.baseUrl);
  }
  if (
    config.kind === 'gemini' ||
    config.kind === 'openai' ||
    config.kind === 'nvidia_nim' ||
    config.kind === 'groq'
  ) {
    const defaultUrl = DEFAULT_BASE_URLS[config.kind];
    if (!config.baseUrl || config.baseUrl.trim() === '' || config.baseUrl.trim().replace(/\/+$/, '') === defaultUrl) {
      return defaultUrl;
    }
    // Allow custom HTTPS override only if it passes strict SSRF validation
    return validateSafeExternalEndpointUrl(config.baseUrl);
  }
  if (!config.baseUrl || !config.baseUrl.trim()) {
    throw new ProviderAdapterError('Base URL is required for custom or OpenAI-compatible providers.', {
      statusCode: 400,
      errorCode: 'invalid_url',
    });
  }
  return validateSafeExternalEndpointUrl(config.baseUrl);
}

function classifyHttpFailure(status: number, bodyText: string, providerLabel: string): ProviderAdapterError {
  const lower = bodyText.toLowerCase();
  if (status === 401 || status === 403 || lower.includes('invalid api key') || lower.includes('incorrect api key')) {
    return new ProviderAdapterError(
      `${providerLabel} rejected the API key (HTTP ${status}). Verify the server secret environment variable.`,
      { statusCode: 401, errorCode: 'invalid_key', retryable: false }
    );
  }
  if (status === 429 || lower.includes('rate limit') || lower.includes('quota')) {
    return new ProviderAdapterError(
      `${providerLabel} rate limit or quota exceeded (HTTP 429). Retry shortly or switch providers.`,
      { statusCode: 429, errorCode: 'rate_limited', retryable: true }
    );
  }
  if (status === 404 || lower.includes('model') && (lower.includes('not found') || lower.includes('does not exist'))) {
    return new ProviderAdapterError(
      `${providerLabel} reported an unsupported or unknown model (HTTP ${status}).`,
      { statusCode: 400, errorCode: 'unsupported_model', retryable: false }
    );
  }
  const snippet = bodyText.slice(0, 240).replace(/\s+/g, ' ').trim();
  return new ProviderAdapterError(
    `${providerLabel} returned HTTP ${status}${snippet ? `: ${snippet}` : ''}`,
    { statusCode: status >= 500 ? 502 : status, errorCode: 'provider_error', retryable: status >= 500 }
  );
}

async function fetchWithTimeoutAndRetry(
  url: string,
  init: RequestInit,
  options: { timeoutMs?: number; retries?: number; providerLabel: string }
): Promise<globalThis.Response> {
  const timeoutMs = Math.min(Math.max(options.timeoutMs ?? 30_000, 3_000), 60_000);
  const maxRetries = Math.min(Math.max(options.retries ?? 1, 0), 2);
  let lastError: unknown;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(url, {
        ...init,
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (response.status >= 500 && attempt < maxRetries) {
        await new Promise((r) => setTimeout(r, 300 * (attempt + 1)));
        continue;
      }
      return response;
    } catch (err) {
      clearTimeout(timer);
      lastError = err;
      const isAbort = err instanceof Error && err.name === 'AbortError';
      if (isAbort) {
        lastError = new ProviderAdapterError(
          `${options.providerLabel} timed out after ${Math.round(timeoutMs / 1000)}s.`,
          { statusCode: 504, errorCode: 'timeout', retryable: true }
        );
      }
      if (attempt < maxRetries) {
        await new Promise((r) => setTimeout(r, 300 * (attempt + 1)));
        continue;
      }
    }
  }

  if (lastError instanceof ProviderAdapterError) throw lastError;
  const msg = lastError instanceof Error ? lastError.message : 'Network request failed.';
  throw new ProviderAdapterError(`${options.providerLabel} network error: ${msg}`, {
    statusCode: 503,
    errorCode: 'network_error',
    retryable: true,
  });
}

function buildOpenAiMessages(input: ProviderGenerateInput): Array<Record<string, unknown>> {
  const messages: Array<Record<string, unknown>> = [];
  if (input.systemInstruction?.trim()) {
    messages.push({ role: 'system', content: input.systemInstruction.trim() });
  }
  for (const turn of input.history ?? []) {
    messages.push({
      role: turn.role,
      content: turn.content,
    });
  }
  if (input.image) {
    messages.push({
      role: 'user',
      content: [
        { type: 'text', text: input.prompt || 'Analyze the attached image.' },
        {
          type: 'image_url',
          image_url: { url: `data:${input.image.mimeType};base64,${input.image.data}` },
        },
      ],
    });
  } else {
    messages.push({ role: 'user', content: input.prompt });
  }
  return messages;
}

class GeminiProviderAdapter implements ProviderAdapter {
  readonly kind: ProviderKind = 'gemini';
  readonly capabilities: ProviderCapabilities = {
    streaming: true,
    vision: true,
    listModels: true,
    requiresApiKey: true,
    isLocal: false,
  };

  private getClient(config: ProviderRuntimeConfig): GoogleGenAI {
    const apiKey = resolveProviderSecret(config);
    if (!apiKey) {
      const envName = config.secretEnvVar || 'GEMINI_API_KEY';
      throw new ProviderAdapterError(
        `${envName} is not configured on the server. Add it in AI Studio Secrets or .env.`,
        { statusCode: 400, errorCode: 'missing_secret' }
      );
    }
    return new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }

  private buildContents(input: ProviderGenerateInput): Content[] {
    const contents: Content[] = [];
    for (const turn of input.history ?? []) {
      contents.push({
        role: turn.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: turn.content }],
      });
    }
    const parts: Part[] = [];
    if (input.prompt.trim()) parts.push({ text: input.prompt });
    if (input.image) {
      parts.push({ inlineData: { data: input.image.data, mimeType: input.image.mimeType } });
    }
    if (parts.length === 0) parts.push({ text: 'Hello' });
    contents.push({ role: 'user', parts });
    return contents;
  }

  async generateResponse(
    config: ProviderRuntimeConfig,
    input: ProviderGenerateInput
  ): Promise<ProviderGenerateResult> {
    const startedAt = Date.now();
    const ai = this.getClient(config);
    const model = (config.model || 'gemini-3.5-flash-lite').trim();
    try {
      const response = await ai.models.generateContent({
        model,
        contents: this.buildContents(input),
        config: {
          systemInstruction: input.systemInstruction,
          ...(typeof (input.temperature ?? config.temperature) === 'number'
            ? { temperature: input.temperature ?? config.temperature }
            : {}),
          ...(typeof (input.maxTokens ?? config.maxTokens) === 'number'
            ? { maxOutputTokens: input.maxTokens ?? config.maxTokens }
            : {}),
          ...(input.jsonMode ? { responseMimeType: 'application/json' } : {}),
        },
      });
      return {
        text: response.text ?? '',
        modelUsed: model,
        providerKind: 'gemini',
        latencyMs: Date.now() - startedAt,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const lower = msg.toLowerCase();
      if (lower.includes('api key') || lower.includes('401') || lower.includes('403')) {
        throw new ProviderAdapterError(`Gemini rejected the API key: ${msg}`, {
          statusCode: 401,
          errorCode: 'invalid_key',
        });
      }
      if (lower.includes('429') || lower.includes('quota')) {
        throw new ProviderAdapterError(`Gemini quota/rate limit reached: ${msg}`, {
          statusCode: 429,
          errorCode: 'rate_limited',
          retryable: true,
        });
      }
      if (lower.includes('404') || lower.includes('not found')) {
        throw new ProviderAdapterError(`Gemini model "${model}" was not found or is unsupported.`, {
          statusCode: 400,
          errorCode: 'unsupported_model',
        });
      }
      throw new ProviderAdapterError(`Gemini error: ${msg}`, {
        statusCode: 502,
        errorCode: 'provider_error',
      });
    }
  }

  async streamResponse(
    config: ProviderRuntimeConfig,
    input: ProviderGenerateInput,
    onDelta: (chunk: string) => void
  ): Promise<ProviderGenerateResult> {
    const startedAt = Date.now();
    const ai = this.getClient(config);
    const model = (config.model || 'gemini-3.5-flash-lite').trim();
    const stream = await ai.models.generateContentStream({
      model,
      contents: this.buildContents(input),
      config: {
        systemInstruction: input.systemInstruction,
        ...(typeof (input.temperature ?? config.temperature) === 'number'
          ? { temperature: input.temperature ?? config.temperature }
          : {}),
        ...(typeof (input.maxTokens ?? config.maxTokens) === 'number'
          ? { maxOutputTokens: input.maxTokens ?? config.maxTokens }
          : {}),
      },
    });
    let fullText = '';
    for await (const chunk of stream) {
      const text = chunk.text ?? '';
      if (text) {
        fullText += text;
        onDelta(text);
      }
    }
    return {
      text: fullText,
      modelUsed: model,
      providerKind: 'gemini',
      latencyMs: Date.now() - startedAt,
    };
  }

  async listModels(config: ProviderRuntimeConfig): Promise<ProviderModelInfo[]> {
    const apiKey = resolveProviderSecret(config);
    if (!apiKey) {
      return KNOWN_MODELS_BY_KIND.gemini;
    }
    try {
      const res = await fetchWithTimeoutAndRetry(
        `https://generativelanguage.googleapis.com/v1beta/models?pageSize=50`,
        { headers: { 'x-goog-api-key': apiKey } },
        { timeoutMs: 8_000, retries: 0, providerLabel: 'Google Gemini' }
      );
      if (!res.ok) {
        return KNOWN_MODELS_BY_KIND.gemini;
      }
      const data = (await res.json()) as {
        models?: Array<{ name?: string; displayName?: string; supportedGenerationMethods?: string[] }>;
      };
      const filtered = (data.models ?? [])
        .filter((m) => m.name && (m.supportedGenerationMethods ?? []).includes('generateContent'))
        .map((m) => {
          const id = (m.name || '').replace(/^models\//, '');
          return { id, label: m.displayName || id };
        })
        .slice(0, 40);
      return filtered.length > 0 ? filtered : KNOWN_MODELS_BY_KIND.gemini;
    } catch {
      return KNOWN_MODELS_BY_KIND.gemini;
    }
  }

  async testConnection(config: ProviderRuntimeConfig): Promise<ProviderConnectionTestResult> {
    const startedAt = Date.now();
    try {
      const apiKey = resolveProviderSecret(config);
      if (!apiKey) {
        const envName = config.secretEnvVar || 'GEMINI_API_KEY';
        return {
          ok: false,
          status: 'error',
          errorCode: 'missing_secret',
          message: `${envName} is not configured on the server. Add it in AI Studio Secrets or .env.`,
          latencyMs: Date.now() - startedAt,
        };
      }
      const res = await fetchWithTimeoutAndRetry(
        'https://generativelanguage.googleapis.com/v1beta/models?pageSize=10',
        { headers: { 'x-goog-api-key': apiKey } },
        { timeoutMs: 10_000, retries: 0, providerLabel: 'Google Gemini' }
      );
      if (!res.ok) {
        const body = await res.text();
        throw classifyHttpFailure(res.status, body, 'Google Gemini');
      }
      const data = (await res.json()) as { models?: unknown[] };
      return {
        ok: true,
        status: 'connected',
        message: 'Connected to Google Gemini API.',
        latencyMs: Date.now() - startedAt,
        modelsCount: data.models?.length ?? 0,
      };
    } catch (err) {
      const pe =
        err instanceof ProviderAdapterError
          ? err
          : new ProviderAdapterError(err instanceof Error ? err.message : 'Connection failed.');
      return {
        ok: false,
        status: 'error',
        errorCode: pe.errorCode,
        message: pe.message,
        latencyMs: Date.now() - startedAt,
      };
    }
  }
}

class OpenAiStyleAdapter implements ProviderAdapter {
  readonly kind: ProviderKind;
  readonly capabilities: ProviderCapabilities;
  private readonly label: string;

  constructor(
    kind: ProviderKind,
    label: string,
    capabilities: ProviderCapabilities = {
      streaming: true,
      vision: kind === 'openai' || kind === 'openai_compatible',
      listModels: true,
      requiresApiKey: true,
      isLocal: false,
    }
  ) {
    this.kind = kind;
    this.label = label;
    this.capabilities = capabilities;
  }

  private getAuthHeaders(config: ProviderRuntimeConfig): Record<string, string> {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    const secret = resolveProviderSecret(config);
    if (this.capabilities.requiresApiKey && !secret) {
      const envName = config.secretEnvVar || DEFAULT_SECRET_ENV_BY_KIND[this.kind] || 'API_KEY';
      throw new ProviderAdapterError(
        `${envName} is not configured on the server. Add it in AI Studio Secrets or .env.`,
        { statusCode: 400, errorCode: 'missing_secret' }
      );
    }
    if (secret) {
      headers.Authorization = `Bearer ${secret}`;
    }
    return headers;
  }

  async generateResponse(
    config: ProviderRuntimeConfig,
    input: ProviderGenerateInput
  ): Promise<ProviderGenerateResult> {
    const startedAt = Date.now();
    const baseUrl = await resolveValidatedBaseUrl(config);
    const headers = this.getAuthHeaders(config);
    const model = config.model.trim();
    if (!model) {
      throw new ProviderAdapterError(`Model identifier is required for ${this.label}.`, {
        statusCode: 400,
        errorCode: 'unsupported_model',
      });
    }

    const payload: Record<string, unknown> = {
      model,
      messages: buildOpenAiMessages(input),
      stream: false,
    };
    const temp = input.temperature ?? config.temperature;
    if (typeof temp === 'number') payload.temperature = temp;
    const maxTokens = input.maxTokens ?? config.maxTokens;
    if (typeof maxTokens === 'number') payload.max_tokens = maxTokens;
    if (input.jsonMode && (this.kind === 'openai' || this.kind === 'groq')) {
      payload.response_format = { type: 'json_object' };
    }

    const res = await fetchWithTimeoutAndRetry(
      `${baseUrl}/chat/completions`,
      { method: 'POST', headers, body: JSON.stringify(payload) },
      { timeoutMs: config.timeoutMs ?? 30_000, retries: 1, providerLabel: this.label }
    );

    if (!res.ok) {
      const body = await res.text();
      throw classifyHttpFailure(res.status, body, this.label);
    }

    const json = (await res.json()) as {
      model?: string;
      choices?: Array<{ message?: { content?: string } }>;
    };
    const text = json.choices?.[0]?.message?.content ?? '';
    return {
      text,
      modelUsed: json.model || model,
      providerKind: this.kind,
      latencyMs: Date.now() - startedAt,
    };
  }

  async streamResponse(
    config: ProviderRuntimeConfig,
    input: ProviderGenerateInput,
    onDelta: (chunk: string) => void
  ): Promise<ProviderGenerateResult> {
    const startedAt = Date.now();
    const baseUrl = await resolveValidatedBaseUrl(config);
    const headers = this.getAuthHeaders(config);
    const model = config.model.trim();
    if (!model) {
      throw new ProviderAdapterError(`Model identifier is required for ${this.label}.`, {
        statusCode: 400,
        errorCode: 'unsupported_model',
      });
    }

    const payload: Record<string, unknown> = {
      model,
      messages: buildOpenAiMessages(input),
      stream: true,
    };
    const temp = input.temperature ?? config.temperature;
    if (typeof temp === 'number') payload.temperature = temp;
    const maxTokens = input.maxTokens ?? config.maxTokens;
    if (typeof maxTokens === 'number') payload.max_tokens = maxTokens;

    const res = await fetchWithTimeoutAndRetry(
      `${baseUrl}/chat/completions`,
      { method: 'POST', headers, body: JSON.stringify(payload) },
      { timeoutMs: config.timeoutMs ?? 45_000, retries: 0, providerLabel: this.label }
    );

    if (!res.ok) {
      const body = await res.text();
      throw classifyHttpFailure(res.status, body, this.label);
    }

    if (!res.body) {
      const fallback = await this.generateResponse(config, input);
      onDelta(fallback.text);
      return fallback;
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let fullText = '';
    let resolvedModel = model;

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith('data:')) continue;
        const data = trimmed.slice(5).trim();
        if (!data || data === '[DONE]') continue;
        try {
          const parsed = JSON.parse(data) as {
            model?: string;
            choices?: Array<{ delta?: { content?: string } }>;
          };
          if (parsed.model) resolvedModel = parsed.model;
          const delta = parsed.choices?.[0]?.delta?.content;
          if (delta) {
            fullText += delta;
            onDelta(delta);
          }
        } catch {
          // Ignore malformed SSE lines
        }
      }
    }

    return {
      text: fullText,
      modelUsed: resolvedModel,
      providerKind: this.kind,
      latencyMs: Date.now() - startedAt,
    };
  }

  async listModels(config: ProviderRuntimeConfig): Promise<ProviderModelInfo[]> {
    const baseUrl = await resolveValidatedBaseUrl(config);
    const headers = this.getAuthHeaders(config);
    const res = await fetchWithTimeoutAndRetry(
      `${baseUrl}/models`,
      { method: 'GET', headers },
      { timeoutMs: 10_000, retries: 0, providerLabel: this.label }
    );
    if (!res.ok) {
      const body = await res.text();
      throw classifyHttpFailure(res.status, body, this.label);
    }
    const json = (await res.json()) as {
      data?: Array<{ id?: string; owned_by?: string }>;
    };
    const models = (json.data ?? [])
      .filter((m) => typeof m.id === 'string' && m.id.trim().length > 0)
      .map((m) => ({
        id: m.id as string,
        label: m.id as string,
        ownedBy: m.owned_by,
      }))
      .slice(0, 60);
    return models.length > 0 ? models : KNOWN_MODELS_BY_KIND[this.kind] ?? [];
  }

  async testConnection(config: ProviderRuntimeConfig): Promise<ProviderConnectionTestResult> {
    const startedAt = Date.now();
    try {
      const models = await this.listModels(config);
      return {
        ok: true,
        status: 'connected',
        message: `Connected to ${this.label}.`,
        latencyMs: Date.now() - startedAt,
        modelsCount: models.length,
      };
    } catch (err) {
      const pe =
        err instanceof ProviderAdapterError
          ? err
          : new ProviderAdapterError(err instanceof Error ? err.message : 'Connection failed.');
      return {
        ok: false,
        status: 'error',
        errorCode: pe.errorCode,
        message: pe.message,
        latencyMs: Date.now() - startedAt,
      };
    }
  }
}

class OllamaProviderAdapter implements ProviderAdapter {
  readonly kind: ProviderKind = 'ollama';
  readonly capabilities: ProviderCapabilities = {
    streaming: true,
    vision: true,
    listModels: true,
    requiresApiKey: false,
    isLocal: true,
  };

  async generateResponse(
    config: ProviderRuntimeConfig,
    input: ProviderGenerateInput
  ): Promise<ProviderGenerateResult> {
    const startedAt = Date.now();
    const baseUrl = resolveOllamaEndpoint(config.baseUrl);
    const model = config.model.trim();
    if (!model) {
      throw new ProviderAdapterError('Select an installed Ollama model first.', {
        statusCode: 400,
        errorCode: 'unsupported_model',
      });
    }

    const messages: Array<Record<string, unknown>> = [];
    if (input.systemInstruction?.trim()) {
      messages.push({ role: 'system', content: input.systemInstruction.trim() });
    }
    for (const turn of input.history ?? []) {
      messages.push({ role: turn.role, content: turn.content });
    }
    messages.push({
      role: 'user',
      content: input.prompt,
      ...(input.image ? { images: [input.image.data] } : {}),
    });

    const res = await fetchWithTimeoutAndRetry(
      `${baseUrl}/api/chat`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model,
          messages,
          stream: false,
          options: {
            ...(typeof (input.temperature ?? config.temperature) === 'number'
              ? { temperature: input.temperature ?? config.temperature }
              : {}),
            ...(typeof (input.maxTokens ?? config.maxTokens) === 'number'
              ? { num_predict: input.maxTokens ?? config.maxTokens }
              : {}),
          },
        }),
      },
      { timeoutMs: config.timeoutMs ?? 45_000, retries: 0, providerLabel: 'Ollama (Local)' }
    );

    if (!res.ok) {
      const body = await res.text();
      throw classifyHttpFailure(res.status, body, 'Ollama (Local)');
    }

    const json = (await res.json()) as {
      model?: string;
      message?: { content?: string };
    };
    return {
      text: json.message?.content ?? '',
      modelUsed: json.model || model,
      providerKind: 'ollama',
      latencyMs: Date.now() - startedAt,
    };
  }

  async streamResponse(
    config: ProviderRuntimeConfig,
    input: ProviderGenerateInput,
    onDelta: (chunk: string) => void
  ): Promise<ProviderGenerateResult> {
    const startedAt = Date.now();
    const baseUrl = resolveOllamaEndpoint(config.baseUrl);
    const model = config.model.trim();
    if (!model) {
      throw new ProviderAdapterError('Select an installed Ollama model first.', {
        statusCode: 400,
        errorCode: 'unsupported_model',
      });
    }

    const messages: Array<Record<string, unknown>> = [];
    if (input.systemInstruction?.trim()) {
      messages.push({ role: 'system', content: input.systemInstruction.trim() });
    }
    for (const turn of input.history ?? []) {
      messages.push({ role: turn.role, content: turn.content });
    }
    messages.push({
      role: 'user',
      content: input.prompt,
      ...(input.image ? { images: [input.image.data] } : {}),
    });

    const res = await fetchWithTimeoutAndRetry(
      `${baseUrl}/api/chat`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model, messages, stream: true }),
      },
      { timeoutMs: config.timeoutMs ?? 60_000, retries: 0, providerLabel: 'Ollama (Local)' }
    );

    if (!res.ok) {
      const body = await res.text();
      throw classifyHttpFailure(res.status, body, 'Ollama (Local)');
    }

    if (!res.body) {
      const fallback = await this.generateResponse(config, input);
      onDelta(fallback.text);
      return fallback;
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let fullText = '';

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        try {
          const parsed = JSON.parse(trimmed) as { message?: { content?: string } };
          const delta = parsed.message?.content;
          if (delta) {
            fullText += delta;
            onDelta(delta);
          }
        } catch {
          // Ignore partial NDJSON line
        }
      }
    }

    return {
      text: fullText,
      modelUsed: model,
      providerKind: 'ollama',
      latencyMs: Date.now() - startedAt,
    };
  }

  async listModels(config: ProviderRuntimeConfig): Promise<ProviderModelInfo[]> {
    const baseUrl = resolveOllamaEndpoint(config.baseUrl);
    const res = await fetchWithTimeoutAndRetry(
      `${baseUrl}/api/tags`,
      { method: 'GET' },
      { timeoutMs: 4_000, retries: 0, providerLabel: 'Ollama (Local)' }
    );
    if (!res.ok) {
      const body = await res.text();
      throw classifyHttpFailure(res.status, body, 'Ollama (Local)');
    }
    const json = (await res.json()) as {
      models?: Array<{ name?: string; details?: { parameter_size?: string } }>;
    };
    return (json.models ?? [])
      .filter((m) => typeof m.name === 'string' && m.name.trim().length > 0)
      .map((m) => ({
        id: m.name as string,
        label: m.details?.parameter_size ? `${m.name} (${m.details.parameter_size})` : (m.name as string),
      }));
  }

  async testConnection(config: ProviderRuntimeConfig): Promise<ProviderConnectionTestResult> {
    const startedAt = Date.now();
    try {
      const models = await this.listModels(config);
      return {
        ok: true,
        status: 'connected',
        message:
          models.length > 0
            ? `Ollama running locally with ${models.length} model(s).`
            : 'Ollama is reachable locally, but no models are pulled yet.',
        latencyMs: Date.now() - startedAt,
        modelsCount: models.length,
      };
    } catch (err) {
      const pe =
        err instanceof ProviderAdapterError
          ? err
          : new ProviderAdapterError(err instanceof Error ? err.message : 'Ollama unreachable.');
      return {
        ok: false,
        status: 'error',
        errorCode: pe.errorCode === 'network_error' ? 'provider_offline' : pe.errorCode,
        message:
          'Local Ollama service was not detected at http://127.0.0.1:11434. Start Ollama locally to use local models.',
        latencyMs: Date.now() - startedAt,
      };
    }
  }
}

const ADAPTER_REGISTRY: Record<ProviderKind, ProviderAdapter> = {
  gemini: new GeminiProviderAdapter(),
  openai: new OpenAiStyleAdapter('openai', 'OpenAI'),
  nvidia_nim: new OpenAiStyleAdapter('nvidia_nim', 'NVIDIA NIM', {
    streaming: true,
    vision: false,
    listModels: true,
    requiresApiKey: true,
    isLocal: false,
  }),
  groq: new OpenAiStyleAdapter('groq', 'Groq', {
    streaming: true,
    vision: false,
    listModels: true,
    requiresApiKey: true,
    isLocal: false,
  }),
  ollama: new OllamaProviderAdapter(),
  openai_compatible: new OpenAiStyleAdapter('openai_compatible', 'OpenAI-Compatible'),
  custom: new OpenAiStyleAdapter('custom', 'Custom Provider', {
    streaming: true,
    vision: false,
    listModels: false,
    requiresApiKey: false,
    isLocal: false,
  }),
};

export function getProviderAdapter(kind: ProviderKind): ProviderAdapter {
  const adapter = ADAPTER_REGISTRY[kind];
  if (!adapter) {
    throw new ProviderAdapterError(`Unsupported provider kind: "${String(kind)}"`, {
      statusCode: 400,
      errorCode: 'unsupported_provider',
    });
  }
  return adapter;
}

export function parseProviderConfigPayload(raw: unknown): ProviderRuntimeConfig {
  if (!raw || typeof raw !== 'object') {
    throw new ProviderAdapterError('Provider configuration object is required.', {
      statusCode: 400,
      errorCode: 'invalid_config',
    });
  }
  const obj = raw as Record<string, unknown>;
  const kind = obj.kind as ProviderKind;
  if (
    kind !== 'gemini' &&
    kind !== 'openai' &&
    kind !== 'nvidia_nim' &&
    kind !== 'groq' &&
    kind !== 'ollama' &&
    kind !== 'openai_compatible' &&
    kind !== 'custom'
  ) {
    throw new ProviderAdapterError('Unsupported AI provider type.', {
      statusCode: 400,
      errorCode: 'unsupported_provider',
    });
  }

  return {
    id: typeof obj.id === 'string' ? obj.id.slice(0, 64) : kind,
    name: typeof obj.name === 'string' ? obj.name.slice(0, 80) : kind,
    kind,
    baseUrl: typeof obj.baseUrl === 'string' ? obj.baseUrl.trim().slice(0, 300) : undefined,
    model: typeof obj.model === 'string' ? obj.model.trim().slice(0, 140) : '',
    secretEnvVar:
      typeof obj.secretEnvVar === 'string' ? obj.secretEnvVar.trim().slice(0, 64) : undefined,
    temperature:
      typeof obj.temperature === 'number' && Number.isFinite(obj.temperature)
        ? Math.min(Math.max(obj.temperature, 0), 2)
        : undefined,
    maxTokens:
      typeof obj.maxTokens === 'number' && Number.isFinite(obj.maxTokens)
        ? Math.min(Math.max(Math.round(obj.maxTokens), 64), 32768)
        : undefined,
  };
}
