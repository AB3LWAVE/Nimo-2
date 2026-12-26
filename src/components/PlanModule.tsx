import React, { useEffect, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  AlertCircle,
  CalendarRange,
  CheckSquare,
  Loader2,
  Plus,
  Save,
  Sparkles,
  Square,
  Trash2,
} from 'lucide-react';
import {
  commitFirestoreWrite,
  db,
  formatFirestoreFailure,
  OperationType,
} from '../firebase';
import {
  executeAiJson,
  recordRecentActivity,
} from '../services/providerGateway';
import type {
  AiPreferences,
  InferenceModePreference,
  PlanGoalType,
  PlanStepItem,
  ProviderConfig,
  SavedPlanItem,
} from '../types';
import {
  DRAFT_STORAGE_KEYS,
  readDraft,
  useAutoSaveDraft,
} from '../utils/draftStorage';
import { extractAndParseJson } from '../utils/validation';
import { AutoResizeTextarea } from './AutoResizeTextarea';
import { ProviderSelectorBar } from './ProviderSelectorBar';

interface PlanModuleProps {
  user: User | null;
  inferenceMode: InferenceModePreference;
  providers: ProviderConfig[];
  preferences: AiPreferences;
  onOpenApiSettings: () => void;
}

const GOAL_TYPES: Array<{ id: PlanGoalType; label: string; placeholder: string }> = [
  {
    id: 'study_schedule',
    label: 'Study Schedule',
    placeholder: 'e.g. 2-week Linear Algebra exam prep, 90 minutes/day',
  },
  {
    id: 'task_breakdown',
    label: 'Task Breakdown',
    placeholder: 'e.g. Launch my SaaS MVP landing page and Stripe checkout',
  },
  {
    id: 'project_roadmap',
    label: 'Project Roadmap',
    placeholder: 'e.g. 6-week roadmap for a mobile habit tracker app',
  },
  {
    id: 'learning_path',
    label: 'Learning Path',
    placeholder: 'e.g. Go from Python basics to building REST APIs in 8 weeks',
  },
  {
    id: 'goal_organizer',
    label: 'Goals & Deadlines',
    placeholder: 'e.g. Balance 3 university courses and an internship portfolio',
  },
];

function validateGeneratedPlan(raw: unknown): {
  title: string;
  targetDeadline: string;
  steps: PlanStepItem[];
  notesMarkdown: string;
} {
  const parsed = (typeof raw === 'string' ? extractAndParseJson(raw) : raw) as {
    title?: unknown;
    targetDeadline?: unknown;
    steps?: Array<{ text?: unknown; timeframe?: unknown }>;
    notes?: unknown;
  };
  const steps = Array.isArray(parsed.steps)
    ? parsed.steps
        .filter((s) => s && typeof s.text === 'string' && s.text.trim().length > 0)
        .map((s, idx) => ({
          id: `step_${Date.now()}_${idx}`,
          text: String(s.text).trim().slice(0, 300),
          timeframe: typeof s.timeframe === 'string' ? s.timeframe.trim().slice(0, 80) : '',
          completed: false,
        }))
    : [];

  if (steps.length === 0) {
    throw new Error('Generated plan did not contain actionable steps. Try refining your goal.');
  }

  return {
    title: typeof parsed.title === 'string' && parsed.title.trim() ? parsed.title.trim() : 'Action Plan',
    targetDeadline: typeof parsed.targetDeadline === 'string' ? parsed.targetDeadline.trim() : '',
    steps,
    notesMarkdown: typeof parsed.notes === 'string' ? parsed.notes.trim() : '',
  };
}

export function PlanModule({
  user,
  inferenceMode,
  providers,
  preferences,
  onOpenApiSettings,
}: PlanModuleProps) {
  const [initialDraft] = useState(() =>
    readDraft(DRAFT_STORAGE_KEYS.plan, {
      goalType: 'study_schedule' as PlanGoalType,
      goalPrompt: '',
      deadlineInput: '',
    })
  );

  const [goalType, setGoalType] = useState<PlanGoalType>(initialDraft.goalType);
  const [goalPrompt, setGoalPrompt] = useState(initialDraft.goalPrompt);
  const [deadlineInput, setDeadlineInput] = useState(initialDraft.deadlineInput);

  const [savedPlans, setSavedPlans] = useState<SavedPlanItem[]>(() => {
    try {
      const raw = window.localStorage.getItem(DRAFT_STORAGE_KEYS.plansLibrary);
      return raw ? (JSON.parse(raw) as SavedPlanItem[]) : [];
    } catch {
      return [];
    }
  });

  const [activePlan, setActivePlan] = useState<SavedPlanItem>(() => ({
    id: `plan_${Date.now()}`,
    title: 'Untitled Plan',
    goalType: 'study_schedule',
    targetDeadline: '',
    steps: [
      { id: 's1', text: 'Define your primary milestone and available hours per week', completed: false, timeframe: 'Day 1' },
      { id: 's2', text: 'Generate a tailored roadmap with NIMO or add custom steps below', completed: false, timeframe: 'Day 2' },
    ],
    notesMarkdown: '',
    updatedAt: Date.now(),
  }));

  const [newStepText, setNewStepText] = useState('');
  const [newStepTimeframe, setNewStepTimeframe] = useState('');
  const [selectedProviderId, setSelectedProviderId] = useState<string | null>(null);
  const [selectedModel, setSelectedModel] = useState<string | null>(null);

  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [fallbackNotice, setFallbackNotice] = useState<string | null>(null);
  const persistedPlanIdsRef = useRef<Set<string>>(new Set());

  useAutoSaveDraft(
    DRAFT_STORAGE_KEYS.plan,
    { goalType, goalPrompt, deadlineInput },
    200
  );

  useEffect(() => {
    try {
      window.localStorage.setItem(DRAFT_STORAGE_KEYS.plansLibrary, JSON.stringify(savedPlans));
    } catch {
      // Ignore storage errors
    }
  }, [savedPlans]);

  // Also sync Firestore plans (stored in createDrafts with category === 'plan') when signed in
  useEffect(() => {
    if (!user) {
      persistedPlanIdsRef.current.clear();
      return;
    }
    const q = query(
      collection(db, 'createDrafts'),
      where('ownerId', '==', user.uid),
      where('category', '==', 'plan')
    );
    const unsub = onSnapshot(q, (snap) => {
      const nextIds = new Set<string>();
      const cloudPlans: SavedPlanItem[] = [];
      snap.docs.forEach((d) => {
        nextIds.add(d.id);
        const data = d.data() as { title?: string; content?: string; updatedAt?: unknown };
        try {
          if (data.content && data.content.startsWith('{')) {
            const parsed = JSON.parse(data.content) as SavedPlanItem;
            cloudPlans.push({ ...parsed, id: d.id });
          }
        } catch {
          // Ignore non-JSON legacy plan drafts
        }
      });
      persistedPlanIdsRef.current = nextIds;
      if (cloudPlans.length > 0) {
        setSavedPlans((prev) => {
          const map = new Map<string, SavedPlanItem>();
          prev.forEach((p) => map.set(p.id, p));
          cloudPlans.forEach((p) => map.set(p.id, p));
          return Array.from(map.values()).sort((a, b) => b.updatedAt - a.updatedAt);
        });
      }
    });
    return () => unsub();
  }, [user]);

  const handleGeneratePlan = async () => {
    setErrorMsg(null);
    setStatusMessage(null);
    setFallbackNotice(null);
    if (!goalPrompt.trim()) {
      setErrorMsg('Describe your goal, project, or study target first.');
      return;
    }

    setLoading(true);
    const modeLabel = GOAL_TYPES.find((g) => g.id === goalType)?.label ?? 'Plan';
    const prompt = `Create a structured ${modeLabel} for the following goal.
Goal: ${goalPrompt.trim()}
Target Deadline: ${deadlineInput.trim() || 'Flexible'}

Respond strictly with valid JSON matching this schema:
{
  "title": "Concise plan title",
  "targetDeadline": "Target deadline string",
  "steps": [
    { "text": "Specific actionable step", "timeframe": "Day 1 / Week 1 / Phase 1" }
  ],
  "notes": "Key milestones, focus tips, and potential blockers"
}`;

    try {
      const result = await executeAiJson({
        module: 'plan',
        prompt,
        systemInstruction:
          'You are NIMO 2.0 Planning Assistant. Return strictly valid JSON with concrete, realistic, sequential steps.',
        overrideProviderId: selectedProviderId,
        overrideModel: selectedModel,
        inferenceMode,
        validate: validateGeneratedPlan,
      });

      const generated: SavedPlanItem = {
        id: `plan_${Date.now()}`,
        title: result.data.title,
        goalType,
        targetDeadline: result.data.targetDeadline || deadlineInput.trim(),
        steps: result.data.steps,
        notesMarkdown: result.data.notesMarkdown,
        updatedAt: Date.now(),
      };
      setActivePlan(generated);
      if (result.fallbackNotice) setFallbackNotice(result.fallbackNotice);
      recordRecentActivity('plan', generated.title, `${result.providerName} · ${generated.steps.length} steps`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to generate plan.');
    } finally {
      setLoading(false);
    }
  };

  const handleSavePlan = async () => {
    setSaving(true);
    setErrorMsg(null);
    setStatusMessage(null);
    const updated: SavedPlanItem = { ...activePlan, updatedAt: Date.now() };
    setActivePlan(updated);
    setSavedPlans((prev) => {
      const filtered = prev.filter((p) => p.id !== updated.id);
      return [updated, ...filtered];
    });

    if (user) {
      const isExisting = persistedPlanIdsRef.current.has(updated.id);
      const opType = isExisting ? OperationType.UPDATE : OperationType.CREATE;
      const safeTitle = (updated.title.trim() || 'Untitled Plan').slice(0, 160);
      const safeContent = JSON.stringify(updated).slice(0, 29500);
      try {
        await commitFirestoreWrite(
          isExisting
            ? updateDoc(doc(db, 'createDrafts', updated.id), {
                category: 'plan',
                title: safeTitle,
                content: safeContent,
                updatedAt: serverTimestamp(),
              })
            : setDoc(doc(db, 'createDrafts', updated.id), {
                ownerId: user.uid,
                category: 'plan',
                title: safeTitle,
                content: safeContent,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              }),
          opType,
          `createDrafts/${updated.id}`,
          (msg) => setErrorMsg(msg)
        );
        persistedPlanIdsRef.current.add(updated.id);
        setStatusMessage('Plan saved locally and synced to Firestore.');
      } catch (err) {
        setErrorMsg(formatFirestoreFailure(err, opType, `createDrafts/${updated.id}`));
      } finally {
        setSaving(false);
      }
    } else {
      setStatusMessage('Plan saved locally in browser storage.');
      setSaving(false);
    }
  };

  const handleDeletePlan = async (planId: string) => {
    setSavedPlans((prev) => prev.filter((p) => p.id !== planId));
    if (user) {
      try {
        await deleteDoc(doc(db, 'createDrafts', planId));
        persistedPlanIdsRef.current.delete(planId);
      } catch {
        // Ignore if local-only
      }
    }
  };

  const handleAddStep = () => {
    if (!newStepText.trim()) return;
    setActivePlan((prev) => ({
      ...prev,
      updatedAt: Date.now(),
      steps: [
        ...prev.steps,
        {
          id: `step_${Date.now()}`,
          text: newStepText.trim(),
          timeframe: newStepTimeframe.trim(),
          completed: false,
        },
      ],
    }));
    setNewStepText('');
    setNewStepTimeframe('');
  };

  const completedCount = activePlan.steps.filter((s) => s.completed).length;

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-[#F6F7F9] dark:bg-[#111317]">
      <ProviderSelectorBar
        module="plan"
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
        {/* Saved Plans Rail */}
        <aside className="lg:w-64 shrink-0 border-b lg:border-b-0 lg:border-r border-slate-200 dark:border-[#262B35] bg-white dark:bg-[#15181F] p-3 overflow-y-auto max-h-44 lg:max-h-none space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
              Saved Plans ({savedPlans.length})
            </span>
            <button
              type="button"
              onClick={() =>
                setActivePlan({
                  id: `plan_${Date.now()}`,
                  title: 'New Plan',
                  goalType,
                  targetDeadline: deadlineInput,
                  steps: [],
                  notesMarkdown: '',
                  updatedAt: Date.now(),
                })
              }
              className="inline-flex items-center gap-1 px-2 py-1 text-xs rounded-md border border-slate-200 dark:border-[#2E3440] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#222731]"
            >
              <Plus className="w-3 h-3" />
              <span>New</span>
            </button>
          </div>

          {savedPlans.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Generate or build a plan and click Save to keep it here.
            </p>
          ) : (
            <div className="space-y-1">
              {savedPlans.map((plan) => (
                <div
                  key={plan.id}
                  className={`group flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg ${
                    activePlan.id === plan.id
                      ? 'bg-slate-100 dark:bg-[#222731]'
                      : 'hover:bg-slate-50 dark:hover:bg-[#1C2029]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setActivePlan(plan)}
                    className="flex-1 min-w-0 text-left"
                  >
                    <p className="text-xs font-medium text-slate-800 dark:text-slate-200 truncate">
                      {plan.title}
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                      {plan.steps.filter((s) => s.completed).length}/{plan.steps.length} done
                    </p>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeletePlan(plan.id)}
                    aria-label={`Delete plan ${plan.title}`}
                    className="p-1 text-slate-400 hover:text-red-500 opacity-0 group-hover:opacity-100 transition-opacity"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </aside>

        {/* Main Planner Workspace */}
        <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-6 space-y-6">
          {/* Generator Card */}
          <div className="max-w-4xl mx-auto p-5 rounded-xl bg-white dark:bg-[#181B22] border border-slate-200 dark:border-[#2A303B] space-y-4">
            <div className="flex flex-wrap items-center gap-1.5">
              {GOAL_TYPES.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setGoalType(item.id)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
                    goalType === item.id
                      ? 'border-slate-900 dark:border-slate-200 bg-slate-900 dark:bg-slate-200 text-white dark:text-slate-900'
                      : 'border-slate-200 dark:border-[#2E3440] text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-[#222731]'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>

            <div className="grid sm:grid-cols-4 gap-3">
              <div className="sm:col-span-3">
                <AutoResizeTextarea
                  value={goalPrompt}
                  onChange={(e) => setGoalPrompt(e.target.value)}
                  placeholder={GOAL_TYPES.find((g) => g.id === goalType)?.placeholder}
                  rows={2}
                  maxHeightPx={120}
                  className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-[#2E3440] bg-slate-50 dark:bg-[#111317] text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-slate-400"
                />
              </div>
              <div className="space-y-2 flex flex-col justify-between">
                <input
                  type="text"
                  value={deadlineInput}
                  onChange={(e) => setDeadlineInput(e.target.value)}
                  placeholder="Deadline (e.g. 2 weeks)"
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-[#2E3440] bg-slate-50 dark:bg-[#111317] text-slate-900 dark:text-slate-100"
                />
                <button
                  type="button"
                  onClick={handleGeneratePlan}
                  disabled={loading}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-slate-900 dark:bg-slate-200 text-white dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-white disabled:opacity-50"
                >
                  {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                  <span>{loading ? 'Planning...' : 'Generate Plan'}</span>
                </button>
              </div>
            </div>

            {errorMsg && (
              <div className="p-3 rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300 flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{errorMsg}</span>
              </div>
            )}
          </div>

          {/* Interactive Editable Plan */}
          <div className="max-w-4xl mx-auto p-5 rounded-xl bg-white dark:bg-[#181B22] border border-slate-200 dark:border-[#2A303B] space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-[#262B35]">
              <div className="flex-1 min-w-[200px] space-y-1">
                <input
                  type="text"
                  aria-label="Plan title"
                  value={activePlan.title}
                  onChange={(e) =>
                    setActivePlan((prev) => ({ ...prev, title: e.target.value, updatedAt: Date.now() }))
                  }
                  className="w-full text-lg font-bold font-display bg-transparent text-slate-900 dark:text-slate-100 focus:outline-none"
                />
                <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500 dark:text-slate-400">
                  <span className="inline-flex items-center gap-1">
                    <CalendarRange className="w-3.5 h-3.5" />
                    <input
                      type="text"
                      aria-label="Target deadline"
                      value={activePlan.targetDeadline}
                      onChange={(e) =>
                        setActivePlan((prev) => ({
                          ...prev,
                          targetDeadline: e.target.value,
                          updatedAt: Date.now(),
                        }))
                      }
                      placeholder="Set target deadline"
                      className="bg-transparent border-b border-transparent focus:border-slate-400 focus:outline-none text-slate-700 dark:text-slate-300"
                    />
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">
                    {completedCount} of {activePlan.steps.length} steps complete
                  </span>
                </div>
              </div>

              <button
                type="button"
                onClick={handleSavePlan}
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-[#2E3440] text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-[#222731] disabled:opacity-50"
              >
                {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                <span>Save Plan</span>
              </button>
            </div>

            {statusMessage && (
              <p className="text-xs text-emerald-700 dark:text-emerald-400">{statusMessage}</p>
            )}

            <div className="space-y-2">
              {activePlan.steps.map((step, index) => (
                <div
                  key={step.id}
                  className="flex items-start gap-2.5 p-2.5 rounded-lg border border-slate-200/80 dark:border-[#262B35] bg-slate-50/70 dark:bg-[#13161C]"
                >
                  <button
                    type="button"
                    onClick={() =>
                      setActivePlan((prev) => ({
                        ...prev,
                        updatedAt: Date.now(),
                        steps: prev.steps.map((s) =>
                          s.id === step.id ? { ...s, completed: !s.completed } : s
                        ),
                      }))
                    }
                    aria-label={step.completed ? 'Mark step incomplete' : 'Mark step complete'}
                    className="mt-0.5 text-slate-600 dark:text-slate-300 shrink-0"
                  >
                    {step.completed ? (
                      <CheckSquare className="w-4 h-4 text-emerald-500" />
                    ) : (
                      <Square className="w-4 h-4" />
                    )}
                  </button>

                  <span className="text-xs font-mono text-slate-400 mt-1 tabular-nums shrink-0">
                    {String(index + 1).padStart(2, '0')}
                  </span>

                  <div className="flex-1 min-w-0 flex flex-col sm:flex-row sm:items-center gap-2">
                    <input
                      type="text"
                      value={step.text}
                      onChange={(e) =>
                        setActivePlan((prev) => ({
                          ...prev,
                          updatedAt: Date.now(),
                          steps: prev.steps.map((s) =>
                            s.id === step.id ? { ...s, text: e.target.value } : s
                          ),
                        }))
                      }
                      className={`flex-1 bg-transparent text-sm focus:outline-none ${
                        step.completed
                          ? 'line-through text-slate-400 dark:text-slate-500'
                          : 'text-slate-800 dark:text-slate-100'
                      }`}
                    />
                    <input
                      type="text"
                      value={step.timeframe ?? ''}
                      onChange={(e) =>
                        setActivePlan((prev) => ({
                          ...prev,
                          updatedAt: Date.now(),
                          steps: prev.steps.map((s) =>
                            s.id === step.id ? { ...s, timeframe: e.target.value } : s
                          ),
                        }))
                      }
                      placeholder="Timeframe"
                      className="sm:w-28 px-2 py-0.5 text-xs font-mono rounded bg-white dark:bg-[#181B22] border border-slate-200 dark:border-[#2E3440] text-slate-600 dark:text-slate-300"
                    />
                  </div>

                  <button
                    type="button"
                    onClick={() =>
                      setActivePlan((prev) => ({
                        ...prev,
                        updatedAt: Date.now(),
                        steps: prev.steps.filter((s) => s.id !== step.id),
                      }))
                    }
                    aria-label="Remove step"
                    className="p-1 text-slate-400 hover:text-red-500 shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>

            {/* Add custom step */}
            <div className="flex flex-col sm:flex-row gap-2 pt-2">
              <input
                type="text"
                value={newStepText}
                onChange={(e) => setNewStepText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddStep();
                  }
                }}
                placeholder="Add a custom step..."
                className="flex-1 px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-[#2E3440] bg-slate-50 dark:bg-[#111317] text-slate-900 dark:text-slate-100"
              />
              <input
                type="text"
                value={newStepTimeframe}
                onChange={(e) => setNewStepTimeframe(e.target.value)}
                placeholder="Timeframe (optional)"
                className="sm:w-36 px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-[#2E3440] bg-slate-50 dark:bg-[#111317] text-slate-900 dark:text-slate-100"
              />
              <button
                type="button"
                onClick={handleAddStep}
                className="inline-flex items-center justify-center gap-1 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-[#2E3440] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#222731]"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Step</span>
              </button>
            </div>

            {/* Editable Notes */}
            <div className="space-y-1.5 pt-2">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                Milestones &amp; Notes
              </label>
              <AutoResizeTextarea
                value={activePlan.notesMarkdown}
                onChange={(e) =>
                  setActivePlan((prev) => ({
                    ...prev,
                    notesMarkdown: e.target.value,
                    updatedAt: Date.now(),
                  }))
                }
                placeholder="Capture strategy notes, dependencies, or deadlines..."
                rows={3}
                maxHeightPx={180}
                className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-[#2E3440] bg-slate-50 dark:bg-[#111317] text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
