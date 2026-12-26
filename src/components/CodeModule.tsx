import React, { useEffect, useState } from 'react';
import { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import {
  AlertCircle,
  Code2,
  Copy,
  Check,
  Loader2,
  Play,
  Plus,
  Save,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  commitFirestoreWrite,
  db,
  formatFirestoreFailure,
  OperationType,
} from '../firebase';
import {
  executeAiGeneration,
  recordRecentActivity,
} from '../services/providerGateway';
import type {
  AiPreferences,
  CodeSnippet,
  InferenceModePreference,
  ProviderConfig,
} from '../types';
import {
  DRAFT_STORAGE_KEYS,
  readDraft,
  useAutoSaveDraft,
} from '../utils/draftStorage';
import { sortByMostRecentTimestamp } from '../utils/historyUtils';
import { AutoResizeTextarea } from './AutoResizeTextarea';
import { MarkdownRenderer } from './MarkdownRenderer';
import { ProviderSelectorBar } from './ProviderSelectorBar';

interface CodeModuleProps {
  user: User | null;
  onRequireSignIn: () => void;
  inferenceMode: InferenceModePreference;
  providers: ProviderConfig[];
  preferences: AiPreferences;
  onOpenApiSettings: () => void;
}

type CodeAction =
  | 'generate'
  | 'explain'
  | 'debug'
  | 'refactor'
  | 'algorithms'
  | 'exercises';

const LANGUAGES = [
  'typescript',
  'javascript',
  'python',
  'go',
  'rust',
  'cpp',
  'java',
  'sql',
  'html',
];

const CODE_ACTIONS: Array<{ id: CodeAction; label: string }> = [
  { id: 'generate', label: 'Generate Code' },
  { id: 'explain', label: 'Explain Code' },
  { id: 'debug', label: 'Debug Errors' },
  { id: 'refactor', label: 'Refactor & Optimize' },
  { id: 'algorithms', label: 'Algorithms & DS' },
  { id: 'exercises', label: 'Practice Exercises' },
];

const STARTER_BY_LANG: Record<string, string> = {
  typescript: `function twoSum(nums: number[], target: number): [number, number] | null {\n  const seen = new Map<number, number>();\n  for (let i = 0; i < nums.length; i++) {\n    const comp = target - nums[i];\n    if (seen.has(comp)) return [seen.get(comp)!, i];\n    seen.set(nums[i], i);\n  }\n  return null;\n}\n\nconsole.log(twoSum([2, 7, 11, 15], 9));`,
  javascript: `function debounce(fn, delay = 200) {\n  let timer;\n  return (...args) => {\n    clearTimeout(timer);\n    timer = setTimeout(() => fn(...args), delay);\n  };\n}\n\nconsole.log('Debounce helper loaded');`,
  python: `def binary_search(arr: list[int], target: int) -> int:\n    lo, hi = 0, len(arr) - 1\n    while lo <= hi:\n        mid = (lo + hi) // 2\n        if arr[mid] == target:\n            return mid\n        if arr[mid] < target:\n            lo = mid + 1\n        else:\n            hi = mid - 1\n    return -1\n\nprint(binary_search([1, 4, 9, 16, 25], 16))`,
  go: `package main\n\nimport "fmt"\n\nfunc main() {\n    fmt.Println("NIMO 2.0 Go Workspace")\n}`,
  rust: `fn main() {\n    let nums = vec![1, 2, 3, 4, 5];\n    let sum: i32 = nums.iter().sum();\n    println!("Sum: {}", sum);\n}`,
  cpp: `#include <iostream>\n#include <vector>\n\nint main() {\n    std::vector<int> v{1, 2, 3};\n    std::cout << v.size() << "\\n";\n    return 0;\n}`,
  java: `public class Main {\n    public static void main(String[] args) {\n        System.out.println("NIMO 2.0 Java Workspace");\n    }\n}`,
  sql: `SELECT language, COUNT(*) AS snippets\nFROM code_snippets\nGROUP BY language\nORDER BY snippets DESC;`,
  html: `<div style="font-family: system-ui; padding: 20px; background: #181b22; color: #e5e7eb; border-radius: 10px;">\n  <h2 style="margin:0 0 8px;">NIMO 2.0 Preview</h2>\n  <p style="margin:0; color:#94a3b8;">Edit HTML/CSS and click Run to preview.</p>\n</div>`,
};

export function CodeModule({
  user,
  onRequireSignIn,
  inferenceMode,
  providers,
  preferences,
  onOpenApiSettings,
}: CodeModuleProps) {
  const [initialDraft] = useState(() =>
    readDraft(DRAFT_STORAGE_KEYS.code, {
      language: 'typescript',
      title: 'Two Sum Lookup',
      code: STARTER_BY_LANG.typescript,
      prompt: '',
      action: 'explain' as CodeAction,
    })
  );

  const [language, setLanguage] = useState(initialDraft.language);
  const [title, setTitle] = useState(initialDraft.title);
  const [code, setCode] = useState(initialDraft.code);
  const [prompt, setPrompt] = useState(initialDraft.prompt);
  const [action, setAction] = useState<CodeAction>(initialDraft.action);

  const [selectedProviderId, setSelectedProviderId] = useState<string | null>(null);
  const [selectedModel, setSelectedModel] = useState<string | null>(null);

  const [loading, setLoading] = useState(false);
  const [assistantReply, setAssistantReply] = useState('');
  const [replyMeta, setReplyMeta] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [fallbackNotice, setFallbackNotice] = useState<string | null>(null);
  const [sandboxOutput, setSandboxOutput] = useState('');
  const [htmlPreview, setHtmlPreview] = useState<string | null>(null);
  const [copiedReply, setCopiedReply] = useState(false);

  const [snippets, setSnippets] = useState<CodeSnippet[]>([]);
  const [saving, setSaving] = useState(false);

  useAutoSaveDraft(
    DRAFT_STORAGE_KEYS.code,
    { language, title, code, prompt, action },
    200
  );

  useEffect(() => {
    if (!user) {
      setSnippets([]);
      return;
    }
    const q = query(
      collection(db, 'codeSnippets'),
      where('ownerId', '==', user.uid)
    );
    const unsub = onSnapshot(q, (snap) => {
      const list = snap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<CodeSnippet, 'id'>),
      }));
      setSnippets(sortByMostRecentTimestamp(list));
    });
    return () => unsub();
  }, [user]);

  const handleLanguageChange = (nextLang: string) => {
    setLanguage(nextLang);
    if (!code.trim() || Object.values(STARTER_BY_LANG).includes(code)) {
      setCode(STARTER_BY_LANG[nextLang] ?? '');
    }
    setHtmlPreview(null);
    setSandboxOutput('');
  };

  const handleRunSandbox = () => {
    setErrorMsg(null);
    if (language === 'html') {
      setHtmlPreview(code);
      setSandboxOutput('Rendered HTML preview below.');
      return;
    }
    if (language !== 'javascript') {
      setSandboxOutput(
        `In-browser execution supports JavaScript and HTML. Use "${action}" with AI to review or trace ${language.toUpperCase()} code.`
      );
      return;
    }
    setHtmlPreview(null);
    const logs: string[] = [];
    const customConsole = {
      log: (...args: unknown[]) =>
        logs.push(args.map((a) => (typeof a === 'object' ? JSON.stringify(a) : String(a))).join(' ')),
      warn: (...args: unknown[]) => logs.push(`[warn] ${args.join(' ')}`),
      error: (...args: unknown[]) => logs.push(`[error] ${args.join(' ')}`),
    };
    try {
      const fn = new Function('console', code);
      fn(customConsole);
      setSandboxOutput(logs.length > 0 ? logs.join('\n') : '(Executed with no console output)');
    } catch (err) {
      setSandboxOutput(`Runtime Error: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleRunAi = async () => {
    setErrorMsg(null);
    setFallbackNotice(null);
    if (!prompt.trim() && !code.trim()) {
      setErrorMsg('Provide code in the editor or describe what you want to build.');
      return;
    }

    setLoading(true);
    setAssistantReply('');
    setReplyMeta(null);

    const actionPrompts: Record<CodeAction, string> = {
      generate: `Generate clean, production-ready ${language} code for the following specification. Include fenced code blocks and brief usage notes:\n\n${prompt || title}`,
      explain: `Explain this ${language} code clearly, covering purpose, control flow, edge cases, and complexity.`,
      debug: `Debug this ${language} code or error. Identify the root cause, explain why it happens, and provide the corrected code.`,
      refactor: `Refactor and optimize this ${language} code for clarity, performance, and maintainability. Explain key improvements.`,
      algorithms: `Analyze or implement the algorithm/data structure in ${language}. Explain time and space complexity clearly.`,
      exercises: `Create 3 progressive ${language} programming exercises (with starter prompts and hidden/collapsible-style solutions at the end) focused on: ${prompt || title || 'core data structures and clean functions'}.`,
    };

    const fullPrompt = [
      actionPrompts[action],
      code.trim() ? `\nCode (${language}):\n\`\`\`${language}\n${code}\n\`\`\`` : '',
      prompt.trim() && action !== 'generate' && action !== 'exercises'
        ? `\nAdditional request / error details:\n${prompt.trim()}`
        : '',
    ]
      .filter(Boolean)
      .join('\n');

    try {
      const result = await executeAiGeneration({
        module: 'code',
        prompt: fullPrompt,
        systemInstruction:
          'You are NIMO 2.0 Code Assistant, a senior software engineer. Always use fenced code blocks with language tags, highlight edge cases, and provide accurate complexity or debugging advice.',
        overrideProviderId: selectedProviderId,
        overrideModel: selectedModel,
        inferenceMode,
        stream: true,
        onDelta: (partial) => setAssistantReply(partial),
      });

      setAssistantReply(result.text);
      setReplyMeta(`${result.providerName} · ${result.modelUsed} · ${result.latencyMs} ms`);
      if (result.fallbackNotice) setFallbackNotice(result.fallbackNotice);
      recordRecentActivity(
        'code',
        title || `${language.toUpperCase()} ${action}`,
        `${result.providerName} · ${result.modelUsed}`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to complete code request.');
    } finally {
      setLoading(false);
    }
  };

  const handleSaveSnippet = async () => {
    if (!user) {
      onRequireSignIn();
      return;
    }
    setSaving(true);
    setErrorMsg(null);
    const id = `snip_${Date.now()}`;
    try {
      await commitFirestoreWrite(
        setDoc(doc(db, 'codeSnippets', id), {
          ownerId: user.uid,
          title: (title || 'Untitled Snippet').slice(0, 140),
          language: language.slice(0, 32),
          code: code.slice(0, 40000),
          lastOutput: sandboxOutput.slice(0, 10000),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }),
        OperationType.CREATE,
        `codeSnippets/${id}`,
        (msg) => setErrorMsg(msg)
      );
    } catch (err) {
      setErrorMsg(formatFirestoreFailure(err, OperationType.CREATE, `codeSnippets/${id}`));
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteSnippet = async (snippetId: string) => {
    try {
      await deleteDoc(doc(db, 'codeSnippets', snippetId));
    } catch (err) {
      setErrorMsg(formatFirestoreFailure(err, OperationType.DELETE, `codeSnippets/${snippetId}`));
    }
  };

  const handleCopyReply = async () => {
    if (!assistantReply) return;
    try {
      await navigator.clipboard.writeText(assistantReply);
      setCopiedReply(true);
      setTimeout(() => setCopiedReply(false), 1500);
    } catch {
      // Ignore
    }
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-[#F6F7F9] dark:bg-[#111317]">
      <ProviderSelectorBar
        module="code"
        providers={providers}
        preferences={preferences}
        selectedProviderId={selectedProviderId}
        selectedModel={selectedModel}
        onSelectProvider={setSelectedProviderId}
        onSelectModel={setSelectedModel}
        onOpenApiSettings={onOpenApiSettings}
        activeNotice={fallbackNotice}
        onDismissNotice={() => setFallbackNotice(null)}
      />

      <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
        {/* Saved Snippets Rail */}
        <aside className="lg:w-64 shrink-0 border-b lg:border-b-0 lg:border-r border-slate-200 dark:border-[#262B35] bg-white dark:bg-[#15181F] p-3 overflow-y-auto max-h-44 lg:max-h-none space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
              Saved Snippets
            </span>
            <button
              type="button"
              onClick={() => {
                setTitle('New Snippet');
                setCode(STARTER_BY_LANG[language] ?? '');
                setAssistantReply('');
              }}
              className="inline-flex items-center gap-1 px-2 py-1 text-xs rounded-md border border-slate-200 dark:border-[#2E3440] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#222731]"
            >
              <Plus className="w-3 h-3" />
              <span>New</span>
            </button>
          </div>

          {!user ? (
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              Sign in to save code snippets to Firestore, or use the editor directly in guest mode.
            </p>
          ) : snippets.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              No saved snippets yet.
            </p>
          ) : (
            <div className="space-y-1">
              {snippets.map((snip) => (
                <div
                  key={snip.id}
                  className="group flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg hover:bg-slate-100 dark:hover:bg-[#20252F]"
                >
                  <button
                    type="button"
                    onClick={() => {
                      setTitle(snip.title);
                      setLanguage(snip.language);
                      setCode(snip.code);
                      setSandboxOutput(snip.lastOutput || '');
                    }}
                    className="flex-1 min-w-0 text-left"
                  >
                    <p className="text-xs font-medium text-slate-800 dark:text-slate-200 truncate">
                      {snip.title}
                    </p>
                    <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                      {snip.language}
                    </p>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteSnippet(snip.id)}
                    aria-label={`Delete snippet ${snip.title}`}
                    className="p-1 text-slate-400 hover:text-red-500 opacity-0 group-hover:opacity-100 transition-opacity"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </aside>

        {/* Main Split Workspace */}
        <div className="flex-1 min-h-0 grid lg:grid-cols-2 overflow-hidden">
          {/* Left: Editor + Controls */}
          <div className="flex flex-col min-h-0 border-b lg:border-b-0 lg:border-r border-slate-200 dark:border-[#262B35] p-4 space-y-3 overflow-y-auto">
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Snippet or task title"
                className="flex-1 min-w-[160px] px-3 py-1.5 text-sm font-medium rounded-lg border border-slate-200 dark:border-[#2E3440] bg-white dark:bg-[#181B22] text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-slate-400"
              />
              <select
                aria-label="Programming language"
                value={language}
                onChange={(e) => handleLanguageChange(e.target.value)}
                className="px-3 py-1.5 text-xs font-mono rounded-lg border border-slate-200 dark:border-[#2E3440] bg-white dark:bg-[#181B22] text-slate-800 dark:text-slate-100"
              >
                {LANGUAGES.map((lang) => (
                  <option key={lang} value={lang}>
                    {lang}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={handleRunSandbox}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-[#2E3440] bg-white dark:bg-[#181B22] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#222731]"
              >
                <Play className="w-3.5 h-3.5" />
                <span>Run</span>
              </button>
              <button
                type="button"
                onClick={handleSaveSnippet}
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-[#2E3440] bg-white dark:bg-[#181B22] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#222731] disabled:opacity-50"
              >
                {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                <span>Save</span>
              </button>
            </div>

            {/* Action selector */}
            <div className="flex flex-wrap items-center gap-1.5">
              {CODE_ACTIONS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setAction(item.id)}
                  className={`px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
                    action === item.id
                      ? 'border-slate-900 dark:border-slate-200 bg-slate-900 dark:bg-slate-200 text-white dark:text-slate-900'
                      : 'border-slate-200 dark:border-[#2E3440] bg-white dark:bg-[#181B22] text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-[#222731]'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>

            <textarea
              value={code}
              onChange={(e) => setCode(e.target.value)}
              spellCheck={false}
              aria-label="Code editor"
              placeholder={`Paste or write ${language} code here...`}
              className="flex-1 min-h-[240px] w-full p-3.5 rounded-xl border border-slate-200 dark:border-[#2E3440] bg-white dark:bg-[#0D0F13] text-slate-900 dark:text-slate-100 font-mono text-xs leading-relaxed resize-none focus:outline-none focus:ring-1 focus:ring-slate-400"
            />

            <div className="flex flex-col sm:flex-row gap-2">
              <AutoResizeTextarea
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder="Describe what to generate, paste an error message to debug, or ask about an algorithm..."
                rows={2}
                maxHeightPx={120}
                className="flex-1 px-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-[#2E3440] bg-white dark:bg-[#181B22] text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-slate-400"
              />
              <button
                type="button"
                onClick={handleRunAi}
                disabled={loading}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-xl bg-slate-900 dark:bg-slate-200 text-white dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-white disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                {loading ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Sparkles className="w-4 h-4" />
                )}
                <span>{loading ? 'Working...' : 'Run Assistant'}</span>
              </button>
            </div>

            {sandboxOutput && (
              <div className="p-3 rounded-xl border border-slate-200 dark:border-[#2A303B] bg-slate-950 text-slate-200 font-mono text-xs whitespace-pre-wrap">
                {sandboxOutput}
              </div>
            )}

            {htmlPreview && (
              <iframe
                title="HTML Sandbox Preview"
                sandbox=""
                srcDoc={htmlPreview}
                className="w-full h-44 rounded-xl border border-slate-200 dark:border-[#2A303B] bg-white"
              />
            )}
          </div>

          {/* Right: Assistant Output */}
          <div className="flex flex-col min-h-0 p-4 overflow-y-auto space-y-3 bg-white/50 dark:bg-[#13161C]">
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-200 dark:border-[#262B35]">
              <div className="flex items-center gap-2 min-w-0">
                <Code2 className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0" />
                <h2 className="text-sm font-semibold font-display text-slate-900 dark:text-slate-100">
                  Assistant Output
                </h2>
                {replyMeta && (
                  <span className="text-xs text-slate-500 dark:text-slate-400 truncate">
                    · {replyMeta}
                  </span>
                )}
              </div>
              {assistantReply && (
                <button
                  type="button"
                  onClick={handleCopyReply}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs rounded-lg border border-slate-200 dark:border-[#2E3440] text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#222731]"
                >
                  {copiedReply ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedReply ? 'Copied' : 'Copy'}</span>
                </button>
              )}
            </div>

            {errorMsg && (
              <div className="p-3 rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300 flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{errorMsg}</span>
              </div>
            )}

            {assistantReply ? (
              <MarkdownRenderer content={assistantReply} />
            ) : (
              <div className="flex-1 flex flex-col items-center justify-center text-center py-12 px-4 space-y-2">
                <Code2 className="w-8 h-8 text-slate-400" />
                <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                  Ready for code generation, debugging, refactoring, or exercises
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md">
                  Select an action, edit code or describe your goal, and run with your active AI provider.
                </p>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
