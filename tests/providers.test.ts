import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import test from 'node:test';
import {
  getProviderAdapter,
  getServerSecretStatuses,
  isAllowedSecretEnvVar,
  parseProviderConfigPayload,
  ProviderAdapterError,
  resolveOllamaEndpoint,
  resolveProviderSecret,
  validateSafeExternalEndpointUrl,
} from '../server/providers.ts';
import { createServerApp } from '../server.ts';

async function startEphemeralServer() {
  const { server, wss } = await createServerApp({
    skipVite: true,
    rateLimitMax: 50,
    rateLimitWindowMs: 60_000,
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${address.port}`;

  async function close() {
    wss.clients.forEach((c) => {
      try {
        c.close();
      } catch {
        // Ignore
      }
    });
    await new Promise<void>((resolve) => wss.close(() => resolve()));
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }

  return { baseUrl, close };
}

test('secret env var allowlist blocks arbitrary system environment variables and masks configured secrets', () => {
  assert.equal(isAllowedSecretEnvVar('GEMINI_API_KEY'), true);
  assert.equal(isAllowedSecretEnvVar('OPENAI_API_KEY'), true);
  assert.equal(isAllowedSecretEnvVar('NIMO_PROVIDER_TEAM_1_KEY'), true);
  assert.equal(isAllowedSecretEnvVar('PATH'), false);
  assert.equal(isAllowedSecretEnvVar('HOME'), false);
  assert.equal(isAllowedSecretEnvVar('AWS_SECRET_ACCESS_KEY'), false);

  assert.throws(
    () =>
      resolveProviderSecret({
        id: 'bad',
        name: 'Bad',
        kind: 'custom',
        model: 'm',
        secretEnvVar: 'PATH',
      }),
    (err: unknown) => err instanceof ProviderAdapterError && err.errorCode === 'disallowed_secret_env'
  );

  const prevOpenAi = process.env.OPENAI_API_KEY;
  process.env.OPENAI_API_KEY = 'sk-test-secret-do-not-expose';
  try {
    const statuses = getServerSecretStatuses();
    const openAiStatus = statuses.find((s) => s.envVar === 'OPENAI_API_KEY');
    assert.ok(openAiStatus);
    assert.equal(openAiStatus.configured, true);
    assert.equal(openAiStatus.maskedPreview, '••••••••••••');
    assert.equal(JSON.stringify(statuses).includes('sk-test-secret-do-not-expose'), false);
  } finally {
    if (prevOpenAi === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = prevOpenAi;
  }
});

test('SSRF validator blocks insecure protocols, localhost, metadata IPs, and private ranges', async () => {
  await assert.rejects(
    () => validateSafeExternalEndpointUrl('http://api.example.com/v1'),
    (err: unknown) => err instanceof ProviderAdapterError && err.errorCode === 'ssrf_blocked'
  );
  await assert.rejects(
    () => validateSafeExternalEndpointUrl('https://localhost:8443/v1'),
    (err: unknown) => err instanceof ProviderAdapterError && err.errorCode === 'ssrf_blocked'
  );
  await assert.rejects(
    () => validateSafeExternalEndpointUrl('https://169.254.169.254/latest/meta-data'),
    (err: unknown) => err instanceof ProviderAdapterError && err.errorCode === 'ssrf_blocked'
  );
  await assert.rejects(
    () => validateSafeExternalEndpointUrl('https://10.0.0.5/v1'),
    (err: unknown) => err instanceof ProviderAdapterError && err.errorCode === 'ssrf_blocked'
  );
  await assert.rejects(
    () => validateSafeExternalEndpointUrl('https://192.168.1.1/v1'),
    (err: unknown) => err instanceof ProviderAdapterError && err.errorCode === 'ssrf_blocked'
  );
  await assert.rejects(
    () => validateSafeExternalEndpointUrl('https://user:pass@api.openai.com/v1'),
    (err: unknown) => err instanceof ProviderAdapterError && err.errorCode === 'ssrf_blocked'
  );
});

test('Ollama endpoint resolver permits local default and blocks remote targets unless explicitly configured', () => {
  assert.equal(resolveOllamaEndpoint(), 'http://127.0.0.1:11434');
  assert.equal(resolveOllamaEndpoint('http://localhost:11434/'), 'http://localhost:11434');
  assert.throws(
    () => resolveOllamaEndpoint('http://169.254.169.254:11434'),
    (err: unknown) => err instanceof ProviderAdapterError && err.errorCode === 'ssrf_blocked'
  );
  assert.throws(
    () => resolveOllamaEndpoint('http://127.0.0.1:8080'),
    (err: unknown) => err instanceof ProviderAdapterError && err.errorCode === 'ssrf_blocked'
  );
});

test('provider payload parser clamps parameters and rejects unknown provider kinds', () => {
  const parsed = parseProviderConfigPayload({
    id: 'openai-1',
    name: 'OpenAI',
    kind: 'openai',
    model: 'gpt-4o-mini',
    temperature: 99,
    maxTokens: 999999,
  });
  assert.equal(parsed.temperature, 2);
  assert.equal(parsed.maxTokens, 32768);

  assert.throws(
    () => parseProviderConfigPayload({ kind: 'unknown_vendor', model: 'x' }),
    (err: unknown) => err instanceof ProviderAdapterError && err.errorCode === 'unsupported_provider'
  );
  assert.ok(getProviderAdapter('groq'));
  assert.ok(getProviderAdapter('nvidia_nim'));
  assert.ok(getProviderAdapter('ollama'));
});

test('server /api/providers/* and /api/ai/generate enforce secret masking, SSRF checks, and capability validation', async () => {
  const prevGroq = process.env.GROQ_API_KEY;
  process.env.GROQ_API_KEY = 'gsk_super_secret_test_value';
  const srv = await startEphemeralServer();

  try {
    const secretsRes = await fetch(`${srv.baseUrl}/api/providers/secrets`);
    assert.equal(secretsRes.status, 200);
    const secretsJson = (await secretsRes.json()) as {
      secrets: Array<{ envVar: string; configured: boolean; maskedPreview: string }>;
    };
    const rawBody = JSON.stringify(secretsJson);
    assert.equal(rawBody.includes('gsk_super_secret_test_value'), false);
    const groqEntry = secretsJson.secrets.find((s) => s.envVar === 'GROQ_API_KEY');
    assert.equal(groqEntry?.configured, true);
    assert.equal(groqEntry?.maskedPreview, '••••••••••••');

    const ssrfTestRes = await fetch(`${srv.baseUrl}/api/providers/test`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        provider: {
          id: 'custom-ssrf',
          name: 'SSRF Test',
          kind: 'openai_compatible',
          baseUrl: 'https://169.254.169.254/latest',
          model: 'test-model',
          secretEnvVar: 'OPENAI_COMPATIBLE_API_KEY',
        },
      }),
    });
    const ssrfBody = (await ssrfTestRes.json()) as { ok: boolean; errorCode?: string };
    assert.equal(ssrfBody.ok, false);
    assert.ok(ssrfBody.errorCode === 'ssrf_blocked' || ssrfBody.errorCode === 'missing_secret');

    const visionUnsupportedRes = await fetch(`${srv.baseUrl}/api/ai/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        provider: {
          id: 'groq-default',
          name: 'Groq',
          kind: 'groq',
          model: 'llama-3.3-70b-versatile',
          secretEnvVar: 'GROQ_API_KEY',
        },
        prompt: 'Describe this image',
        image: { data: 'AAAA', mimeType: 'image/png' },
      }),
    });
    assert.equal(visionUnsupportedRes.status, 400);
    const visionBody = (await visionUnsupportedRes.json()) as { errorCode?: string };
    assert.equal(visionBody.errorCode, 'unsupported_capability');
  } finally {
    if (prevGroq === undefined) delete process.env.GROQ_API_KEY;
    else process.env.GROQ_API_KEY = prevGroq;
    await srv.close();
  }
});
