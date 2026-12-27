import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Loader2,
  Play,
  RefreshCw,
  Square,
  Volume2,
} from 'lucide-react';
import { AutoResizeTextarea } from '../AutoResizeTextarea';

interface ElevenLabsVoice {
  id: string;
  name: string;
  category: string;
  accent: string;
  gender: string;
  previewUrl: string | null;
}

const MODELS = [
  { id: 'eleven_multilingual_v2', label: 'Multilingual v2 (Highest quality)' },
  { id: 'eleven_flash_v2_5', label: 'Flash v2.5 (Fastest)' },
  { id: 'eleven_turbo_v2_5', label: 'Turbo v2.5 (Balanced)' },
] as const;

export function ElevenLabsPanel() {
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [voices, setVoices] = useState<ElevenLabsVoice[]>([]);
  const [selectedVoiceId, setSelectedVoiceId] = useState('');
  const [modelId, setModelId] = useState<string>(MODELS[0].id);
  const [text, setText] = useState('');
  const [stability, setStability] = useState(0.5);
  const [similarityBoost, setSimilarityBoost] = useState(0.75);
  const [loadingVoices, setLoadingVoices] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const activeObjectUrlRef = useRef<string | null>(null);

  const revokeActiveUrl = () => {
    if (activeObjectUrlRef.current) {
      URL.revokeObjectURL(activeObjectUrlRef.current);
      activeObjectUrlRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current = null;
      }
      revokeActiveUrl();
    };
  }, []);

  const loadVoices = async () => {
    setLoadingVoices(true);
    setError(null);
    try {
      const statusRes = await fetch('/api/audio/elevenlabs/status');
      const statusData = (await statusRes.json()) as { configured?: boolean };
      const isConfigured = Boolean(statusData.configured);
      setConfigured(isConfigured);

      if (!isConfigured) {
        setVoices([]);
        setSelectedVoiceId('');
        return;
      }

      const res = await fetch('/api/audio/elevenlabs/voices');
      const data = (await res.json()) as { voices?: ElevenLabsVoice[]; error?: string };
      if (!res.ok) {
        throw new Error(data.error || 'Could not load ElevenLabs voices.');
      }

      const list = Array.isArray(data.voices) ? data.voices : [];
      setVoices(list);
      setSelectedVoiceId((prev) =>
        list.some((v) => v.id === prev) ? prev : list[0]?.id || ''
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reach ElevenLabs.');
    } finally {
      setLoadingVoices(false);
    }
  };

  useEffect(() => {
    void loadVoices();
  }, []);

  const stopPlayback = () => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
    }
    setIsPlaying(false);
  };

  const handleGenerate = async () => {
    const trimmed = text.trim();
    if (!trimmed) {
      setError('Enter text to synthesize.');
      return;
    }
    if (!selectedVoiceId) {
      setError('Select an ElevenLabs voice first.');
      return;
    }

    stopPlayback();
    setGenerating(true);
    setError(null);

    try {
      const res = await fetch('/api/audio/elevenlabs/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: trimmed,
          voiceId: selectedVoiceId,
          modelId,
          stability,
          similarityBoost,
        }),
      });
      const data = (await res.json()) as {
        audioBase64?: string;
        mimeType?: string;
        error?: string;
      };
      if (!res.ok || !data.audioBase64) {
        throw new Error(data.error || 'Failed to synthesize speech.');
      }

      const binary = atob(data.audioBase64);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
      }

      revokeActiveUrl();
      const blob = new Blob([bytes], { type: data.mimeType || 'audio/mpeg' });
      const nextUrl = URL.createObjectURL(blob);
      activeObjectUrlRef.current = nextUrl;
      setAudioUrl(nextUrl);

      const audio = new Audio(nextUrl);
      audioRef.current = audio;
      audio.onended = () => setIsPlaying(false);
      audio.onerror = () => setIsPlaying(false);
      setIsPlaying(true);
      await audio.play();
    } catch (err) {
      setIsPlaying(false);
      setError(err instanceof Error ? err.message : 'Speech synthesis failed.');
    } finally {
      setGenerating(false);
    }
  };

  const selectedVoice = voices.find((v) => v.id === selectedVoiceId) || null;

  return (
    <div className="max-w-3xl mx-auto space-y-5">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            ElevenLabs Voices
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Generate natural speech using your server-side ELEVENLABS_API_KEY secret.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadVoices()}
          disabled={loadingVoices}
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-slate-200 dark:border-[#242934] bg-white dark:bg-[#15181F] text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-[#1E232D] disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loadingVoices ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      {configured === false && (
        <div className="p-4 rounded-xl border border-amber-200 dark:border-amber-900/50 bg-amber-50/70 dark:bg-amber-950/30 text-xs text-amber-800 dark:text-amber-200 space-y-1.5">
          <p className="font-medium">ELEVENLABS_API_KEY is not configured yet.</p>
          <p className="text-amber-700 dark:text-amber-300">
            Add your ElevenLabs key as <span className="font-mono">ELEVENLABS_API_KEY</span> in
            Settings → Secrets (or your server <span className="font-mono">.env</span> file), then
            click Refresh.
          </p>
        </div>
      )}

      {error && (
        <div className="p-3 rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 text-xs text-rose-700 dark:text-rose-300 flex items-start gap-2">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      <div className="rounded-xl border border-slate-200 dark:border-[#242934] bg-white dark:bg-[#15181F] p-4 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300">Voice</span>
            <select
              value={selectedVoiceId}
              onChange={(e) => setSelectedVoiceId(e.target.value)}
              disabled={loadingVoices || voices.length === 0}
              className="w-full rounded-lg border border-slate-200 dark:border-[#2A3140] bg-slate-50 dark:bg-[#1B1F27] px-3 py-2 text-xs text-slate-900 dark:text-slate-100 disabled:opacity-50"
            >
              {voices.length === 0 ? (
                <option value="">
                  {loadingVoices ? 'Loading voices...' : 'No voices loaded'}
                </option>
              ) : (
                voices.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name}
                    {v.accent ? ` (${v.accent})` : ''}
                  </option>
                ))
              )}
            </select>
          </label>

          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300">Model</span>
            <select
              value={modelId}
              onChange={(e) => setModelId(e.target.value)}
              className="w-full rounded-lg border border-slate-200 dark:border-[#2A3140] bg-slate-50 dark:bg-[#1B1F27] px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
            >
              {MODELS.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <label className="block space-y-1">
            <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-400">
              <span>Stability</span>
              <span className="font-mono">{stability.toFixed(2)}</span>
            </div>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={stability}
              onChange={(e) => setStability(Number(e.target.value))}
              className="w-full accent-slate-900 dark:accent-slate-200"
            />
          </label>

          <label className="block space-y-1">
            <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-400">
              <span>Similarity</span>
              <span className="font-mono">{similarityBoost.toFixed(2)}</span>
            </div>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={similarityBoost}
              onChange={(e) => setSimilarityBoost(Number(e.target.value))}
              className="w-full accent-slate-900 dark:accent-slate-200"
            />
          </label>
        </div>

        <label className="block space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
              Script
            </span>
            <span className="text-[11px] text-slate-400 font-mono">
              {text.length}/4000
            </span>
          </div>
          <AutoResizeTextarea
            value={text}
            onChange={(e) => setText(e.target.value.slice(0, 4000))}
            placeholder="Write the text you want ElevenLabs to read aloud..."
            rows={4}
            maxHeightPx={280}
            className="w-full rounded-lg border border-slate-200 dark:border-[#2A3140] bg-slate-50 dark:bg-[#1B1F27] px-3 py-2.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-slate-400"
          />
        </label>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="text-[11px] text-slate-500 dark:text-slate-400">
            {selectedVoice
              ? `${selectedVoice.name} · ${selectedVoice.category}${selectedVoice.gender ? ` · ${selectedVoice.gender}` : ''}`
              : 'Ready when ELEVENLABS_API_KEY is set'}
          </div>
          <div className="flex items-center gap-2">
            {isPlaying && (
              <button
                type="button"
                onClick={stopPlayback}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium border border-slate-200 dark:border-[#2A3140] text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#1E232D]"
              >
                <Square className="w-3.5 h-3.5" />
                <span>Stop</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => void handleGenerate()}
              disabled={generating || configured === false || !selectedVoiceId || !text.trim()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-white disabled:opacity-50"
            >
              {generating ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Volume2 className="w-3.5 h-3.5" />
              )}
              <span>{generating ? 'Generating...' : 'Generate Speech'}</span>
            </button>
          </div>
        </div>

        {audioUrl && (
          <div className="pt-3 border-t border-slate-200 dark:border-[#242934] flex items-center gap-3">
            <Play className="w-4 h-4 text-slate-400 shrink-0" />
            <audio
              controls
              src={audioUrl}
              className="w-full h-8"
              onPlay={() => setIsPlaying(true)}
              onPause={() => setIsPlaying(false)}
              onEnded={() => setIsPlaying(false)}
            />
          </div>
        )}
      </div>
    </div>
  );
}
