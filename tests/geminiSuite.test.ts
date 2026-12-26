import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import test from 'node:test';
import { WebSocket } from 'ws';
import { createServerApp } from '../server.ts';
import { cosineSimilarity } from '../server/geminiSuite.ts';

async function startSuiteServer() {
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

test('cosineSimilarity computes exact ranking values safely', () => {
  assert.equal(cosineSimilarity([1, 0], [1, 0]), 1);
  assert.equal(cosineSimilarity([1, 0], [0, 1]), 0);
  assert.equal(cosineSimilarity([1, 0], [-1, 0]), -1);
  assert.equal(cosineSimilarity([], []), 0);
  assert.equal(cosineSimilarity([0, 0], [1, 2]), 0);
});

test('Gemini Suite endpoints validate inputs cleanly', async () => {
  const srv = await startSuiteServer();
  try {
    const badDoc = await fetch(`${srv.baseUrl}/api/docs/analyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mimeType: 'text/plain', dataBase64: 'AAAA' }),
    });
    assert.equal(badDoc.status, 400);

    const emptySearch = await fetch(`${srv.baseUrl}/api/search/grounded`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: '   ' }),
    });
    assert.equal(emptySearch.status, 400);

    const emptyEmbed = await fetch(`${srv.baseUrl}/api/embeddings/match`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: { type: 'text', text: 'hello' }, candidates: [] }),
    });
    assert.equal(emptyEmbed.status, 400);

    const badDecision = await fetch(`${srv.baseUrl}/api/decisions/evaluate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ input: 'hello', questions: {} }),
    });
    assert.equal(badDecision.status, 400);
  } finally {
    await srv.close();
  }
});

test('server routes /ws/translate and /ws/transcribe upgrades cleanly when GEMINI_API_KEY is unset', async () => {
  const prevKey = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;
  const srv = await startSuiteServer();
  try {
    for (const path of ['/ws/translate?target=es', '/ws/transcribe?lang=en']) {
      const wsUrl = srv.baseUrl.replace('http://', 'ws://') + path;
      const msg = await new Promise<{ error?: string }>((resolve, reject) => {
        const ws = new WebSocket(wsUrl);
        const timer = setTimeout(() => {
          ws.terminate();
          reject(new Error(`Timeout waiting for ${path}`));
        }, 4000);
        ws.on('message', (data) => {
          clearTimeout(timer);
          resolve(JSON.parse(data.toString()) as { error?: string });
        });
        ws.on('error', (err) => {
          clearTimeout(timer);
          reject(err);
        });
      });
      assert.match(msg.error || '', /Gemini API key is missing|Settings > Secrets/i);
    }
  } finally {
    if (prevKey !== undefined) process.env.GEMINI_API_KEY = prevKey;
    await srv.close();
  }
});
