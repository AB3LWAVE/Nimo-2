import type { Express, Request, Response } from 'express';
import { GoogleGenAI, LiveServerMessage, Modality } from '@google/genai';
import { WebSocket, type WebSocketServer } from 'ws';

const USER_AGENT_HEADERS = { 'User-Agent': 'aistudio-build' };

const ALLOWED_DOC_MIMES = new Map<string, string>([
  ['application/pdf', 'PDF'],
  ['application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'Word (.docx)'],
  ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Excel (.xlsx)'],
  ['application/vnd.openxmlformats-officedocument.presentationml.presentation', 'PowerPoint (.pptx)'],
]);

const ALLOWED_EMBED_IMAGE_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp']);
const ALLOWED_EMBED_AUDIO_MIMES = new Set([
  'audio/mpeg',
  'audio/mp3',
  'audio/wav',
  'audio/webm',
  'audio/ogg',
  'audio/flac',
]);

const ALLOWED_DECISION_KEY = /^[A-Za-z0-9_-]{1,64}$/;
const ALLOWED_LANG_CODE = /^[a-z]{2,3}(?:-[A-Z]{2})?$/;
const VOICE_NAME_PATTERN = /^[A-Za-z0-9_-]{1,40}$/;

const MAX_DOC_BASE64_CHARS = 14_000_000; // ~10 MB raw
const MAX_MEDIA_BASE64_CHARS = 6_000_000; // ~4.5 MB raw per item
const MAX_EMBED_CANDIDATES = 40;
const FILES_API_THRESHOLD_BYTES = 3_500_000;

let sharedAiClient: GoogleGenAI | null = null;
let betaAiClient: GoogleGenAI | null = null;

function hasGeminiKey(): boolean {
  const key = (process.env.GEMINI_API_KEY || '').trim();
  return Boolean(key && key !== 'MY_GEMINI_API_KEY');
}

function getSharedAi(): GoogleGenAI {
  if (!hasGeminiKey()) {
    throw new Error(
      'GEMINI_API_KEY is not configured on the server. Set GEMINI_API_KEY in AI Studio Secrets or .env.'
    );
  }
  if (!sharedAiClient) {
    sharedAiClient = new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      httpOptions: { headers: USER_AGENT_HEADERS },
    });
  }
  return sharedAiClient;
}

export function getBetaAi(): GoogleGenAI {
  if (!hasGeminiKey()) {
    throw new Error(
      'GEMINI_API_KEY is not configured on the server. Set GEMINI_API_KEY in AI Studio Secrets or .env.'
    );
  }
  if (!betaAiClient) {
    betaAiClient = new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      apiVersion: 'v1beta',
      httpOptions: { headers: USER_AGENT_HEADERS },
    });
  }
  return betaAiClient;
}

function stripDataUrlPrefix(input: string): string {
  const trimmed = input.trim();
  const idx = trimmed.indexOf('base64,');
  if (trimmed.startsWith('data:') && idx !== -1) {
    return trimmed.slice(idx + 7).replace(/\s+/g, '');
  }
  return trimmed.replace(/\s+/g, '');
}

function normalizeMime(mime: unknown): string {
  if (typeof mime !== 'string') return '';
  return mime.split(';')[0].trim().toLowerCase();
}

function formatSuiteError(err: unknown, modelLabel: string): { status: number; error: string } {
  const raw = err instanceof Error ? err.message : String(err);
  const lower = raw.toLowerCase();
  if (!hasGeminiKey() || lower.includes('gemini_api_key is not configured')) {
    return {
      status: 503,
      error: 'Gemini API key is missing on the server. Configure GEMINI_API_KEY in Settings > Secrets.',
    };
  }
  if (lower.includes('api_key_invalid') || lower.includes('api key not valid')) {
    return {
      status: 400,
      error: 'The configured Gemini API key is invalid. Check your key in Settings > Secrets.',
    };
  }
  if (lower.includes('permission_denied') || lower.includes('403')) {
    return {
      status: 403,
      error: `Permission denied for ${modelLabel}. Check your API key permissions in Settings > Secrets.`,
    };
  }
  if (lower.includes('resource_exhausted') || lower.includes('429') || lower.includes('quota')) {
    return {
      status: 429,
      error: `Rate limit or quota reached for ${modelLabel}. Please retry shortly or check your API plan in Settings > Secrets.`,
    };
  }
  if (lower.includes('not_found') || lower.includes('404')) {
    return {
      status: 404,
      error: `Model ${modelLabel} returned 404: ${raw}`,
    };
  }
  if (lower.includes('400') || lower.includes('invalid_argument') || lower.includes('safety') || lower.includes('blocked')) {
    return {
      status: 400,
      error: raw,
    };
  }
  return {
    status: 502,
    error: raw || `Request to ${modelLabel} failed.`,
  };
}

export function cosineSimilarity(a: number[], b: number[]): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < len; i++) {
    const x = a[i];
    const y = b[i];
    dot += x * y;
    normA += x * x;
    normB += y * y;
  }
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

function getClientIp(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  const raw = Array.isArray(forwarded)
    ? forwarded[0]
    : typeof forwarded === 'string'
      ? forwarded.split(',')[0].trim()
      : req.socket.remoteAddress || 'unknown';
  return raw || 'unknown';
}

function getUpgradeIp(headers: Record<string, string | string[] | undefined>, fallback?: string): string {
  const forwarded = headers['x-forwarded-for'];
  const raw = Array.isArray(forwarded)
    ? forwarded[0]
    : typeof forwarded === 'string'
      ? forwarded.split(',')[0].trim()
      : fallback || 'unknown';
  return raw || 'unknown';
}

type EmbedInputItem = {
  type: 'text' | 'image' | 'audio';
  text?: string;
  data?: string;
  mimeType?: string;
};

function parseEmbedInputItem(raw: unknown): { ok: true; value: EmbedInputItem } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, error: 'Each embedding item must be an object.' };
  }
  const obj = raw as Record<string, unknown>;
  const type = obj.type;
  if (type === 'text') {
    const text = typeof obj.text === 'string' ? obj.text.trim() : '';
    if (!text) return { ok: false, error: 'Text item cannot be empty.' };
    if (text.length > 8000) return { ok: false, error: 'Text item exceeds 8,000 characters.' };
    return { ok: true, value: { type: 'text', text } };
  }
  if (type === 'image') {
    const mime = normalizeMime(obj.mimeType);
    if (!ALLOWED_EMBED_IMAGE_MIMES.has(mime)) {
      return { ok: false, error: 'Supported embedding image types: PNG, JPEG, WebP.' };
    }
    const data = typeof obj.data === 'string' ? stripDataUrlPrefix(obj.data) : '';
    if (!data || data.length > MAX_MEDIA_BASE64_CHARS) {
      return { ok: false, error: 'Image data is missing or exceeds 4.5 MB limit.' };
    }
    return { ok: true, value: { type: 'image', data, mimeType: mime } };
  }
  if (type === 'audio') {
    const rawMime = normalizeMime(obj.mimeType);
    const mime = rawMime === 'audio/mp3' ? 'audio/mpeg' : rawMime;
    if (!ALLOWED_EMBED_AUDIO_MIMES.has(mime)) {
      return { ok: false, error: 'Supported embedding audio types: MP3, WAV, WebM, OGG, FLAC.' };
    }
    const data = typeof obj.data === 'string' ? stripDataUrlPrefix(obj.data) : '';
    if (!data || data.length > MAX_MEDIA_BASE64_CHARS) {
      return { ok: false, error: 'Audio data is missing or exceeds 4.5 MB limit.' };
    }
    return { ok: true, value: { type: 'audio', data, mimeType: mime } };
  }
  return { ok: false, error: 'Unsupported embedding item type. Use "text", "image", or "audio".' };
}

function toEmbedContentArg(item: EmbedInputItem) {
  if (item.type === 'text') return item.text!;
  return {
    inlineData: {
      data: item.data!,
      mimeType: item.mimeType!,
    },
  };
}

export function registerGeminiSuiteRoutes(app: Express): void {
  // 1. Analyze Docs & Files (gemini-helium via Interactions API + Files API for large docs)
  app.post('/api/docs/analyze', async (req: Request, res: Response) => {
    const body = req.body as Record<string, unknown>;
    if (!body || typeof body !== 'object') {
      res.status(400).json({ error: 'Invalid request body.' });
      return;
    }

    const mimeType = normalizeMime(body.mimeType);
    const fileLabel = ALLOWED_DOC_MIMES.get(mimeType);
    if (!fileLabel) {
      res.status(400).json({
        error: 'Unsupported document format. Upload PDF (.pdf), Word (.docx), Excel (.xlsx), or PowerPoint (.pptx).',
      });
      return;
    }

    const rawBase64 = typeof body.dataBase64 === 'string' ? stripDataUrlPrefix(body.dataBase64) : '';
    if (!rawBase64) {
      res.status(400).json({ error: 'Document data is required.' });
      return;
    }
    if (rawBase64.length > MAX_DOC_BASE64_CHARS) {
      res.status(400).json({ error: 'Document exceeds the 10 MB upload limit.' });
      return;
    }

    const fileName =
      typeof body.fileName === 'string' ? body.fileName.trim().slice(0, 160) : 'document';
    const task =
      body.task === 'summary' || body.task === 'extract' || body.task === 'qa'
        ? body.task
        : 'summary';
    const question =
      typeof body.question === 'string' ? body.question.trim().slice(0, 4000) : '';

    if (task === 'qa' && !question) {
      res.status(400).json({ error: 'Provide a question to ask about the uploaded document.' });
      return;
    }

    const taskPrompt =
      task === 'extract'
        ? `Extract the key structured data, entities, tables, numbers, dates, and action items from this ${fileLabel} file ("${fileName}") as clean Markdown with structured tables where helpful.${question ? `\nFocus specifically on: ${question}` : ''}`
        : task === 'qa'
          ? `Answer the following question strictly grounded in the uploaded ${fileLabel} file ("${fileName}"). Cite page/section/sheet references when visible and state clearly if the document does not contain the answer.\n\nQuestion: ${question}`
          : `Summarize this ${fileLabel} file ("${fileName}") clearly: provide an executive summary, key points, critical figures/dates, and notable takeaways.${question ? `\nAdditional instructions: ${question}` : ''}`;

    try {
      const ai = getSharedAi();
      const buffer = Buffer.from(rawBase64, 'base64');
      let docBlock:
        | { type: 'document'; mime_type: string; data: string }
        | { type: 'document'; mime_type: string; uri: string };

      let usedFilesApi = false;
      if (buffer.byteLength > FILES_API_THRESHOLD_BYTES) {
        const uploaded = await ai.files.upload({
          file: new Blob([new Uint8Array(buffer)], { type: mimeType }),
          config: { mimeType },
        });
        if (!uploaded.uri) {
          throw new Error('Files API upload succeeded without returning a URI.');
        }
        docBlock = {
          type: 'document',
          mime_type: mimeType,
          uri: uploaded.uri,
        };
        usedFilesApi = true;
      } else {
        docBlock = {
          type: 'document',
          mime_type: mimeType,
          data: rawBase64,
        };
      }

      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input: [
          docBlock,
          { type: 'text', text: taskPrompt },
        ],
        system_instruction:
          'You are NIMO 2.0 Document Analyst. Answer faithfully from the provided file using crisp Markdown formatting. Do not invent facts outside the document.',
        store: false,
      });

      res.json({
        analysis: (interaction.output_text ?? '').trim() || 'No analysis text was returned.',
        modelUsed: 'gemini-helium',
        fileType: fileLabel,
        fileName,
        usedFilesApi,
        ipHint: undefined,
      });
      void getClientIp(req);
    } catch (err) {
      const formatted = formatSuiteError(err, 'gemini-helium');
      res.status(formatted.status).json(formatted);
    }
  });

  // 2. Google Search Grounding (gemini-helium + google_search tool)
  app.post('/api/search/grounded', async (req: Request, res: Response) => {
    const body = req.body as Record<string, unknown>;
    if (!body || typeof body !== 'object') {
      res.status(400).json({ error: 'Invalid request body.' });
      return;
    }

    const query = typeof body.query === 'string' ? body.query.trim() : '';
    if (!query) {
      res.status(400).json({ error: 'Search query is required.' });
      return;
    }
    if (query.length > 4000) {
      res.status(400).json({ error: 'Search query exceeds 4,000 characters.' });
      return;
    }

    try {
      const ai = getSharedAi();
      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input: query,
        system_instruction:
          'Provide an accurate, up-to-date answer grounded in Google Search results. Use concise Markdown with clear structure.',
        tools: [{ type: 'google_search' }],
        store: false,
      });

      const sourcesByUrl = new Map<string, { url: string; title?: string }>();
      for (const step of interaction.steps ?? []) {
        if (step.type === 'model_output') {
          for (const block of step.content ?? []) {
            if (block.type === 'text') {
              for (const ann of block.annotations ?? []) {
                if (ann.type === 'url_citation' && ann.url && !sourcesByUrl.has(ann.url)) {
                  sourcesByUrl.set(ann.url, {
                    url: ann.url,
                    title: ann.title || undefined,
                  });
                }
              }
            }
          }
        }
      }

      res.json({
        answer: (interaction.output_text ?? '').trim() || 'No grounded answer returned.',
        sources: Array.from(sourcesByUrl.values()),
        modelUsed: 'gemini-helium',
      });
    } catch (err) {
      const formatted = formatSuiteError(err, 'gemini-helium');
      res.status(formatted.status).json(formatted);
    }
  });

  // 3. Semantic & Multimodal Search & Match (gemini-embedding-2)
  app.post('/api/embeddings/match', async (req: Request, res: Response) => {
    const body = req.body as Record<string, unknown>;
    if (!body || typeof body !== 'object') {
      res.status(400).json({ error: 'Invalid request body.' });
      return;
    }

    const queryParsed = parseEmbedInputItem(body.query);
    if (!queryParsed.ok) {
      res.status(400).json({ error: `Query error: ${queryParsed.error}` });
      return;
    }

    const rawCandidates = Array.isArray(body.candidates) ? body.candidates : [];
    if (rawCandidates.length === 0) {
      res.status(400).json({ error: 'Provide at least one candidate item to compare against.' });
      return;
    }
    if (rawCandidates.length > MAX_EMBED_CANDIDATES) {
      res.status(400).json({ error: `Maximum ${MAX_EMBED_CANDIDATES} candidates per request.` });
      return;
    }

    const candidates: Array<{ id: string; label: string; item: EmbedInputItem }> = [];
    for (let i = 0; i < rawCandidates.length; i++) {
      const c = rawCandidates[i] as Record<string, unknown>;
      const parsed = parseEmbedInputItem(c);
      if (!parsed.ok) {
        res.status(400).json({ error: `Candidate #${i + 1}: ${parsed.error}` });
        return;
      }
      candidates.push({
        id: typeof c.id === 'string' && c.id.trim() ? c.id.trim().slice(0, 80) : `cand_${i + 1}`,
        label:
          typeof c.label === 'string' && c.label.trim()
            ? c.label.trim().slice(0, 140)
            : parsed.value.type === 'text'
              ? (parsed.value.text || '').slice(0, 100)
              : `${parsed.value.type.toUpperCase()} item #${i + 1}`,
        item: parsed.value,
      });
    }

    try {
      const ai = getSharedAi();
      const contents = [
        toEmbedContentArg(queryParsed.value),
        ...candidates.map((c) => toEmbedContentArg(c.item)),
      ];

      const embedResult = await ai.models.embedContent({
        model: 'gemini-embedding-2',
        contents,
      });

      const embeddings = embedResult.embeddings ?? [];
      if (embeddings.length < 1 + candidates.length) {
        throw new Error('Embedding response returned fewer vectors than requested.');
      }

      const queryVec = embeddings[0]?.values ?? [];
      const matches = candidates
        .map((cand, idx) => {
          const vec = embeddings[idx + 1]?.values ?? [];
          const score = cosineSimilarity(queryVec, vec);
          return {
            id: cand.id,
            label: cand.label,
            type: cand.item.type,
            preview: cand.item.type === 'text' ? cand.item.text : undefined,
            similarity: Number(score.toFixed(4)),
            percentage: Math.round(Math.max(0, Math.min(1, (score + 1) / 2)) * 100),
          };
        })
        .sort((a, b) => b.similarity - a.similarity);

      res.json({
        modelUsed: 'gemini-embedding-2',
        dimensions: queryVec.length,
        matches,
      });
    } catch (err) {
      const formatted = formatSuiteError(err, 'gemini-embedding-2');
      res.status(formatted.status).json(formatted);
    }
  });

  // 4. Sort, Score & Decide (gemini-decision-2 via Decisions API on v1beta)
  app.post('/api/decisions/evaluate', async (req: Request, res: Response) => {
    const body = req.body as Record<string, unknown>;
    if (!body || typeof body !== 'object') {
      res.status(400).json({ error: 'Invalid request body.' });
      return;
    }

    const rawInputText = typeof body.input === 'string' ? body.input.trim() : '';
    if (!rawInputText) {
      res.status(400).json({ error: 'Input text to evaluate is required.' });
      return;
    }
    if (rawInputText.length > 50_000) {
      res.status(400).json({ error: 'Input text exceeds 50,000 characters.' });
      return;
    }

    const rawQuestions = body.questions;
    if (!rawQuestions || typeof rawQuestions !== 'object' || Array.isArray(rawQuestions)) {
      res.status(400).json({ error: 'Provide a valid questions map.' });
      return;
    }

    const entries = Object.entries(rawQuestions as Record<string, unknown>);
    if (entries.length === 0 || entries.length > 25) {
      res.status(400).json({ error: 'Provide between 1 and 25 decision questions.' });
      return;
    }

    const sanitizedQuestions: Record<string, unknown> = {};
    for (const [key, qVal] of entries) {
      if (!ALLOWED_DECISION_KEY.test(key)) {
        res.status(400).json({ error: `Invalid question key "${key}". Use letters, numbers, _ or -.` });
        return;
      }
      if (!qVal || typeof qVal !== 'object') {
        res.status(400).json({ error: `Question "${key}" must be an object.` });
        return;
      }
      const q = qVal as Record<string, unknown>;
      const instructions = typeof q.instructions === 'string' ? q.instructions.trim() : '';
      if (!instructions) {
        res.status(400).json({ error: `Question "${key}" requires non-empty instructions.` });
        return;
      }

      if (q.type === 'noul') {
        const out: Record<string, unknown> = { type: 'noul', instructions: instructions.slice(0, 1000) };
        if (q.criteria && typeof q.criteria === 'object' && !Array.isArray(q.criteria)) {
          const c = q.criteria as Record<string, unknown>;
          const trueDesc = typeof c.true_description === 'string' ? c.true_description.trim().slice(0, 400) : '';
          const falseDesc = typeof c.false_description === 'string' ? c.false_description.trim().slice(0, 400) : '';
          if (trueDesc || falseDesc) {
            out.criteria = {
              ...(trueDesc ? { true_description: trueDesc } : {}),
              ...(falseDesc ? { false_description: falseDesc } : {}),
            };
          }
        }
        sanitizedQuestions[key] = out;
      } else if (q.type === 'choice') {
        if (!q.criteria || typeof q.criteria !== 'object' || Array.isArray(q.criteria)) {
          res.status(400).json({ error: `Choice question "${key}" requires an object mapping options to descriptions.` });
          return;
        }
        const optEntries = Object.entries(q.criteria as Record<string, unknown>);
        if (optEntries.length < 2 || optEntries.length > 30) {
          res.status(400).json({ error: `Choice question "${key}" requires 2 to 30 options.` });
          return;
        }
        const criteria: Record<string, string> = {};
        for (const [optKey, optDesc] of optEntries) {
          const cleanKey = optKey.trim().slice(0, 64);
          if (!cleanKey) continue;
          criteria[cleanKey] = typeof optDesc === 'string' ? optDesc.trim().slice(0, 300) : '';
        }
        if (Object.keys(criteria).length < 2) {
          res.status(400).json({ error: `Choice question "${key}" requires at least 2 valid options.` });
          return;
        }
        sanitizedQuestions[key] = { type: 'choice', instructions: instructions.slice(0, 1000), criteria };
      } else if (q.type === 'score') {
        if (!Array.isArray(q.criteria) || q.criteria.length < 2 || q.criteria.length > 10) {
          res.status(400).json({ error: `Score question "${key}" requires an array of 2 to 10 rubric levels.` });
          return;
        }
        const criteria = q.criteria
          .map((item) => (typeof item === 'string' ? item.trim().slice(0, 300) : ''))
          .filter(Boolean);
        if (criteria.length < 2) {
          res.status(400).json({ error: `Score question "${key}" requires at least 2 non-empty rubric levels.` });
          return;
        }
        sanitizedQuestions[key] = { type: 'score', instructions: instructions.slice(0, 1000), criteria };
      } else {
        res.status(400).json({ error: `Unsupported question type for "${key}". Use "noul", "choice", or "score".` });
        return;
      }
    }

    try {
      const decisionsAi = getBetaAi();
      const result = await decisionsAi.decisions.create({
        model: 'gemini-decision-2',
        input: rawInputText,
        questions: sanitizedQuestions as Parameters<typeof decisionsAi.decisions.create>[0]['questions'],
      });

      if (!result.answers) {
        res.status(400).json({
          error: 'Input could not be evaluated by gemini-decision-2.',
          promptFeedback: (result as { prompt_feedback?: unknown }).prompt_feedback ?? null,
        });
        return;
      }

      res.json({
        modelUsed: 'gemini-decision-2',
        answers: result.answers,
        usage: (result as { usage?: unknown }).usage ?? null,
      });
    } catch (err) {
      const formatted = formatSuiteError(err, 'gemini-decision-2');
      res.status(formatted.status).json(formatted);
    }
  });
}

export function attachLiveTranslateHandlers(
  wss: WebSocketServer,
  maxGlobal: number,
  maxPerIp: number
): void {
  const counts = new Map<string, number>();

  wss.on('connection', async (clientWs: WebSocket, req) => {
    const ip = getUpgradeIp(req.headers, req.socket.remoteAddress);
    const current = counts.get(ip) || 0;
    if (wss.clients.size > maxGlobal || current >= maxPerIp) {
      if (clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(JSON.stringify({ error: 'Too many concurrent translation sessions.' }));
        clientWs.close(1013, 'Capacity limit');
      }
      return;
    }
    counts.set(ip, current + 1);

    const url = new URL(req.url || '/ws/translate', 'http://localhost');
    const rawTarget = (url.searchParams.get('target') || 'es').trim();
    const targetLanguageCode = ALLOWED_LANG_CODE.test(rawTarget) ? rawTarget : 'es';
    const rawVoice = (url.searchParams.get('voice') || '').trim();
    const voiceName = VOICE_NAME_PATTERN.test(rawVoice) ? rawVoice : '';

    let session: Awaited<ReturnType<GoogleGenAI['live']['connect']>> | null = null;
    let closed = false;
    let alive = true;

    const cleanup = () => {
      if (closed) return;
      closed = true;
      clearInterval(ping);
      const n = counts.get(ip) || 0;
      if (n <= 1) counts.delete(ip);
      else counts.set(ip, n - 1);
      try {
        session?.close();
      } catch {
        // Ignore
      }
      session = null;
    };

    const ping = setInterval(() => {
      if (clientWs.readyState !== WebSocket.OPEN) {
        cleanup();
        return;
      }
      if (!alive) {
        clientWs.terminate();
        cleanup();
        return;
      }
      alive = false;
      clientWs.ping();
    }, 25_000);

    clientWs.on('pong', () => {
      alive = true;
    });
    clientWs.on('close', cleanup);

    clientWs.on('message', (raw) => {
      if (!session || closed) return;
      try {
        const parsed = JSON.parse(raw.toString()) as { audio?: string };
        if (typeof parsed.audio === 'string' && parsed.audio.length > 0 && parsed.audio.length <= 200_000) {
          session.sendRealtimeInput({
            audio: { data: parsed.audio, mimeType: 'audio/pcm;rate=16000' },
          });
        }
      } catch {
        // Ignore malformed frame
      }
    });

    try {
      const config: Record<string, unknown> = {
        responseModalities: [Modality.AUDIO],
        inputAudioTranscription: {},
        outputAudioTranscription: {},
        translationConfig: {
          targetLanguageCode,
          echoTargetLanguage: false,
        },
      };
      if (voiceName) {
        config.speechConfig = {
          voiceConfig: { prebuiltVoiceConfig: { voiceName } },
        };
      }

      const connected = await getBetaAi().live.connect({
        model: 'gemini-4-live-translate',
        config: config as Parameters<GoogleGenAI['live']['connect']>[0]['config'],
        callbacks: {
          onopen: () => {
            if (!closed && clientWs.readyState === WebSocket.OPEN) {
              clientWs.send(JSON.stringify({ ready: true, targetLanguageCode }));
            }
          },
          onmessage: (message: LiveServerMessage) => {
            if (closed || clientWs.readyState !== WebSocket.OPEN) return;
            const content = message.serverContent;
            if (content?.inputTranscription?.text) {
              clientWs.send(JSON.stringify({ inputTranscript: content.inputTranscription.text }));
            }
            if (content?.outputTranscription?.text) {
              clientWs.send(JSON.stringify({ outputTranscript: content.outputTranscription.text }));
            }
            for (const part of content?.modelTurn?.parts ?? []) {
              if (part.inlineData?.data) {
                clientWs.send(JSON.stringify({ audio: part.inlineData.data }));
              }
            }
          },
          onerror: (err: unknown) => {
            if (!closed && clientWs.readyState === WebSocket.OPEN) {
              const formatted = formatSuiteError(err, 'gemini-4-live-translate');
              clientWs.send(JSON.stringify({ error: formatted.error }));
            }
          },
          onclose: () => {
            if (!closed && clientWs.readyState === WebSocket.OPEN) {
              clientWs.close();
            }
            cleanup();
          },
        },
      });

      if (closed) {
        try {
          connected.close();
        } catch {
          // Ignore
        }
        return;
      }
      session = connected;
    } catch (err) {
      if (!closed && clientWs.readyState === WebSocket.OPEN) {
        const formatted = formatSuiteError(err, 'gemini-4-live-translate');
        clientWs.send(JSON.stringify({ error: formatted.error }));
        clientWs.close();
      }
      cleanup();
    }
  });
}

export function attachLiveTranscribeHandlers(
  wss: WebSocketServer,
  maxGlobal: number,
  maxPerIp: number
): void {
  const counts = new Map<string, number>();

  wss.on('connection', async (clientWs: WebSocket, req) => {
    const ip = getUpgradeIp(req.headers, req.socket.remoteAddress);
    const current = counts.get(ip) || 0;
    if (wss.clients.size > maxGlobal || current >= maxPerIp) {
      if (clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(JSON.stringify({ error: 'Too many concurrent live transcription sessions.' }));
        clientWs.close(1013, 'Capacity limit');
      }
      return;
    }
    counts.set(ip, current + 1);

    const url = new URL(req.url || '/ws/transcribe', 'http://localhost');
    const rawLang = (url.searchParams.get('lang') || '').trim();
    const languageCodes = rawLang && ALLOWED_LANG_CODE.test(rawLang) ? [rawLang] : [];

    let session: Awaited<ReturnType<GoogleGenAI['live']['connect']>> | null = null;
    let closed = false;
    let alive = true;

    const cleanup = () => {
      if (closed) return;
      closed = true;
      clearInterval(ping);
      const n = counts.get(ip) || 0;
      if (n <= 1) counts.delete(ip);
      else counts.set(ip, n - 1);
      try {
        session?.close();
      } catch {
        // Ignore
      }
      session = null;
    };

    const ping = setInterval(() => {
      if (clientWs.readyState !== WebSocket.OPEN) {
        cleanup();
        return;
      }
      if (!alive) {
        clientWs.terminate();
        cleanup();
        return;
      }
      alive = false;
      clientWs.ping();
    }, 25_000);

    clientWs.on('pong', () => {
      alive = true;
    });
    clientWs.on('close', cleanup);

    clientWs.on('message', (raw) => {
      if (!session || closed) return;
      try {
        const parsed = JSON.parse(raw.toString()) as { audio?: string };
        if (typeof parsed.audio === 'string' && parsed.audio.length > 0 && parsed.audio.length <= 200_000) {
          session.sendRealtimeInput({
            audio: { data: parsed.audio, mimeType: 'audio/pcm;rate=16000' },
          });
        }
      } catch {
        // Ignore malformed frame
      }
    });

    try {
      const connected = await getBetaAi().live.connect({
        model: 'gemini-3.5-transcribe-live',
        config: {
          responseModalities: [Modality.TEXT],
          inputAudioTranscription: {
            languageCodes,
          },
        },
        callbacks: {
          onopen: () => {
            if (!closed && clientWs.readyState === WebSocket.OPEN) {
              clientWs.send(JSON.stringify({ ready: true }));
            }
          },
          onmessage: (message: LiveServerMessage) => {
            if (closed || clientWs.readyState !== WebSocket.OPEN) return;
            const content = message.serverContent;
            if (content?.interimInputTranscription?.text) {
              clientWs.send(
                JSON.stringify({ interimTranscript: content.interimInputTranscription.text })
              );
            }
            if (content?.inputTranscription?.text) {
              clientWs.send(
                JSON.stringify({ transcript: content.inputTranscription.text })
              );
            }
          },
          onerror: (err: unknown) => {
            if (!closed && clientWs.readyState === WebSocket.OPEN) {
              const formatted = formatSuiteError(err, 'gemini-3.5-transcribe-live');
              clientWs.send(JSON.stringify({ error: formatted.error }));
            }
          },
          onclose: () => {
            if (!closed && clientWs.readyState === WebSocket.OPEN) {
              clientWs.close();
            }
            cleanup();
          },
        },
      });

      if (closed) {
        try {
          connected.close();
        } catch {
          // Ignore
        }
        return;
      }
      session = connected;
    } catch (err) {
      if (!closed && clientWs.readyState === WebSocket.OPEN) {
        const formatted = formatSuiteError(err, 'gemini-3.5-transcribe-live');
        clientWs.send(JSON.stringify({ error: formatted.error }));
        clientWs.close();
      }
      cleanup();
    }
  });
}
