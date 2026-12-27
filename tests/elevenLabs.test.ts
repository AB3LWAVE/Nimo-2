import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import test from 'node:test';
import { createServerApp } from '../server.ts';
import { isValidElevenLabsVoiceId } from '../server/elevenLabs.ts';
import { isAllowedSecretEnvVar } from '../server/providers.ts';

async function startTestServer() {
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

test('ElevenLabs voiceId validation and secret env allowlist work strictly', () => {
  assert.equal(isValidElevenLabsVoiceId('EXAVITQu4vr4xnSDxMaL'), true);
  assert.equal(isValidElevenLabsVoiceId('../voices'), false);
  assert.equal(isValidElevenLabsVoiceId('short'), false);
  assert.equal(isValidElevenLabsVoiceId('id?query=123456'), false);
  assert.equal(isAllowedSecretEnvVar('ELEVENLABS_API_KEY'), true);
});

test('ElevenLabs routes report unconfigured status cleanly and validate TTS inputs', async () => {
  const prevKey = process.env.ELEVENLABS_API_KEY;
  delete process.env.ELEVENLABS_API_KEY;
  const srv = await startTestServer();
  try {
    const statusRes = await fetch(`${srv.baseUrl}/api/audio/elevenlabs/status`);
    assert.equal(statusRes.status, 200);
    assert.deepEqual(await statusRes.json(), { configured: false });

    const voicesRes = await fetch(`${srv.baseUrl}/api/audio/elevenlabs/voices`);
    assert.equal(voicesRes.status, 503);

    const badVoiceRes = await fetch(`${srv.baseUrl}/api/audio/elevenlabs/tts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: 'Hello', voiceId: '../../etc/passwd' }),
    });
    assert.equal(badVoiceRes.status, 400);

    const badModelRes = await fetch(`${srv.baseUrl}/api/audio/elevenlabs/tts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text: 'Hello',
        voiceId: 'EXAVITQu4vr4xnSDxMaL',
        modelId: 'unknown_model',
      }),
    });
    assert.equal(badModelRes.status, 400);

    const unconfiguredTtsRes = await fetch(`${srv.baseUrl}/api/audio/elevenlabs/tts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text: 'Hello world',
        voiceId: 'EXAVITQu4vr4xnSDxMaL',
      }),
    });
    assert.equal(unconfiguredTtsRes.status, 503);
  } finally {
    if (prevKey !== undefined) process.env.ELEVENLABS_API_KEY = prevKey;
    await srv.close();
  }
});
