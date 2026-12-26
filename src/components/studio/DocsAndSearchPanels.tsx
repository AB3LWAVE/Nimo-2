import React, { useRef, useState } from 'react';
import {
  AlertCircle,
  Copy,
  Check,
  ExternalLink,
  FileText,
  Globe,
  Loader2,
  Search,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import { AutoResizeTextarea } from '../AutoResizeTextarea';
import { MarkdownRenderer } from '../MarkdownRenderer';

const ACCEPTED_DOCS =
  '.pdf,.docx,.xlsx,.pptx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.openxmlformats-officedocument.presentationml.presentation';

function inferDocMime(file: File): string {
  if (file.type) return file.type;
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.pdf')) return 'application/pdf';
  if (lower.endsWith('.docx'))
    return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  if (lower.endsWith('.xlsx'))
    return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  if (lower.endsWith('.pptx'))
    return 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
  return '';
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const idx = result.indexOf('base64,');
      resolve(idx >= 0 ? result.slice(idx + 7) : result);
    };
    reader.onerror = () => reject(new Error('Failed to read file.'));
    reader.readAsDataURL(file);
  });
}

export function DocsPanel() {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [selectedFile, setSelectedFile] = useState<{
    name: string;
    size: number;
    mimeType: string;
    base64: string;
  } | null>(null);
  const [task, setTask] = useState<'summary' | 'extract' | 'qa'>('summary');
  const [question, setQuestion] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{
    analysis: string;
    modelUsed: string;
    fileType: string;
    usedFilesApi?: boolean;
  } | null>(null);
  const [copied, setCopied] = useState(false);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    setError(null);
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      setError('File exceeds the 10 MB upload limit.');
      return;
    }
    const mimeType = inferDocMime(file);
    if (!mimeType) {
      setError('Unsupported file type. Upload a PDF, Word (.docx), Excel (.xlsx), or PowerPoint (.pptx).');
      return;
    }
    try {
      const base64 = await readFileAsBase64(file);
      setSelectedFile({ name: file.name, size: file.size, mimeType, base64 });
      setResult(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load file.');
    }
  };

  const handleAnalyze = async () => {
    if (!selectedFile) {
      setError('Upload a document first.');
      return;
    }
    if (task === 'qa' && !question.trim()) {
      setError('Enter a question to ask about the document.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/docs/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fileName: selectedFile.name,
          mimeType: selectedFile.mimeType,
          dataBase64: selectedFile.base64,
          task,
          question: question.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Document analysis failed.');
      setResult(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to analyze document.');
    } finally {
      setLoading(false);
    }
  };

  const handleCopy = async () => {
    if (!result?.analysis) return;
    await navigator.clipboard.writeText(result.analysis);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <div className="max-w-4xl mx-auto space-y-5">
      <div className="p-5 rounded-xl bg-white dark:bg-[#181B22] border border-slate-200 dark:border-[#2A303B] space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold font-display text-slate-900 dark:text-slate-100">
              Analyze Docs &amp; Files
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Upload PDF, Word (.docx), Excel (.xlsx), or PowerPoint (.pptx) files to summarize, extract structured data, or ask grounded questions with gemini-helium.
            </p>
          </div>
          <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 shrink-0">
            gemini-helium
          </span>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept={ACCEPTED_DOCS}
          onChange={handleFileChange}
          className="hidden"
        />

        {!selectedFile ? (
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="w-full py-8 px-4 rounded-xl border border-dashed border-slate-300 dark:border-[#343B49] hover:border-slate-500 dark:hover:border-slate-400 bg-slate-50/70 dark:bg-[#13161C] flex flex-col items-center justify-center gap-2 transition-colors"
          >
            <Upload className="w-5 h-5 text-slate-500 dark:text-slate-400" />
            <span className="text-sm font-medium text-slate-700 dark:text-slate-200">
              Choose a document to upload
            </span>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              PDF, DOCX, XLSX, or PPTX · up to 10 MB
            </span>
          </button>
        ) : (
          <div className="flex items-center justify-between gap-3 p-3 rounded-lg bg-slate-50 dark:bg-[#13161C] border border-slate-200 dark:border-[#2C323F]">
            <div className="flex items-center gap-2.5 min-w-0">
              <FileText className="w-4 h-4 text-slate-600 dark:text-slate-300 shrink-0" />
              <div className="min-w-0">
                <p className="text-sm font-medium text-slate-800 dark:text-slate-100 truncate">
                  {selectedFile.name}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                  {(selectedFile.size / 1024).toFixed(1)} KB
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setSelectedFile(null);
                setResult(null);
                if (fileInputRef.current) fileInputRef.current.value = '';
              }}
              aria-label="Remove uploaded file"
              className="p-1.5 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-100"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        <div className="flex flex-wrap gap-2">
          {([
            { id: 'summary', label: 'Summarize Key Points' },
            { id: 'extract', label: 'Extract Structured Data' },
            { id: 'qa', label: 'Ask a Question' },
          ] as const).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTask(item.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors ${
                task === item.id
                  ? 'border-slate-900 dark:border-slate-200 bg-slate-900 dark:bg-slate-200 text-white dark:text-slate-900'
                  : 'border-slate-200 dark:border-[#2E3440] text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-[#222731]'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <AutoResizeTextarea
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder={
            task === 'qa'
              ? 'Ask a specific question about the uploaded file...'
              : 'Optional focus or extra instructions...'
          }
          rows={2}
          maxHeightPx={120}
          className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-[#2E3440] bg-slate-50 dark:bg-[#111317] text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-slate-400"
        />

        {error && (
          <div className="p-3 rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300 flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        <div className="flex justify-end">
          <button
            type="button"
            onClick={handleAnalyze}
            disabled={loading || !selectedFile}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-slate-900 dark:bg-slate-200 text-white dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-white disabled:opacity-50"
          >
            {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
            <span>{loading ? 'Analyzing...' : 'Analyze Document'}</span>
          </button>
        </div>
      </div>

      {result && (
        <div className="p-5 rounded-xl bg-white dark:bg-[#181B22] border border-slate-200 dark:border-[#2A303B] space-y-3">
          <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-slate-200 dark:border-[#262B35]">
            <div className="text-xs text-slate-500 dark:text-slate-400">
              {result.fileType} · <span className="font-mono">{result.modelUsed}</span>
              {result.usedFilesApi ? ' · Files API' : ''}
            </div>
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs rounded-md border border-slate-200 dark:border-[#2E3440] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#222731]"
            >
              {copied ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
              <span>{copied ? 'Copied' : 'Copy'}</span>
            </button>
          </div>
          <MarkdownRenderer content={result.analysis} />
        </div>
      )}
    </div>
  );
}

export function GroundedSearchPanel() {
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{
    answer: string;
    sources: Array<{ url: string; title?: string }>;
    modelUsed: string;
  } | null>(null);

  const handleSearch = async () => {
    const clean = query.trim();
    if (!clean) {
      setError('Enter a search query first.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/search/grounded', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: clean }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Search grounding request failed.');
      setResult(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to run Google Search query.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="max-w-4xl mx-auto space-y-5">
      <div className="p-5 rounded-xl bg-white dark:bg-[#181B22] border border-slate-200 dark:border-[#2A303B] space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold font-display text-slate-900 dark:text-slate-100">
              Google Search Grounding
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Ask about current events, live releases, pricing, or facts with cited Google Search sources powered by gemini-helium.
            </p>
          </div>
          <Globe className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0 mt-0.5" />
        </div>

        <div className="flex flex-col sm:flex-row gap-2.5">
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                void handleSearch();
              }
            }}
            placeholder="e.g. Latest stable release notes for React or Vite..."
            className="flex-1 px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-[#2E3440] bg-slate-50 dark:bg-[#111317] text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-slate-400"
          />
          <button
            type="button"
            onClick={handleSearch}
            disabled={loading}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-xs font-semibold rounded-xl bg-slate-900 dark:bg-slate-200 text-white dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-white disabled:opacity-50 whitespace-nowrap"
          >
            {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
            <span>{loading ? 'Searching...' : 'Search Web'}</span>
          </button>
        </div>

        {error && (
          <div className="p-3 rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300 flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}
      </div>

      {result && (
        <div className="p-5 rounded-xl bg-white dark:bg-[#181B22] border border-slate-200 dark:border-[#2A303B] space-y-4">
          <div className="text-xs text-slate-500 dark:text-slate-400 pb-2 border-b border-slate-200 dark:border-[#262B35]">
            Grounded via <span className="font-mono">{result.modelUsed}</span> · {result.sources.length} source{result.sources.length === 1 ? '' : 's'}
          </div>
          <MarkdownRenderer content={result.answer} />
          {result.sources.length > 0 && (
            <div className="pt-3 border-t border-slate-200 dark:border-[#262B35] space-y-2">
              <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Sources
              </h3>
              <div className="grid sm:grid-cols-2 gap-2">
                {result.sources.map((src) => (
                  <a
                    key={src.url}
                    href={src.url}
                    target="_blank"
                    rel="noreferrer"
                    className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-slate-200 dark:border-[#2E3440] bg-slate-50/70 dark:bg-[#13161C] hover:border-slate-400 dark:hover:border-slate-500 text-xs text-slate-700 dark:text-slate-200 transition-colors"
                  >
                    <span className="truncate">{src.title || src.url}</span>
                    <ExternalLink className="w-3.5 h-3.5 shrink-0 text-slate-400" />
                  </a>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
