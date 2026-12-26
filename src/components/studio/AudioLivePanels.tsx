import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  Copy,
  Languages,
  Loader2,
  Mic,
  Square,
  Upload,
} from 'lucide-react';
import {
  checkAudioSupport,
  float32ToPcm16Base64,
  mapMicrophoneError,
  pcm24kBase64ToAudioBuffer,
} from '../../utils/audio';

const TRANSLATE_LANGUAGES = [
  { code: 'es', label: 'Spanish' },
  { code: 'fr', label: 'French' },
  { code: 'de', label: 'German' },
  { code: 'it', label: 'Italian' },
  { code: 'pt', label: 'Portuguese' },
  { code: 'ja', label: 'Japanese' },
  { code: 'zh', label: 'Mandarin Chinese' },
  { code: 'ko', label: 'Korean' },
  { code: 'ar', label: 'Arabic' },
  { code: 'hi', label: 'Hindi' },
  { code: 'ru', label: 'Russian' },
  { code: 'am', label: 'Amharic' },
  { code: 'ti', label: 'Tigrinya' },
];

const VOICE_PRESETS = [
  { value: '', label: 'Mirror Speaker Voice' },
  { value: 'Kore', label: 'Kore' },
  { value: 'Puck', label: 'Puck' },
  { value: 'Zephyr', label: 'Zephyr' },
  { value: 'Charon', label: 'Charon' },
  { value: 'Fenrir', label: 'Fenrir' },
];

function buildWsUrl(path: string, params: Record<string, string>): string {
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const qs = new URLSearchParams(params).toString();
  return `${proto}//${window.location.host}${path}${qs ? `?${qs}` : ''}`;
}

export function TranscribePanel() {
  const [mode, setMode] = useState<'live' | 'file'>('live');
  const [langCode, setLangCode] = useState('');
  const [status, setStatus] = useState<'idle' | 'connecting' | 'recording' | 'error'>('idle');
  const [error, setError] = useState<string | null>(null);
  const [finalLines, setFinalLines] = useState<string[]>([]);
  const [interimText, setInterimText] = useState('');
  const [fileLoading, setFileLoading] = useState(false);
  const [fileTranscript, setFileTranscript] = useState<{ text: string; modelUsed: string } | null>(null);
  const [copied, setCopied] = useState(false);

  const wsRef = useRef<WebSocket | null>(null);
  const ctxRef = useRef<AudioContext | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const procRef = useRef<ScriptProcessorNode | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const stopLive = () => {
    try {
      wsRef.current?.close();
    } catch {
      // Ignore
    }
    wsRef.current = null;
    if (procRef.current) {
      procRef.current.disconnect();
      procRef.current.onaudioprocess = null;
      procRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (ctxRef.current) {
      ctxRef.current.close().catch(() => {});
      ctxRef.current = null;
    }
    setInterimText('');
    setStatus('idle');
  };

  useEffect(() => stopLive, []);

  const startLive = async () => {
    setError(null);
    const support = checkAudioSupport();
    if (!support.micSupported || !support.audioContextSupported) {
      setError(support.reason || 'Microphone or Web Audio is unavailable.');
      return;
    }
    setStatus('connecting');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const ws = new WebSocket(buildWsUrl('/ws/transcribe', langCode ? { lang: langCode } : {}));
      wsRef.current = ws;

      const ctx = new AudioContext({ sampleRate: 16000 });
      ctxRef.current = ctx;
      const source = ctx.createMediaStreamSource(stream);
      const processor = ctx.createScriptProcessor(4096, 1, 1);
      procRef.current = processor;

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data) as {
            ready?: boolean;
            interimTranscript?: string;
            transcript?: string;
            error?: string;
          };
          if (msg.error) {
            setError(msg.error);
            stopLive();
            setStatus('error');
            return;
          }
          if (msg.ready) {
            setStatus('recording');
          }
          if (msg.interimTranscript) {
            setInterimText(msg.interimTranscript);
          }
          if (msg.transcript) {
            setFinalLines((prev) => [...prev, msg.transcript!]);
            setInterimText('');
          }
        } catch {
          // Ignore
        }
      };

      ws.onerror = () => {
        setError('WebSocket connection error during live transcription.');
        stopLive();
        setStatus('error');
      };

      processor.onaudioprocess = (e) => {
        if (ws.readyState !== WebSocket.OPEN) return;
        const base64 = float32ToPcm16Base64(e.inputBuffer.getChannelData(0));
        ws.send(JSON.stringify({ audio: base64 }));
      };

      source.connect(processor);
      processor.connect(ctx.destination);
    } catch (err) {
      stopLive();
      setStatus('error');
      setError(mapMicrophoneError(err));
    }
  };

  const handleAudioFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setFileLoading(true);
    try {
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          const str = String(reader.result || '');
          const idx = str.indexOf('base64,');
          resolve(idx >= 0 ? str.slice(idx + 7) : str);
        };
        reader.onerror = () => reject(new Error('Failed to read audio file.'));
        reader.readAsDataURL(file);
      });
      const res = await fetch('/api/audio/transcribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          audioBase64: base64,
          mimeType: file.type || 'audio/mp3',
          languageHint: langCode || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Audio transcription failed.');
      setFileTranscript({ text: data.transcript || '', modelUsed: data.modelUsed || 'gemini-3.5-transcribe' });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to transcribe audio.');
    } finally {
      setFileLoading(false);
    }
  };

  const fullText = mode === 'live' ? [...finalLines, interimText].filter(Boolean).join(' ') : fileTranscript?.text || '';

  const handleCopy = async () => {
    if (!fullText) return;
    await navigator.clipboard.writeText(fullText);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <div className="max-w-4xl mx-auto space-y-5">
      <div className="p-5 rounded-xl bg-white dark:bg-[#181B22] border border-slate-200 dark:border-[#2A303B] space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold font-display text-slate-900 dark:text-slate-100">
              Transcribe Audio
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Stream live speech-to-text with gemini-3.5-transcribe-live or upload pre-recorded audio with gemini-3.5-transcribe.
            </p>
          </div>
          <div className="flex gap-1.5">
            <button
              type="button"
              onClick={() => {
                stopLive();
                setMode('live');
              }}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg border ${
                mode === 'live'
                  ? 'border-slate-900 dark:border-slate-200 bg-slate-900 dark:bg-slate-200 text-white dark:text-slate-900'
                  : 'border-slate-200 dark:border-[#2E3440] text-slate-700 dark:text-slate-300'
              }`}
            >
              Live Mic
            </button>
            <button
              type="button"
              onClick={() => {
                stopLive();
                setMode('file');
              }}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg border ${
                mode === 'file'
                  ? 'border-slate-900 dark:border-slate-200 bg-slate-900 dark:bg-slate-200 text-white dark:text-slate-900'
                  : 'border-slate-200 dark:border-[#2E3440] text-slate-700 dark:text-slate-300'
              }`}
            >
              Upload File
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <select
            value={langCode}
            onChange={(e) => setLangCode(e.target.value)}
            className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-[#2E3440] bg-slate-50 dark:bg-[#111317] text-slate-800 dark:text-slate-200"
          >
            <option value="">Auto-detect language</option>
            {TRANSLATE_LANGUAGES.map((l) => (
              <option key={l.code} value={l.code}>
                {l.label} ({l.code})
              </option>
            ))}
            <option value="en">English (en)</option>
          </select>

          {mode === 'live' ? (
            status === 'recording' || status === 'connecting' ? (
              <button
                type="button"
                onClick={stopLive}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-red-600 text-white hover:bg-red-700"
              >
                <Square className="w-3.5 h-3.5" />
                <span>{status === 'connecting' ? 'Connecting...' : 'Stop Listening'}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={startLive}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-slate-900 dark:bg-slate-200 text-white dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-white"
              >
                <Mic className="w-3.5 h-3.5" />
                <span>Start Live Transcription</span>
              </button>
            )
          ) : (
            <>
              <input
                ref={fileInputRef}
                type="file"
                accept="audio/*"
                onChange={handleAudioFile}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={fileLoading}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-slate-900 dark:bg-slate-200 text-white dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-white disabled:opacity-50"
              >
                {fileLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
                <span>{fileLoading ? 'Transcribing...' : 'Upload Audio File'}</span>
              </button>
            </>
          )}
        </div>

        {error && (
          <div className="p-3 rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300 flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#13161C] border border-slate-200 dark:border-[#262B35] min-h-[160px] space-y-2">
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-200/80 dark:border-[#262B35]">
            <span className="text-xs text-slate-500 dark:text-slate-400 font-mono">
              {mode === 'live' ? 'gemini-3.5-transcribe-live' : fileTranscript?.modelUsed || 'gemini-3.5-transcribe'}
            </span>
            <button
              type="button"
              onClick={handleCopy}
              disabled={!fullText}
              className="inline-flex items-center gap-1 px-2 py-1 text-xs rounded border border-slate-200 dark:border-[#2E3440] text-slate-700 dark:text-slate-200 disabled:opacity-40"
            >
              {copied ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
              <span>{copied ? 'Copied' : 'Copy'}</span>
            </button>
          </div>
          {fullText ? (
            <p className="text-sm leading-relaxed text-slate-800 dark:text-slate-100 whitespace-pre-wrap">
              {mode === 'live' ? (
                <>
                  {finalLines.join(' ')}
                  {interimText ? <span className="text-slate-400 italic"> {interimText}</span> : null}
                </>
              ) : (
                fileTranscript?.text
              )}
            </p>
          ) : (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {mode === 'live'
                ? 'Click "Start Live Transcription" and speak into your microphone.'
                : 'Upload an audio clip (MP3, WAV, WebM, OGG, FLAC) to generate a transcript.'}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

export function LiveTranslatePanel() {
  const [targetLang, setTargetLang] = useState('es');
  const [voice, setVoice] = useState('');
  const [status, setStatus] = useState<'idle' | 'connecting' | 'connected' | 'error'>('idle');
  const [error, setError] = useState<string | null>(null);
  const [inputLines, setInputLines] = useState<string[]>([]);
  const [outputLines, setOutputLines] = useState<string[]>([]);

  const wsRef = useRef<WebSocket | null>(null);
  const inputCtxRef = useRef<AudioContext | null>(null);
  const outputCtxRef = useRef<AudioContext | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const procRef = useRef<ScriptProcessorNode | null>(null);
  const nextStartTimeRef = useRef(0);

  const stopSession = () => {
    try {
      wsRef.current?.close();
    } catch {
      // Ignore
    }
    wsRef.current = null;
    if (procRef.current) {
      procRef.current.disconnect();
      procRef.current.onaudioprocess = null;
      procRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    inputCtxRef.current?.close().catch(() => {});
    outputCtxRef.current?.close().catch(() => {});
    inputCtxRef.current = null;
    outputCtxRef.current = null;
    nextStartTimeRef.current = 0;
    setStatus('idle');
  };

  useEffect(() => stopSession, []);

  const startSession = async () => {
    setError(null);
    const support = checkAudioSupport();
    if (!support.micSupported || !support.audioContextSupported) {
      setError(support.reason || 'Microphone or Web Audio is unavailable.');
      return;
    }
    setInputLines([]);
    setOutputLines([]);
    setStatus('connecting');

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const params: Record<string, string> = { target: targetLang };
      if (voice) params.voice = voice;
      const ws = new WebSocket(buildWsUrl('/ws/translate', params));
      wsRef.current = ws;

      const inputCtx = new AudioContext({ sampleRate: 16000 });
      const outputCtx = new AudioContext({ sampleRate: 24000 });
      inputCtxRef.current = inputCtx;
      outputCtxRef.current = outputCtx;

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data) as {
            ready?: boolean;
            inputTranscript?: string;
            outputTranscript?: string;
            audio?: string;
            error?: string;
          };
          if (msg.error) {
            setError(msg.error);
            stopSession();
            setStatus('error');
            return;
          }
          if (msg.ready) setStatus('connected');
          if (msg.inputTranscript) setInputLines((prev) => [...prev.slice(-20), msg.inputTranscript!]);
          if (msg.outputTranscript) setOutputLines((prev) => [...prev.slice(-20), msg.outputTranscript!]);
          if (msg.audio && outputCtxRef.current) {
            const ctx = outputCtxRef.current;
            const buffer = pcm24kBase64ToAudioBuffer(ctx, msg.audio);
            const node = ctx.createBufferSource();
            node.buffer = buffer;
            node.connect(ctx.destination);
            const now = ctx.currentTime;
            const startAt = Math.max(now, nextStartTimeRef.current);
            node.start(startAt);
            nextStartTimeRef.current = startAt + buffer.duration;
          }
        } catch {
          // Ignore
        }
      };

      ws.onerror = () => {
        setError('WebSocket connection error during live translation.');
        stopSession();
        setStatus('error');
      };

      const source = inputCtx.createMediaStreamSource(stream);
      const processor = inputCtx.createScriptProcessor(4096, 1, 1);
      procRef.current = processor;
      processor.onaudioprocess = (e) => {
        if (ws.readyState !== WebSocket.OPEN) return;
        const base64 = float32ToPcm16Base64(e.inputBuffer.getChannelData(0));
        ws.send(JSON.stringify({ audio: base64 }));
      };
      source.connect(processor);
      processor.connect(inputCtx.destination);
    } catch (err) {
      stopSession();
      setStatus('error');
      setError(mapMicrophoneError(err));
    }
  };

  return (
    <div className="max-w-4xl mx-auto space-y-5">
      <div className="p-5 rounded-xl bg-white dark:bg-[#181B22] border border-slate-200 dark:border-[#2A303B] space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold font-display text-slate-900 dark:text-slate-100">
              Live Speech-to-Speech Translation
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Speak naturally and hear instant translated audio playback powered by gemini-4-live-translate.
            </p>
          </div>
          <Languages className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0 mt-0.5" />
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <select
            value={targetLang}
            onChange={(e) => setTargetLang(e.target.value)}
            disabled={status === 'connected' || status === 'connecting'}
            className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-[#2E3440] bg-slate-50 dark:bg-[#111317] text-slate-800 dark:text-slate-200"
          >
            {TRANSLATE_LANGUAGES.map((l) => (
              <option key={l.code} value={l.code}>
                Translate to {l.label} ({l.code})
              </option>
            ))}
          </select>

          <select
            value={voice}
            onChange={(e) => setVoice(e.target.value)}
            disabled={status === 'connected' || status === 'connecting'}
            className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-[#2E3440] bg-slate-50 dark:bg-[#111317] text-slate-800 dark:text-slate-200"
          >
            {VOICE_PRESETS.map((v) => (
              <option key={v.value || 'mirror'} value={v.value}>
                {v.label}
              </option>
            ))}
          </select>

          {status === 'connected' || status === 'connecting' ? (
            <button
              type="button"
              onClick={stopSession}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-red-600 text-white hover:bg-red-700"
            >
              <Square className="w-3.5 h-3.5" />
              <span>{status === 'connecting' ? 'Connecting...' : 'Stop Translator'}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={startSession}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-slate-900 dark:bg-slate-200 text-white dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-white"
            >
              <Mic className="w-3.5 h-3.5" />
              <span>Start Live Translation</span>
            </button>
          )}
        </div>

        {error && (
          <div className="p-3 rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300 flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        <div className="grid sm:grid-cols-2 gap-4">
          <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#13161C] border border-slate-200 dark:border-[#262B35] min-h-[160px] space-y-2">
            <h3 className="text-xs font-semibold text-slate-600 dark:text-slate-400">
              Original Speech Transcript
            </h3>
            {inputLines.length > 0 ? (
              <p className="text-sm text-slate-800 dark:text-slate-100 leading-relaxed">
                {inputLines.join(' ')}
              </p>
            ) : (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Your spoken words will appear here in real time.
              </p>
            )}
          </div>
          <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#13161C] border border-slate-200 dark:border-[#262B35] min-h-[160px] space-y-2">
            <h3 className="text-xs font-semibold text-slate-600 dark:text-slate-400">
              Translated Output ({TRANSLATE_LANGUAGES.find((l) => l.code === targetLang)?.label})
            </h3>
            {outputLines.length > 0 ? (
              <p className="text-sm text-slate-800 dark:text-slate-100 leading-relaxed">
                {outputLines.join(' ')}
              </p>
            ) : (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Real-time translated text and 24 kHz audio will play back here.
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
