export type SessionTab =
  | 'dashboard'
  | 'chat'
  | 'learn'
  | 'code'
  | 'plan'
  | 'create'
  | 'studio'
  | 'settings';
export type AiModuleId = 'chat' | 'learn' | 'code' | 'plan' | 'create';
export type LearnSubMode = 'language' | 'general';
export type CreateSubMode = 'write' | 'brainstorm' | 'code';
export type CreateDraftCategory = 'writing' | 'rewrite' | 'brainstorm' | 'plan';
export type ProficiencyLevel = 'Beginner' | 'Intermediate' | 'Advanced';
export type QuizQuestionTypePreference = 'mcq' | 'short' | 'mixed';

export type ProviderKind =
  | 'gemini'
  | 'openai'
  | 'nvidia_nim'
  | 'groq'
  | 'ollama'
  | 'openai_compatible'
  | 'custom';

export type ProviderConnectionStatus = 'untested' | 'testing' | 'connected' | 'error';
export type FallbackPolicy = 'disabled' | 'ask' | 'auto';
export type ResponseLengthPreference = 'concise' | 'balanced' | 'detailed';

export interface ProviderModelOption {
  id: string;
  label: string;
  ownedBy?: string;
}

export interface ProviderConfig {
  id: string;
  name: string;
  kind: ProviderKind;
  baseUrl: string;
  model: string;
  secretEnvVar: string;
  temperature: number;
  maxTokens: number;
  enabled: boolean;
  connectionStatus: ProviderConnectionStatus;
  lastCheckedAt?: number;
  lastError?: string | null;
  availableModels?: ProviderModelOption[];
}

export interface AiPreferences {
  defaultProviderId: string;
  moduleProviders: Record<AiModuleId, string | null>;
  fallbackPolicy: FallbackPolicy;
  fallbackProviderId: string | null;
  offlineMode: boolean;
  preferLocal: boolean;
  streamingEnabled: boolean;
  temperature: number;
  responseLength: ResponseLengthPreference;
  languagePreference: string;
}

export interface ServerSecretStatus {
  envVar: string;
  configured: boolean;
  maskedPreview: string;
}

export interface PlanStepItem {
  id: string;
  text: string;
  completed: boolean;
  timeframe?: string;
}

export type PlanGoalType =
  | 'study_schedule'
  | 'task_breakdown'
  | 'project_roadmap'
  | 'learning_path'
  | 'goal_organizer';

export interface SavedPlanItem {
  id: string;
  title: string;
  goalType: PlanGoalType;
  targetDeadline: string;
  steps: PlanStepItem[];
  notesMarkdown: string;
  updatedAt: number;
}

export interface RecentActivityItem {
  id: string;
  module: AiModuleId;
  title: string;
  detail: string;
  timestamp: number;
}

export type InferenceModePreference =
  | 'prefer_on_device'
  | 'only_on_device'
  | 'prefer_in_cloud'
  | 'only_in_cloud';

export type LegacyChatModelMode = 'fast' | 'balanced' | 'thinking' | 'vision';
export type ChatModelMode = InferenceModePreference | LegacyChatModelMode;

export type HybridInferenceSource = 'on_device' | 'in_cloud';
export type SdkInferenceSource = 'ON_DEVICE' | 'IN_CLOUD';
export type MessageInferenceSource = HybridInferenceSource | 'server_multimodal' | 'user';

export type OnDeviceAvailabilityState =
  | 'available'
  | 'downloadable'
  | 'downloading'
  | 'unavailable'
  | 'unsupported';

export type AppCheckStatus =
  | 'active-recaptcha-v3'
  | 'active-recaptcha-enterprise'
  | 'unconfigured-site-key'
  | 'error';

export interface HybridRuntimeStatus {
  browserSupported: boolean;
  onDeviceAvailability: OnDeviceAvailabilityState;
  online: boolean;
  downloadProgress: number | null;
  isDownloading: boolean;
  isInitializing: boolean;
  deviceModelReady: boolean;
  appCheckStatus: AppCheckStatus;
  appCheckError?: string | null;
  cloudModel: string;
  lastInferenceSource: SdkInferenceSource | null;
  lastModelUsed: string | null;
  lastLatencyMs: number | null;
  lastGenerationWasColdStart: boolean | null;
  initDurationMs: number | null;
  readyDurationMs: number | null;
  coldStartMs: number | null;
  warmStartMs: number | null;
  activeRequests: number;
  activeInferenceMode: InferenceModePreference | null;
  lastError: string | null;
}

export interface HybridGenerationResult {
  text: string;
  inferenceSource: HybridInferenceSource;
  sdkInferenceSource: SdkInferenceSource;
  modelUsed: string;
  latencyMs: number;
  modeUsed: InferenceModePreference;
  coldStart?: boolean;
}

export interface OfflineSelfTestStep {
  step: number;
  label: string;
  status: 'pass' | 'fail' | 'info' | 'blocked';
  detail: string;
}

export interface OfflineSelfTestResult {
  passed: boolean;
  unsupportedReason?: string;
  sdkInferenceSource: SdkInferenceSource | null;
  fallbackAttempted: boolean;
  promptLatencyMs: number | null;
  responsePreview: string;
  steps: OfflineSelfTestStep[];
}

export interface UserProfile {
  uid: string;
  displayName: string;
  photoURL?: string;
  preferredTheme: 'light' | 'dark';
  targetLanguage: string;
  proficiencyLevel: ProficiencyLevel;
}

export interface ChatThread {
  id: string;
  ownerId: string;
  title: string;
  modelMode: ChatModelMode;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ChatMessage {
  id: string;
  ownerId: string;
  threadId: string;
  role: 'user' | 'assistant';
  content: string;
  modelUsed: string;
  inferenceSource?: MessageInferenceSource;
  latencyMs?: number;
  hasImage: boolean;
  imagePreview?: string;
  createdAt?: unknown;
}

export interface VocabItem {
  id: string;
  ownerId: string;
  language: string;
  level: ProficiencyLevel;
  term: string;
  translation: string;
  phonetic: string;
  exampleSentence: string;
  exampleTranslation: string;
  mastered: boolean;
  createdAt?: unknown;
}

export interface ListeningQuestion {
  question: string;
  options: string[];
  correctIndex: number;
  explanation: string;
}

export interface ListeningExercise {
  title: string;
  passageText: string;
  questions: ListeningQuestion[];
}

export interface LanguageConversationReply {
  replyTargetLanguage: string;
  replyEnglishTranslation: string;
  gentleCorrection: string;
  followUpPrompt: string;
}

export interface PronunciationEvaluation {
  transcriptObserved: string;
  accuracyScore: number;
  pronunciationFeedback: string;
  phoneticGuide: string;
  corrections: string[];
  practiceTip: string;
  modelUsed?: string;
}

export interface StudyNote {
  id: string;
  ownerId: string;
  subject: string;
  title: string;
  summaryMarkdown: string;
  createdAt?: unknown;
}

export interface QuizQuestion {
  id: string;
  type: 'mcq' | 'short';
  prompt: string;
  options?: string[];
  correctIndex?: number;
  sampleAnswer?: string;
  explanation: string;
}

export interface GeneratedQuiz {
  title: string;
  questions: QuizQuestion[];
}

export interface ShortAnswerGrade {
  isCorrect: boolean;
  feedback: string;
}

export interface QuizAttempt {
  id: string;
  ownerId: string;
  topic: string;
  difficulty: ProficiencyLevel;
  score: number;
  totalQuestions: number;
  summaryText: string;
  questions?: QuizQuestion[];
  mcqSelections?: Record<string, number>;
  shortAnswers?: Record<string, string>;
  shortGrades?: Record<string, ShortAnswerGrade>;
  createdAt?: unknown;
}

export interface CodeSnippet {
  id: string;
  ownerId: string;
  title: string;
  language: string;
  code: string;
  lastOutput: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface CreateDraft {
  id: string;
  ownerId: string;
  category: CreateDraftCategory;
  title: string;
  content: string;
  inferenceSource?: HybridInferenceSource;
  createdAt?: unknown;
  updatedAt?: unknown;
}
