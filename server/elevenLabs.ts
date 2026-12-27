import type { Express, Request, Response } from 'express';

const ELEVENLABS_API_BASE = 'https://api.elevenlabs.io/v1';
const VOICE_ID_PATTERN = /^[A-Za-z0-9]{10,40}$/;
const MAX_TTS_TEXT_LENGTH = 4000;
const MAX_AUDIO_BYTES = 10 * 1024 * 1024;
const REQUEST_TIMEOUT_MS = 25_000;

export const ALLOWED_ELEVENLABS_MODELS = [
  'eleven_multilingual_v2',
  'eleven_flash_v2_5',
  'eleven_turbo_v2_5',
] as const;

export type ElevenLabsModelId = (typeof ALLOWED_ELEVENLABS_MODELS)[number];

const ALLOWED_MODEL_SET = new Set<string>(ALLOWED_ELEVENLABS_MODELS);

function getElevenLabsApiKey(): string | null {
  const key = (process.env.ELEVENLABS_API_KEY || '').trim();
  return key.length > 0 ? key : null;
}

export function isValidElevenLabsVoiceId(value: string): boolean {
  return VOICE_ID_PATTERN.test(value);
}

function sanitizeHttpsUrl(raw: unknown): string | null {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' ? parsed.toString() : null;
  } catch {
    return null;
  }
}

function mapElevenLabsStatusError(status: number): { status: number; error: string } {
  if (status === 401 || status === 403) {
    return {
      status: 401,
      error:
        'ElevenLabs rejected the API key. Check that ELEVENLABS_API_KEY is valid and has voice/speech permissions.',
    };
  }
  if (status === 404) {
    return { status: 404, error: 'Selected ElevenLabs voice was not found.' };
  }
  if (status === 429) {
    return {
      status: 429,
      error: 'ElevenLabs rate limit or character quota reached. Please try again later.',
    };
  }
  if (status >= 400 && status < 500) {
    return { status: 400, error: 'ElevenLabs rejected the speech synthesis request.' };
  }
  return { status: 502, error: 'ElevenLabs speech service is temporarily unavailable.' };
}

function requireApiKey(res: Response): string | null {
  const apiKey = getElevenLabsApiKey();
  if (!apiKey) {
    res.status(503).json({
      error:
        'ELEVENLABS_API_KEY is not configured on the server. Add it in Settings > Secrets or your server .env file.',
      errorCode: 'elevenlabs_not_configured',
    });
    return null;
  }
  return apiKey;
}

export function registerElevenLabsRoutes(app: Express): void {
  // Returns configuration state only; never exposes the key or any prefix.
  app.get('/api/audio/elevenlabs/status', (_req: Request, res: Response) => {
    res.json({ configured: getElevenLabsApiKey() !== null });
  });

  app.get('/api/audio/elevenlabs/voices', async (_req: Request, res: Response) => {
    const apiKey = requireApiKey(res);
    if (!apiKey) return;

    try {
      const upstream = await fetch(`${ELEVENLABS_API_BASE}/voices`, {
        method: 'GET',
        headers: {
          'xi-api-key': apiKey,
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });

      if (!upstream.ok) {
        const mapped = mapElevenLabsStatusError(upstream.status);
        res.status(mapped.status).json({ error: mapped.error });
        return;
      }

      const payload = (await upstream.json()) as {
        voices?: Array<{
          voice_id?: unknown;
          name?: unknown;
          category?: unknown;
          labels?: Record<string, unknown>;
          preview_url?: unknown;
        }>;
      };

      const rawVoices = Array.isArray(payload.voices) ? payload.voices : [];
      const voices = rawVoices
        .flatMap((v) => {
          if (
            typeof v?.voice_id !== 'string' ||
            !isValidElevenLabsVoiceId(v.voice_id) ||
            typeof v?.name !== 'string' ||
            v.name.trim().length === 0
          ) {
            return [];
          }
          return [
            {
              id: v.voice_id,
              name: v.name.trim().slice(0, 120),
              category:
                typeof v.category === 'string' ? v.category.trim().slice(0, 40) : 'premade',
              accent:
                typeof v.labels?.accent === 'string' ? v.labels.accent.trim().slice(0, 40) : '',
              gender:
                typeof v.labels?.gender === 'string' ? v.labels.gender.trim().slice(0, 40) : '',
              previewUrl: sanitizeHttpsUrl(v.preview_url),
            },
          ];
        })
        .slice(0, 100);

      res.json({ voices });
    } catch (err) {
      if (err instanceof Error && err.name === 'TimeoutError') {
        res.status(504).json({ error: 'ElevenLabs voice lookup timed out.' });
        return;
      }
      res.status(502).json({ error: 'Failed to reach ElevenLabs voice service.' });
    }
  });

  app.post('/api/audio/elevenlabs/tts', async (req: Request, res: Response) => {
    const body = req.body as Record<string, unknown>;
    if (!body || typeof body !== 'object') {
      res.status(400).json({ error: 'Invalid request body.' });
      return;
    }

    const text = typeof body.text === 'string' ? body.text.trim() : '';
    if (!text) {
      res.status(400).json({ error: 'Text is required for speech synthesis.' });
      return;
    }
    if (text.length > MAX_TTS_TEXT_LENGTH) {
      res.status(400).json({ error: `Text exceeds the ${MAX_TTS_TEXT_LENGTH}-character limit.` });
      return;
    }

    const voiceId = typeof body.voiceId === 'string' ? body.voiceId.trim() : '';
    if (!isValidElevenLabsVoiceId(voiceId)) {
      res.status(400).json({ error: 'A valid ElevenLabs voiceId is required.' });
      return;
    }

    const modelId =
      typeof body.modelId === 'string' && body.modelId.trim()
        ? body.modelId.trim()
        : 'eleven_multilingual_v2';
    if (!ALLOWED_MODEL_SET.has(modelId)) {
      res.status(400).json({ error: 'Unsupported ElevenLabs modelId.' });
      return;
    }

    const stability =
      body.stability === undefined ? 0.5 : Number(body.stability);
    const similarityBoost =
      body.similarityBoost === undefined ? 0.75 : Number(body.similarityBoost);
    if (
      !Number.isFinite(stability) ||
      stability < 0 ||
      stability > 1 ||
      !Number.isFinite(similarityBoost) ||
      similarityBoost < 0 ||
      similarityBoost > 1
    ) {
      res.status(400).json({ error: 'Voice settings must be numbers between 0 and 1.' });
      return;
    }

    const apiKey = requireApiKey(res);
    if (!apiKey) return;

    try {
      const url = `${ELEVENLABS_API_BASE}/text-to-speech/${encodeURIComponent(voiceId)}`;
      const upstream = await fetch(url, {
        method: 'POST',
        headers: {
          'xi-api-key': apiKey,
          'Content-Type': 'application/json',
          Accept: 'audio/mpeg',
        },
        body: JSON.stringify({
          text,
          model_id: modelId,
          voice_settings: {
            stability,
            similarity_boost: similarityBoost,
          },
        }),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });

      if (!upstream.ok) {
        const mapped = mapElevenLabsStatusError(upstream.status);
        res.status(mapped.status).json({ error: mapped.error });
        return;
      }

      const contentLength = Number(upstream.headers.get('content-length') || 0);
      if (contentLength > MAX_AUDIO_BYTES) {
        res.status(502).json({ error: 'Generated audio exceeded the maximum allowed size.' });
        return;
      }

      const buffer = Buffer.from(await upstream.arrayBuffer());
      if (buffer.byteLength === 0) {
        res.status(502).json({ error: 'ElevenLabs returned an empty audio stream.' });
        return;
      }
      if (buffer.byteLength > MAX_AUDIO_BYTES) {
        res.status(502).json({ error: 'Generated audio exceeded the maximum allowed size.' });
        return;
      }

      res.json({
        audioBase64: buffer.toString('base64'),
        mimeType: 'audio/mpeg',
        modelUsed: modelId,
        voiceId,
      });
    } catch (err) {
      if (err instanceof Error && err.name === 'TimeoutError') {
        res.status(504).json({ error: 'ElevenLabs speech synthesis timed out.' });
        return;
      }
      res.status(502).json({ error: 'Failed to reach ElevenLabs speech service.' });
    }
  });
}
