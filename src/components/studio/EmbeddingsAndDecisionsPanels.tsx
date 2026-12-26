import React, { useState } from 'react';
import {
  AlertCircle,
  CheckSquare,
  Loader2,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { AutoResizeTextarea } from '../AutoResizeTextarea';

interface MatchResult {
  id: string;
  label: string;
  type: 'text' | 'image' | 'audio';
  preview?: string;
  similarity: number;
  percentage: number;
}

const DEFAULT_CANDIDATES = [
  { id: 'c1', text: 'Async/await in JavaScript simplifies Promise chains and makes asynchronous control flow easier to read.' },
  { id: 'c2', text: 'Linear algebra covers vectors, matrices, eigenvalues, and transformations used heavily in machine learning.' },
  { id: 'c3', text: 'Cloud Firestore stores documents in collections with real-time listeners and owner-based security rules.' },
  { id: 'c4', text: 'Spanish travel phrases for ordering food, asking directions, and greeting locals politely.' },
];

export function SmartMatchPanel() {
  const [queryText, setQueryText] = useState('');
  const [candidates, setCandidates] = useState(DEFAULT_CANDIDATES);
  const [newCandidate, setNewCandidate] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [results, setResults] = useState<{
    modelUsed: string;
    dimensions: number;
    matches: MatchResult[];
  } | null>(null);

  const handleAdd = () => {
    const text = newCandidate.trim();
    if (!text) return;
    setCandidates((prev) => [...prev, { id: `c_${Date.now()}`, text }]);
    setNewCandidate('');
  };

  const handleRank = async () => {
    const q = queryText.trim();
    if (!q) {
      setError('Enter a search query to rank items.');
      return;
    }
    if (candidates.length === 0) {
      setError('Add at least one candidate item.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/embeddings/match', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: { type: 'text', text: q },
          candidates: candidates.map((c) => ({
            id: c.id,
            label: c.text.slice(0, 72),
            type: 'text',
            text: c.text,
          })),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Semantic matching failed.');
      setResults(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to compute embeddings.');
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
              Smart Search &amp; Match
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Rank notes, ideas, or snippets by semantic cosine similarity computed server-side with gemini-embedding-2.
            </p>
          </div>
          <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 shrink-0">
            gemini-embedding-2
          </span>
        </div>

        <div className="flex flex-col sm:flex-row gap-2.5">
          <input
            type="text"
            value={queryText}
            onChange={(e) => setQueryText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                void handleRank();
              }
            }}
            placeholder="e.g. How do databases enforce user access permissions?"
            className="flex-1 px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-[#2E3440] bg-slate-50 dark:bg-[#111317] text-slate-900 dark:text-slate-100"
          />
          <button
            type="button"
            onClick={handleRank}
            disabled={loading}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-xs font-semibold rounded-xl bg-slate-900 dark:bg-slate-200 text-white dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-white disabled:opacity-50 whitespace-nowrap"
          >
            {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
            <span>{loading ? 'Ranking...' : 'Match & Rank'}</span>
          </button>
        </div>

        <div className="space-y-2">
          <p className="text-xs font-medium text-slate-600 dark:text-slate-400">
            Candidate Items ({candidates.length})
          </p>
          {candidates.map((c) => (
            <div
              key={c.id}
              className="flex items-start justify-between gap-2 p-2.5 rounded-lg bg-slate-50 dark:bg-[#13161C] border border-slate-200/80 dark:border-[#262B35]"
            >
              <span className="text-xs text-slate-700 dark:text-slate-200 leading-relaxed">{c.text}</span>
              <button
                type="button"
                onClick={() => setCandidates((prev) => prev.filter((item) => item.id !== c.id))}
                aria-label="Remove item"
                className="p-1 text-slate-400 hover:text-red-500 shrink-0"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
          <div className="flex gap-2">
            <input
              type="text"
              value={newCandidate}
              onChange={(e) => setNewCandidate(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleAdd();
                }
              }}
              placeholder="Add another note or item to compare..."
              className="flex-1 px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-[#2E3440] bg-slate-50 dark:bg-[#111317] text-slate-900 dark:text-slate-100"
            />
            <button
              type="button"
              onClick={handleAdd}
              className="inline-flex items-center gap-1 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-[#2E3440] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#222731]"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add</span>
            </button>
          </div>
        </div>

        {error && (
          <div className="p-3 rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300 flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}
      </div>

      {results && (
        <div className="p-5 rounded-xl bg-white dark:bg-[#181B22] border border-slate-200 dark:border-[#2A303B] space-y-3">
          <div className="text-xs text-slate-500 dark:text-slate-400 pb-2 border-b border-slate-200 dark:border-[#262B35]">
            <span className="font-mono">{results.modelUsed}</span> · {results.dimensions}-dim vectors
          </div>
          <div className="space-y-3">
            {results.matches.map((m, idx) => (
              <div key={m.id} className="space-y-1.5 p-3 rounded-lg bg-slate-50 dark:bg-[#13161C] border border-slate-200/80 dark:border-[#262B35]">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                    #{idx + 1} · {m.preview || m.label}
                  </span>
                  <span className="text-xs font-mono text-slate-600 dark:text-slate-300 tabular-nums shrink-0">
                    cos {m.similarity.toFixed(3)} ({m.percentage}%)
                  </span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-[#262B35] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-slate-900 dark:bg-slate-200"
                    style={{ width: `${m.percentage}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

type DecisionAnswer =
  | { type: 'noul'; noul: number; confidence: number }
  | { type: 'choice'; choice: string; probabilities: Record<string, number>; confidence: number }
  | { type: 'score'; score: number; legend: Record<string, string>; probabilities: Record<string, number>; confidence: number };

const DECISION_PRESETS = {
  triage: {
    label: 'Request Triage',
    sample: 'My exported CSV report fails to open in Excel on Windows, though it downloads fine in Chrome. Could you help before Friday?',
    questions: {
      is_urgent: {
        type: 'noul',
        instructions: 'Does this message mention a deadline or urgency?',
        criteria: {
          true_description: 'Includes a deadline, outage, or explicit urgency.',
          false_description: 'No time pressure or urgency mentioned.',
        },
      },
      category: {
        type: 'choice',
        instructions: 'Which team should handle this request?',
        criteria: {
          bug_report: 'Product malfunction, crash, or broken file output.',
          billing: 'Payment, refund, or invoice questions.',
          feature_request: 'Suggestions for new capabilities.',
          other: 'General inquiries outside these areas.',
        },
      },
      severity: {
        type: 'score',
        instructions: 'How severe is the issue for the user?',
        criteria: [
          'Cosmetic or minor inconvenience',
          'Workaround exists but slows work down',
          'Fully blocked with no workaround',
        ],
      },
    },
  },
  writing: {
    label: 'Draft Quality Rubric',
    sample: 'In this project plan, we define our weekly milestones clearly, assign owners to each deliverable, and document our testing criteria ahead of release.',
    questions: {
      is_actionable: {
        type: 'noul',
        instructions: 'Does this text clearly describe concrete next steps or deliverables?',
      },
      tone: {
        type: 'choice',
        instructions: 'What best describes the writing tone?',
        criteria: {
          professional: 'Clear, objective, and workplace-ready.',
          casual: 'Conversational or informal.',
          persuasive: 'Sales-focused or strongly opinionated.',
          other: 'Mixed or neutral.',
        },
      },
      clarity: {
        type: 'score',
        instructions: 'Rate the clarity and structure of this text.',
        criteria: [
          'Confusing or disorganized',
          'Understandable with minor edits',
          'Clear, concise, and well-structured',
        ],
      },
    },
  },
};

export function DecisionsPanel() {
  const [presetKey, setPresetKey] = useState<'triage' | 'writing'>('triage');
  const [inputText, setInputText] = useState(DECISION_PRESETS.triage.sample);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{
    modelUsed: string;
    answers: Record<string, DecisionAnswer>;
  } | null>(null);

  const handleSelectPreset = (key: 'triage' | 'writing') => {
    setPresetKey(key);
    setInputText(DECISION_PRESETS[key].sample);
    setResult(null);
    setError(null);
  };

  const handleEvaluate = async () => {
    const clean = inputText.trim();
    if (!clean) {
      setError('Enter text to evaluate.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/decisions/evaluate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          input: clean,
          questions: DECISION_PRESETS[presetKey].questions,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Decision evaluation failed.');
      setResult(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to evaluate input.');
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
              Sort, Score &amp; Decide
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Fast, calibrated yes/no checks, categorization, and rubric scoring with zero generated output tokens via gemini-decision-2.
            </p>
          </div>
          <CheckSquare className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0 mt-0.5" />
        </div>

        <div className="flex flex-wrap gap-2">
          {(['triage', 'writing'] as const).map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => handleSelectPreset(k)}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg border ${
                presetKey === k
                  ? 'border-slate-900 dark:border-slate-200 bg-slate-900 dark:bg-slate-200 text-white dark:text-slate-900'
                  : 'border-slate-200 dark:border-[#2E3440] text-slate-700 dark:text-slate-300'
              }`}
            >
              {DECISION_PRESETS[k].label}
            </button>
          ))}
        </div>

        <AutoResizeTextarea
          value={inputText}
          onChange={(e) => setInputText(e.target.value)}
          placeholder="Paste text to classify, check, or score..."
          rows={4}
          maxHeightPx={200}
          className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-[#2E3440] bg-slate-50 dark:bg-[#111317] text-slate-900 dark:text-slate-100"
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
            onClick={handleEvaluate}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-slate-900 dark:bg-slate-200 text-white dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-white disabled:opacity-50"
          >
            {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
            <span>{loading ? 'Evaluating...' : 'Run Decision Checks'}</span>
          </button>
        </div>
      </div>

      {result && (
        <div className="p-5 rounded-xl bg-white dark:bg-[#181B22] border border-slate-200 dark:border-[#2A303B] space-y-4">
          <div className="text-xs text-slate-500 dark:text-slate-400 pb-2 border-b border-slate-200 dark:border-[#262B35]">
            Evaluated with <span className="font-mono">{result.modelUsed}</span>
          </div>
          <div className="grid gap-3">
            {Object.entries(result.answers).map(([key, ans]) => (
              <div
                key={key}
                className="p-3.5 rounded-lg bg-slate-50 dark:bg-[#13161C] border border-slate-200/80 dark:border-[#262B35] space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-mono font-semibold text-slate-700 dark:text-slate-200">
                    {key}
                  </span>
                  <span className="text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                    conf {Math.round(ans.confidence * 100)}%
                  </span>
                </div>
                {ans.type === 'noul' && (
                  <div className="space-y-1">
                    <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                      {ans.noul >= 0.5 ? 'Yes' : 'No'} · P(yes) = {(ans.noul * 100).toFixed(1)}%
                    </p>
                    <div className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-[#262B35] overflow-hidden">
                      <div
                        className="h-full rounded-full bg-slate-900 dark:bg-slate-200"
                        style={{ width: `${Math.round(ans.noul * 100)}%` }}
                      />
                    </div>
                  </div>
                )}
                {ans.type === 'choice' && (
                  <div className="space-y-1.5">
                    <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                      Selected: <span className="font-mono">{ans.choice}</span>
                    </p>
                    <div className="space-y-1">
                      {Object.entries(ans.probabilities)
                        .sort(([, a], [, b]) => b - a)
                        .map(([opt, prob]) => (
                          <div key={opt} className="flex items-center gap-2 text-xs">
                            <span className="w-28 truncate font-mono text-slate-600 dark:text-slate-400">{opt}</span>
                            <div className="flex-1 h-1.5 rounded-full bg-slate-200 dark:bg-[#262B35] overflow-hidden">
                              <div
                                className="h-full rounded-full bg-slate-900 dark:bg-slate-200"
                                style={{ width: `${Math.round(prob * 100)}%` }}
                              />
                            </div>
                            <span className="w-11 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                              {Math.round(prob * 100)}%
                            </span>
                          </div>
                        ))}
                    </div>
                  </div>
                )}
                {ans.type === 'score' && (
                  <div className="space-y-1">
                    <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                      Score: {ans.score.toFixed(2)} / {Math.max(1, Object.keys(ans.legend).length - 1)}
                    </p>
                    <div className="text-xs text-slate-500 dark:text-slate-400 space-y-0.5">
                      {Object.entries(ans.legend).map(([idx, desc]) => (
                        <div key={idx} className="flex items-center justify-between gap-2">
                          <span className="truncate">{idx}: {desc}</span>
                          <span className="font-mono tabular-nums shrink-0">
                            {Math.round((ans.probabilities[idx] ?? 0) * 100)}%
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
