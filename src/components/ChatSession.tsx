import React, { useEffect, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  AlertCircle,
  Check,
  ChevronDown,
  Copy,
  History,
  ImagePlus,
  Keyboard,
  Loader2,
  MessageSquarePlus,
  Mic,
  PanelLeftClose,
  PanelLeftOpen,
  Pencil,
  PhoneCall,
  RefreshCw,
  Search,
  Send,
  Square,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  commitFirestoreWrite,
  db,
  formatFirestoreFailure,
  OperationType,
} from '../firebase';
import {
  cancelHybridRequest,
  isCancelledError,
  subscribeHybridRuntimeStatus,
} from '../services/hybridAi';
import {
  executeAiGeneration,
  getGatewaySnapshot,
  recordRecentActivity,
} from '../services/providerGateway';
import {
  AiPreferences,
  ChatMessage,
  ChatThread,
  HybridInferenceSource,
  InferenceModePreference,
  ProviderConfig,
} from '../types';
import {
  ActiveRecording,
  playBrowserSpeechFallback,
  playGeminiTTS,
  startMicRecording,
  stopCurrentAudio,
  transcribeAudioClip,
} from '../utils/audio';
import {
  DRAFT_STORAGE_KEYS,
  readDraft,
  useAutoSaveDraft,
} from '../utils/draftStorage';
import {
  getTimestampMillis,
  sortByMostRecentTimestamp,
} from '../utils/historyUtils';
import { AutoResizeTextarea } from './AutoResizeTextarea';
import { InferenceBadge } from './InferenceBadge';
import { LiveVoiceModal } from './LiveVoiceModal';
import { MarkdownRenderer } from './MarkdownRenderer';
import { ProviderSelectorBar } from './ProviderSelectorBar';

interface ChatSessionProps {
  user: User | null;
  onRequireSignIn: () => void;
  inferenceMode: InferenceModePreference;
  onOpenHybridSettings: () => void;
  providers?: ProviderConfig[];
  preferences?: AiPreferences;
  onOpenApiSettings?: () => void;
}

const STARTER_PROMPTS = [
  'Explain how async/await works in JavaScript with a clean example.',
  'Create a 5-day Spanish travel phrase practice plan for me.',
  'Walk me through solving quadratic equations step by step.',
];

function formatMessageTime(ts: unknown): string {
  const ms = getTimestampMillis(ts);
  if (!ms) return '';
  return new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function formatThreadDate(ts: unknown): string {
  const ms = getTimestampMillis(ts);
  if (!ms) return '';
  return new Date(ms).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
  });
}

export function ChatSession({
  user,
  onRequireSignIn,
  inferenceMode,
  onOpenHybridSettings,
  providers,
  preferences,
  onOpenApiSettings,
}: ChatSessionProps) {
  const gatewaySnapshot = getGatewaySnapshot();
  const effectiveProviders = providers ?? gatewaySnapshot.providers;
  const effectivePreferences = preferences ?? gatewaySnapshot.preferences;
  const [initialChatDraft] = useState(() =>
    readDraft(DRAFT_STORAGE_KEYS.chat, {
      input: '',
      activeThreadId: null as string | null,
    })
  );

  const [threads, setThreads] = useState<ChatThread[]>([]);
  const [threadsLoaded, setThreadsLoaded] = useState(() => !user);
  const [activeThreadId, setActiveThreadId] = useState<string | null>(
    () => initialChatDraft.activeThreadId
  );
  const restoredThreadIdRef = useRef<string | null>(initialChatDraft.activeThreadId);
  const justCreatedThreadIdRef = useRef<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [guestMessages, setGuestMessages] = useState<ChatMessage[]>([]);
  const [guestThreadTitle, setGuestThreadTitle] = useState('Guest Chat');

  // History Notice Board visibility & Gemini-inspired sliding drawer state
  const [desktopHistoryOpen, setDesktopHistoryOpen] = useState(true);
  const [mobileThreadsOpen, setMobileThreadsOpen] = useState(false);
  const [promptBarHidden, setPromptBarHidden] = useState(false);

  // Chat search & message indexing
  const [searchQuery, setSearchQuery] = useState('');
  const [threadMessageCache, setThreadMessageCache] = useState<Record<string, string[]>>({});
  const indexedThreadIdsRef = useRef<Set<string>>(new Set());

  // Inline thread rename state
  const [editingThreadId, setEditingThreadId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState('');
  const [savingRename, setSavingRename] = useState(false);

  const [input, setInput] = useState(() =>
    typeof initialChatDraft.input === 'string' ? initialChatDraft.input : ''
  );
  const [attachedImage, setAttachedImage] = useState<{
    base64: string;
    mimeType: string;
    previewUrl: string;
  } | null>(null);

  const [sending, setSending] = useState(false);
  const [recording, setRecording] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [speakingMessageId, setSpeakingMessageId] = useState<string | null>(null);
  const [copiedMessageId, setCopiedMessageId] = useState<string | null>(null);
  const [ttsSpeed, setTtsSpeed] = useState<number>(1.0);
  const [liveOpen, setLiveOpen] = useState(false);

  const [errorState, setErrorState] = useState<{
    message: string;
    lastPrompt?: string;
    lastImage?: { base64: string; mimeType: string; previewUrl: string };
  } | null>(null);
  const [ttsFallbackNotice, setTtsFallbackNotice] = useState<string | null>(null);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);
  const [selectedProviderId, setSelectedProviderId] = useState<string | null>(null);
  const [selectedModel, setSelectedModel] = useState<string | null>(null);
  const [providerNotice, setProviderNotice] = useState<string | null>(null);
  const [pendingFallback, setPendingFallback] = useState<{
    failedName: string;
    reason: string;
    fallbackName: string;
    resolve: (approved: boolean) => void;
  } | null>(null);
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  const activeRecordingRef = useRef<ActiveRecording | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const activeThreadButtonRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    return subscribeHybridRuntimeStatus((s) => setIsOnline(s.online));
  }, []);

  useAutoSaveDraft(DRAFT_STORAGE_KEYS.chat, {
    input,
    activeThreadId: activeThreadId ?? restoredThreadIdRef.current,
  });

  // Sync user chat threads from Firestore
  useEffect(() => {
    if (!user) {
      setThreads([]);
      setThreadsLoaded(true);
      setActiveThreadId(null);
      setMessages([]);
      setThreadMessageCache({});
      indexedThreadIdsRef.current.clear();
      return;
    }

    setThreadsLoaded(false);
    const q = query(collection(db, 'chatThreads'), where('ownerId', '==', user.uid));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const rawList = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<ChatThread, 'id'>),
        }));
        const list = sortByMostRecentTimestamp(rawList);
        setThreads(list);
        setThreadsLoaded(true);
        setActiveThreadId((prev) => {
          const candidate = prev || restoredThreadIdRef.current;
          restoredThreadIdRef.current = null;
          if (candidate && list.some((t) => t.id === candidate)) return candidate;
          return list[0]?.id || null;
        });
      },
      (err) => {
        setThreadsLoaded(true);
        setErrorState({
          message: formatFirestoreFailure(err, OperationType.LIST, 'chatThreads'),
        });
      }
    );

    return () => unsub();
  }, [user]);

  // Sync active thread messages from Firestore & cache text for search
  useEffect(() => {
    if (!user || !activeThreadId) {
      setMessages([]);
      return;
    }

    const path = `chatThreads/${activeThreadId}/messages`;
    const q = query(collection(db, path), where('ownerId', '==', user.uid));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<ChatMessage, 'id'>) }))
          .sort((a, b) => getTimestampMillis(a.createdAt) - getTimestampMillis(b.createdAt));
        setMessages(list);
        indexedThreadIdsRef.current.add(activeThreadId);
        setThreadMessageCache((prev) => ({
          ...prev,
          [activeThreadId]: list.map((m) => m.content),
        }));
      },
      (err) => {
        setErrorState({
          message: formatFirestoreFailure(err, OperationType.LIST, path),
        });
      }
    );

    return () => unsub();
  }, [user, activeThreadId]);

  // Index remaining threads' messages lazily when user searches in chat history
  useEffect(() => {
    const trimmed = searchQuery.trim();
    if (!user || !trimmed) return;
    const uncached = threads.filter((t) => !indexedThreadIdsRef.current.has(t.id));
    if (uncached.length === 0) return;

    let cancelled = false;
    const indexThreads = async () => {
      for (const t of uncached.slice(0, 20)) {
        if (cancelled) break;
        indexedThreadIdsRef.current.add(t.id);
        try {
          const snap = await getDocs(
            query(collection(db, `chatThreads/${t.id}/messages`), where('ownerId', '==', user.uid))
          );
          if (cancelled) break;
          const texts = snap.docs.map((d) => String((d.data() as { content?: string }).content || ''));
          setThreadMessageCache((prev) => ({
            ...prev,
            [t.id]: texts,
          }));
        } catch {
          // Allow retry later if transient
          indexedThreadIdsRef.current.delete(t.id);
        }
      }
    };
    void indexThreads();
    return () => {
      cancelled = true;
    };
  }, [user, searchQuery, threads]);

  const displayedMessages = user ? messages : guestMessages;

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [displayedMessages.length, sending]);

  useEffect(() => {
    return () => {
      stopCurrentAudio();
      activeRecordingRef.current?.cancel();
    };
  }, []);

  const createNewThread = async () => {
    setErrorState(null);
    setMobileThreadsOpen(false);
    setEditingThreadId(null);
    if (!user) {
      setGuestMessages([]);
      setGuestThreadTitle('Guest Chat');
      return null;
    }
    const threadRef = doc(collection(db, 'chatThreads'));
    try {
      justCreatedThreadIdRef.current = threadRef.id;
      const writeRes = await commitFirestoreWrite(
        setDoc(threadRef, {
          ownerId: user.uid,
          title: 'New Nimo Chat',
          modelMode: inferenceMode,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }),
        OperationType.CREATE,
        `chatThreads/${threadRef.id}`,
        (msg) => setErrorState({ message: msg })
      );
      if (writeRes.offlineQueued) {
        setSyncNotice('Created thread offline — queued to sync with Firestore on reconnect.');
      }
      setActiveThreadId(threadRef.id);
      return threadRef.id;
    } catch (err) {
      justCreatedThreadIdRef.current = null;
      setErrorState({
        message: formatFirestoreFailure(err, OperationType.CREATE, `chatThreads/${threadRef.id}`),
      });
      return null;
    }
  };

  const handleDeleteThread = async (threadId: string) => {
    if (!user) return;
    try {
      const msgsSnap = await getDocs(
        query(collection(db, `chatThreads/${threadId}/messages`), where('ownerId', '==', user.uid))
      );
      for (const mDoc of msgsSnap.docs) {
        await commitFirestoreWrite(
          deleteDoc(mDoc.ref),
          OperationType.DELETE,
          `chatThreads/${threadId}/messages/${mDoc.id}`
        );
      }
      await commitFirestoreWrite(
        deleteDoc(doc(db, 'chatThreads', threadId)),
        OperationType.DELETE,
        `chatThreads/${threadId}`,
        (msg) => setErrorState({ message: msg })
      );
      if (activeThreadId === threadId) {
        setActiveThreadId(null);
      }
      if (editingThreadId === threadId) {
        setEditingThreadId(null);
      }
    } catch (err) {
      setErrorState({
        message: formatFirestoreFailure(err, OperationType.DELETE, `chatThreads/${threadId}`),
      });
    }
  };

  const startEditingThread = (threadId: string, currentTitle: string) => {
    setEditingThreadId(threadId);
    setEditingTitle(currentTitle);
  };

  const cancelEditingThread = () => {
    setEditingThreadId(null);
    setEditingTitle('');
  };

  const handleRenameThread = async (threadId: string) => {
    const cleanTitle = editingTitle.trim().slice(0, 140);
    if (!cleanTitle) {
      cancelEditingThread();
      return;
    }

    if (!user) {
      setGuestThreadTitle(cleanTitle);
      cancelEditingThread();
      return;
    }

    const existing = threads.find((t) => t.id === threadId);
    const validModelMode: InferenceModePreference =
      existing?.modelMode === 'prefer_on_device' ||
      existing?.modelMode === 'only_on_device' ||
      existing?.modelMode === 'prefer_in_cloud' ||
      existing?.modelMode === 'only_in_cloud'
        ? existing.modelMode
        : inferenceMode;

    setSavingRename(true);
    try {
      const writeRes = await commitFirestoreWrite(
        updateDoc(doc(db, 'chatThreads', threadId), {
          title: cleanTitle,
          modelMode: validModelMode,
          updatedAt: serverTimestamp(),
        }),
        OperationType.UPDATE,
        `chatThreads/${threadId}`,
        (msg) => setErrorState({ message: msg })
      );
      if (writeRes.offlineQueued) {
        setSyncNotice('Renamed thread offline — queued to sync with Firestore on reconnect.');
      }
      setThreads((prev) =>
        prev.map((t) => (t.id === threadId ? { ...t, title: cleanTitle } : t))
      );
      cancelEditingThread();
    } catch (err) {
      setErrorState({
        message: formatFirestoreFailure(err, OperationType.UPDATE, `chatThreads/${threadId}`),
      });
    } finally {
      setSavingRename(false);
    }
  };

  const historyScrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!justCreatedThreadIdRef.current) return;
    if (threads.some((t) => t.id === justCreatedThreadIdRef.current)) {
      justCreatedThreadIdRef.current = null;
      requestAnimationFrame(() => {
        historyScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
      });
    }
  }, [threads]);

  const ensureValidSelectionOnHistoryOpen = () => {
    if (user && threads.length > 0) {
      if (!activeThreadId || !threads.some((t) => t.id === activeThreadId)) {
        setActiveThreadId(threads[0].id);
        setTimeout(() => {
          historyScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
        }, 90);
      } else if (threads[0]?.id === activeThreadId) {
        setTimeout(() => {
          historyScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
        }, 90);
      } else {
        setTimeout(() => {
          activeThreadButtonRef.current?.scrollIntoView({
            block: 'nearest',
            behavior: 'smooth',
          });
        }, 90);
      }
    } else {
      setTimeout(() => {
        historyScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
      }, 90);
    }
  };

  const toggleDesktopHistory = () => {
    setDesktopHistoryOpen((prev) => {
      const next = !prev;
      if (next) ensureValidSelectionOnHistoryOpen();
      return next;
    });
  };

  const openMobileHistory = () => {
    ensureValidSelectionOnHistoryOpen();
    setMobileThreadsOpen(true);
  };

  const handleImageSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setErrorState({ message: 'Please select an image file (PNG, JPG, WebP).' });
      return;
    }
    if (file.size > 4 * 1024 * 1024) {
      setErrorState({ message: 'Image must be smaller than 4 MB.' });
      return;
    }
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const base64 = result.includes(',') ? result.split(',')[1] : '';
      if (base64) {
        setAttachedImage({
          base64,
          mimeType: file.type,
          previewUrl: result,
        });
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const toggleVoiceRecording = async () => {
    setErrorState(null);
    if (!recording && !isOnline) {
      setErrorState({
        message:
          'Voice dictation (Speech-to-Text) requires an active internet connection. Type your prompt below to continue offline.',
      });
      return;
    }
    if (recording && activeRecordingRef.current) {
      setRecording(false);
      setTranscribing(true);
      try {
        const clip = await activeRecordingRef.current.stop();
        activeRecordingRef.current = null;
        const { transcript } = await transcribeAudioClip(clip.base64, clip.mimeType);
        if (transcript) {
          setInput((prev) => (prev.trim() ? `${prev.trim()} ${transcript}` : transcript));
        } else {
          setErrorState({ message: 'No speech detected in the recording. Try speaking again.' });
        }
      } catch (err) {
        setErrorState({
          message: err instanceof Error ? err.message : 'Speech transcription failed.',
        });
      } finally {
        setTranscribing(false);
      }
      return;
    }

    try {
      const rec = await startMicRecording();
      activeRecordingRef.current = rec;
      setRecording(true);
    } catch (err) {
      setErrorState({
        message: err instanceof Error ? err.message : 'Unable to start microphone.',
      });
    }
  };

  const generateAndStoreReply = async (options: {
    promptText: string;
    history: Array<{ role: 'user' | 'assistant'; content: string }>;
    image: { base64: string; mimeType: string; previewUrl: string } | null;
    threadId: string | null;
    skipUserAppend?: boolean;
  }) => {
    const { promptText, history, image, threadId, skipUserAppend } = options;

    if (!skipUserAppend) {
      if (user && threadId) {
        const msgPath = `chatThreads/${threadId}/messages`;
        const userMsgRef = doc(collection(db, msgPath));
        try {
          const userWrite = await commitFirestoreWrite(
            setDoc(userMsgRef, {
              ownerId: user.uid,
              threadId,
              role: 'user',
              content: promptText.slice(0, 25000),
              modelUsed: 'user',
              inferenceSource: 'user',
              hasImage: Boolean(image),
              createdAt: serverTimestamp(),
            }),
            OperationType.CREATE,
            `${msgPath}/${userMsgRef.id}`,
            (msg) => setErrorState({ message: msg })
          );
          if (userWrite.offlineQueued) {
            setSyncNotice('Offline — messages are cached locally and will sync to Firestore on reconnect.');
          }
          const existingTitle = threads.find((t) => t.id === threadId)?.title;
          const newTitle =
            existingTitle && existingTitle !== 'New Nimo Chat'
              ? existingTitle
              : displayedMessages.length === 0
                ? promptText.slice(0, 80) || 'Image Analysis'
                : existingTitle || 'Nimo Chat';
          await commitFirestoreWrite(
            updateDoc(doc(db, 'chatThreads', threadId), {
              title: newTitle.slice(0, 140),
              modelMode: inferenceMode,
              updatedAt: serverTimestamp(),
            }),
            OperationType.UPDATE,
            `chatThreads/${threadId}`
          );
        } catch (err) {
          setSending(false);
          setErrorState({
            message: formatFirestoreFailure(err, OperationType.WRITE, msgPath),
            lastPrompt: promptText,
            lastImage: image || undefined,
          });
          return;
        }
      } else {
        setGuestMessages((prev) => [
          ...prev,
          {
            id: `guest-u-${Date.now()}`,
            ownerId: 'guest',
            threadId: 'guest',
            role: 'user',
            content: promptText,
            modelUsed: 'user',
            inferenceSource: 'user',
            hasImage: Boolean(image),
            imagePreview: image?.previewUrl,
            createdAt: Date.now(),
          },
        ]);
      }
    }

    const effectiveMode: InferenceModePreference = inferenceMode;

    try {
      const result = await executeAiGeneration({
        module: 'chat',
        prompt: promptText,
        history,
        inferenceMode: effectiveMode,
        overrideProviderId: selectedProviderId,
        overrideModel: selectedModel,
        stream: true,
        systemInstruction:
          'You are Nimo, a sharp, accurate, and encouraging AI companion. Give clear, structured responses with markdown and fenced code blocks when helpful.',
        image: image ? { base64: image.base64, mimeType: image.mimeType } : undefined,
        onConfirmFallback: (failedName, reason, fallbackName) =>
          new Promise<boolean>((resolve) => {
            setPendingFallback({ failedName, reason, fallbackName, resolve });
          }),
      });

      if (result.fallbackNotice) {
        setProviderNotice(result.fallbackNotice);
      }
      recordRecentActivity(
        'chat',
        promptText.slice(0, 60) || 'Chat prompt',
        `${result.providerName} · ${result.modelUsed}`
      );

      const replyText =
        (result.text || '').slice(0, 25000) || 'No text was generated for this request.';
      const usedModel = result.modelUsed.slice(0, 64);
      const source: HybridInferenceSource = result.inferenceSource;

      if (user && threadId) {
        const msgPath = `chatThreads/${threadId}/messages`;
        const replyRef = doc(collection(db, msgPath));
        try {
          const replyWrite = await commitFirestoreWrite(
            setDoc(replyRef, {
              ownerId: user.uid,
              threadId,
              role: 'assistant',
              content: replyText,
              modelUsed: usedModel,
              inferenceSource: source,
              latencyMs: result.latencyMs,
              hasImage: false,
              createdAt: serverTimestamp(),
            }),
            OperationType.CREATE,
            `${msgPath}/${replyRef.id}`,
            (msg) => setErrorState({ message: msg })
          );
          if (replyWrite.offlineQueued) {
            setSyncNotice('Offline — messages are cached locally and will sync to Firestore on reconnect.');
          }
          const currentTitle = threads.find((t) => t.id === threadId)?.title;
          await commitFirestoreWrite(
            updateDoc(doc(db, 'chatThreads', threadId), {
              title: (
                currentTitle && currentTitle !== 'New Nimo Chat'
                  ? currentTitle
                  : promptText.slice(0, 80) || 'Nimo Chat'
              ).slice(0, 140),
              modelMode: inferenceMode,
              updatedAt: serverTimestamp(),
            }),
            OperationType.UPDATE,
            `chatThreads/${threadId}`
          );
        } catch (err) {
          setErrorState({
            message: formatFirestoreFailure(err, OperationType.CREATE, msgPath),
          });
        }
      } else {
        setGuestMessages((prev) => [
          ...prev,
          {
            id: `guest-a-${Date.now()}`,
            ownerId: 'guest',
            threadId: 'guest',
            role: 'assistant',
            content: replyText,
            modelUsed: usedModel,
            inferenceSource: source,
            latencyMs: result.latencyMs,
            hasImage: false,
            createdAt: Date.now(),
          },
        ]);
      }
    } catch (err) {
      if (isCancelledError(err)) {
        setTtsFallbackNotice('Inference cancelled.');
      } else {
        setErrorState({
          message: err instanceof Error ? err.message : 'Unable to generate response.',
          lastPrompt: promptText,
          lastImage: image || undefined,
        });
      }
    } finally {
      setSending(false);
    }
  };

  const sendMessage = async (overridePrompt?: string) => {
    if (sending) return;
    const promptText = (overridePrompt ?? input).trim();
    const currentImage = attachedImage;
    if (!promptText && !currentImage) return;

    setErrorState(null);
    setSending(true);
    if (!overridePrompt) {
      setInput('');
      setAttachedImage(null);
    }

    let threadId = activeThreadId;
    if (user && !threadId) {
      threadId = await createNewThread();
    }

    const userContent = promptText || 'Analyze this attached image.';
    const historyForAi = displayedMessages.map((m) => ({
      role: m.role,
      content: m.content,
    }));

    await generateAndStoreReply({
      promptText: userContent,
      history: historyForAi,
      image: currentImage,
      threadId,
    });
  };

  const regenerateLastResponse = async () => {
    if (sending || displayedMessages.length === 0) return;
    const lastUserIndex = [...displayedMessages]
      .reverse()
      .findIndex((m) => m.role === 'user');
    if (lastUserIndex === -1) return;
    const actualUserIdx = displayedMessages.length - 1 - lastUserIndex;
    const lastUserMsg = displayedMessages[actualUserIdx];
    const historyBefore = displayedMessages
      .slice(0, actualUserIdx)
      .map((m) => ({ role: m.role, content: m.content }));

    setErrorState(null);
    setSending(true);
    await generateAndStoreReply({
      promptText: lastUserMsg.content,
      history: historyBefore,
      image: null,
      threadId: activeThreadId,
      skipUserAppend: true,
    });
  };

  const handleCopyMessage = async (msg: ChatMessage) => {
    try {
      await navigator.clipboard.writeText(msg.content);
      setCopiedMessageId(msg.id);
      setTimeout(() => setCopiedMessageId(null), 1600);
    } catch {
      // Clipboard unavailable
    }
  };

  const handleSpeakMessage = async (msg: ChatMessage) => {
    setTtsFallbackNotice(null);
    if (speakingMessageId === msg.id) {
      stopCurrentAudio();
      setSpeakingMessageId(null);
      return;
    }
    setSpeakingMessageId(msg.id);
    if (!isOnline) {
      setTtsFallbackNotice(
        'Cloud Gemini TTS requires internet access. Playing browser speech synthesis if available.'
      );
      try {
        playBrowserSpeechFallback({
          text: msg.content.slice(0, 600),
          language: 'English',
          speed: ttsSpeed,
          onEnd: () => setSpeakingMessageId(null),
        });
      } catch {
        setSpeakingMessageId(null);
      }
      return;
    }
    try {
      await playGeminiTTS({
        text: msg.content,
        speed: ttsSpeed,
        onEnd: () => setSpeakingMessageId(null),
      });
    } catch (err) {
      setSpeakingMessageId(null);
      setTtsFallbackNotice(
        `${err instanceof Error ? err.message : 'TTS failed.'} Trying browser speech fallback.`
      );
      try {
        playBrowserSpeechFallback({
          text: msg.content.slice(0, 600),
          language: 'English',
          speed: ttsSpeed,
          onEnd: () => setSpeakingMessageId(null),
        });
      } catch {
        // Browser speech unavailable
      }
    }
  };

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const filteredThreads = threads
    .map((thread) => {
      if (!normalizedQuery) {
        return { thread, matchSnippet: null as string | null };
      }
      const titleMatch = thread.title.toLowerCase().includes(normalizedQuery);
      const cachedTexts = threadMessageCache[thread.id] || [];
      const matchedMsg = cachedTexts.find((txt) => txt.toLowerCase().includes(normalizedQuery));
      if (!titleMatch && !matchedMsg) return null;
      return {
        thread,
        matchSnippet: !titleMatch && matchedMsg ? matchedMsg : null,
      };
    })
    .filter((item): item is { thread: ChatThread; matchSnippet: string | null } => item !== null);

  const activeThread = threads.find((t) => t.id === activeThreadId) || null;
  const activeConversationTitle = user
    ? activeThread?.title || 'New Conversation'
    : guestThreadTitle;

  const threadListContent = (
    <div className="flex flex-col h-fit max-h-full w-72 md:w-68 shrink-0 bg-white dark:bg-[#15181F] border-r border-b border-slate-200 dark:border-[#262B35] rounded-br-2xl shadow-xs overflow-hidden">
      <div className="p-3.5 border-b border-slate-200 dark:border-[#262B35] space-y-2.5 shrink-0">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <History className="w-4 h-4 text-slate-600 dark:text-slate-300" />
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300">
              Chat History
            </span>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={toggleDesktopHistory}
              aria-label="Hide chat history"
              title="Hide history"
              className="hidden md:inline-flex p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-[#222731] transition-colors"
            >
              <PanelLeftClose className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setMobileThreadsOpen(false)}
              aria-label="Close chat history"
              className="md:hidden p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-[#222731]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="relative">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search chats..."
            aria-label="Search chat history"
            className="w-full pl-8 pr-7 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-[#2E3440] bg-slate-50 dark:bg-[#111317] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-slate-400 focus:border-slate-400 dark:focus:border-slate-500"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Clear chat search"
              className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-white"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={createNewThread}
          className="w-full inline-flex items-center justify-center gap-2 px-3.5 py-2 text-sm font-medium rounded-lg bg-slate-900 dark:bg-slate-200 text-white dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-white transition-colors whitespace-nowrap"
        >
          <MessageSquarePlus className="w-4 h-4" />
          New Chat
        </button>
      </div>

      <div ref={historyScrollRef} className="flex-1 min-h-0 overflow-y-auto p-2.5 space-y-1">
        {user && !threadsLoaded ? (
          <div className="space-y-1.5 py-1" aria-label="Loading conversations">
            {[0, 1, 2].map((i) => (
              <div
                key={i}
                className="h-10 rounded-lg bg-slate-100 dark:bg-[#222731] animate-pulse"
              />
            ))}
          </div>
        ) : !user ? (
          <div className="space-y-2.5">
            {(!normalizedQuery ||
              guestThreadTitle.toLowerCase().includes(normalizedQuery) ||
              guestMessages.some((m) => m.content.toLowerCase().includes(normalizedQuery))) && (
              <div className="p-2.5 rounded-lg bg-slate-100/80 dark:bg-[#222731] border border-slate-900 dark:border-slate-300 flex items-center justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <p className="text-[13px] font-medium text-slate-900 dark:text-slate-100 truncate">
                    {guestThreadTitle}
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Current guest session
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => startEditingThread('guest', guestThreadTitle)}
                  title="Rename current chat"
                  aria-label="Rename current chat"
                  className="p-1 text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
                >
                  <Pencil className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {editingThreadId === 'guest' && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleRenameThread('guest');
                }}
                className="p-2 rounded-lg border border-slate-400 dark:border-slate-500 bg-slate-50 dark:bg-[#1A1E26] space-y-1.5"
              >
                <input
                  type="text"
                  autoFocus
                  maxLength={140}
                  value={editingTitle}
                  onChange={(e) => setEditingTitle(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      e.preventDefault();
                      cancelEditingThread();
                    }
                  }}
                  aria-label="Conversation title"
                  className="w-full px-2 py-1 text-xs rounded border border-slate-200 dark:border-[#2E3440] bg-white dark:bg-[#111317] text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-slate-400"
                />
                <div className="flex items-center justify-end gap-1.5">
                  <button
                    type="button"
                    onClick={cancelEditingThread}
                    className="px-2 py-0.5 text-[11px] rounded border border-slate-200 dark:border-[#2E3440] text-slate-600 dark:text-slate-300"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={!editingTitle.trim()}
                    className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium rounded bg-slate-900 dark:bg-slate-200 text-white dark:text-slate-900"
                  >
                    <Check className="w-3 h-3" />
                    Save
                  </button>
                </div>
              </form>
            )}

            <div className="p-3 rounded-lg bg-slate-50 dark:bg-[#1A1E26] border border-slate-200 dark:border-[#262B35] space-y-2.5">
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                Sign in with Google to save, search, and rename your Nimo conversations in Firestore.
              </p>
              <button
                type="button"
                onClick={onRequireSignIn}
                className="w-full px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-[#2E3440] text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-[#222731] transition-colors whitespace-nowrap"
              >
                Sign in to Sync
              </button>
            </div>
          </div>
        ) : threads.length === 0 ? (
          <div className="px-3 py-4 text-center space-y-1">
            <p className="text-xs font-medium text-slate-600 dark:text-slate-300">
              No saved conversations yet
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Start a conversation with Nimo and it will appear here.
            </p>
          </div>
        ) : filteredThreads.length === 0 ? (
          <div className="px-3 py-8 text-center space-y-2">
            <p className="text-xs text-slate-500 dark:text-slate-400">
              No conversations match &ldquo;{searchQuery.trim()}&rdquo;.
            </p>
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="text-xs font-medium text-slate-700 dark:text-slate-200 hover:underline"
            >
              Clear search
            </button>
          </div>
        ) : (
          filteredThreads.map(({ thread, matchSnippet }) => {
            const active = thread.id === activeThreadId;
            const isEditing = editingThreadId === thread.id;

            if (isEditing) {
              return (
                <form
                  key={thread.id}
                  onSubmit={(e) => {
                    e.preventDefault();
                    void handleRenameThread(thread.id);
                  }}
                  className="p-2 rounded-lg border border-slate-400 dark:border-slate-500 bg-slate-50 dark:bg-[#1A1E26] space-y-1.5"
                >
                  <input
                    type="text"
                    autoFocus
                    maxLength={140}
                    value={editingTitle}
                    onChange={(e) => setEditingTitle(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') {
                        e.preventDefault();
                        cancelEditingThread();
                      }
                    }}
                    aria-label="Conversation title"
                    className="w-full px-2 py-1 text-xs rounded border border-slate-200 dark:border-[#2E3440] bg-white dark:bg-[#111317] text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-slate-400"
                  />
                  <div className="flex items-center justify-end gap-1.5">
                    <button
                      type="button"
                      onClick={cancelEditingThread}
                      className="px-2 py-0.5 text-[11px] rounded border border-slate-200 dark:border-[#2E3440] text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#222731]"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={savingRename || !editingTitle.trim()}
                      className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium rounded bg-slate-900 dark:bg-slate-200 hover:bg-slate-800 dark:hover:bg-white disabled:opacity-40 text-white dark:text-slate-900"
                    >
                      <Check className="w-3 h-3" />
                      Save
                    </button>
                  </div>
                </form>
              );
            }

            return (
              <div
                key={thread.id}
                className={`group flex items-start justify-between gap-1.5 px-2.5 py-2 rounded-lg text-sm transition-colors ${
                  active
                    ? 'bg-slate-100/80 dark:bg-[#222731] text-slate-900 dark:text-slate-100 font-medium border border-slate-900 dark:border-slate-300'
                    : 'text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-[#1E232D] border border-transparent'
                }`}
              >
                <button
                  ref={active ? activeThreadButtonRef : null}
                  type="button"
                  onClick={() => {
                    setActiveThreadId(thread.id);
                    setMobileThreadsOpen(false);
                  }}
                  className="flex-1 text-left min-w-0"
                >
                  <p className="truncate text-[13px]">{thread.title}</p>
                  {matchSnippet ? (
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                      Match: {matchSnippet}
                    </p>
                  ) : (
                    formatThreadDate(thread.updatedAt) && (
                      <p className="text-[11px] text-slate-400 dark:text-slate-500 mt-0.5">
                        {formatThreadDate(thread.updatedAt)}
                      </p>
                    )
                  )}
                </button>
                <div className="flex items-center gap-0.5 shrink-0 pt-0.5">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      startEditingThread(thread.id, thread.title);
                    }}
                    title="Rename conversation"
                    aria-label={`Rename ${thread.title}`}
                    className="opacity-75 md:opacity-0 md:group-hover:opacity-100 focus:opacity-100 p-1 text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 transition-opacity"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      void handleDeleteThread(thread.id);
                    }}
                    title="Delete conversation"
                    aria-label={`Delete ${thread.title}`}
                    className="opacity-75 md:opacity-0 md:group-hover:opacity-100 focus:opacity-100 p-1 text-slate-400 hover:text-red-600 dark:hover:text-red-400 transition-opacity"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );

  const lastAssistantIdx = (() => {
    for (let i = displayedMessages.length - 1; i >= 0; i--) {
      if (displayedMessages[i].role === 'assistant') return i;
    }
    return -1;
  })();

  return (
    <div className="flex flex-1 min-h-0 overflow-hidden bg-[#F6F7F9] dark:bg-[#111317] relative">
      {/* Desktop Collapsible Space-Efficient History Notice Board */}
      <aside
        aria-label="Chat history notice board"
        aria-hidden={!desktopHistoryOpen}
        className={`hidden md:flex shrink-0 flex-col bg-transparent overflow-hidden transition-[width,opacity,transform] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          desktopHistoryOpen
            ? 'w-68 opacity-100 translate-x-0'
            : 'w-0 opacity-0 -translate-x-3 pointer-events-none'
        }`}
      >
        {threadListContent}
      </aside>

      {/* Mobile Slide-Over History Drawer (space-efficient height) */}
      <div
        className={`fixed inset-0 z-40 md:hidden flex items-start transition-opacity duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          mobileThreadsOpen ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
        }`}
        aria-hidden={!mobileThreadsOpen}
      >
        <div
          className="fixed inset-0 bg-slate-950/55 transition-opacity duration-300"
          onClick={() => setMobileThreadsOpen(false)}
        />
        <aside
          className={`relative z-10 w-72 max-w-[85vw] max-h-[85dvh] flex flex-col bg-transparent transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
            mobileThreadsOpen ? 'translate-x-0' : '-translate-x-full'
          }`}
        >
          {threadListContent}
        </aside>
      </div>

      {/* Main Chat Workspace */}
      <section className="flex-1 flex flex-col min-w-0 min-h-0 relative">
        <ProviderSelectorBar
          module="chat"
          providers={effectiveProviders}
          preferences={effectivePreferences}
          selectedProviderId={selectedProviderId}
          selectedModel={selectedModel}
          onSelectProvider={setSelectedProviderId}
          onSelectModel={setSelectedModel}
          onOpenApiSettings={onOpenApiSettings}
          activeNotice={providerNotice}
          onDismissNotice={() => setProviderNotice(null)}
        />

        {pendingFallback && (
          <div className="px-4 sm:px-6 py-2.5 bg-amber-50 dark:bg-amber-950/40 border-b border-amber-200 dark:border-amber-900 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-800 dark:text-amber-200">
            <span>
              <strong>{pendingFallback.failedName}</strong> failed ({pendingFallback.reason}). Switch to{' '}
              <strong>{pendingFallback.fallbackName}</strong>?
            </span>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  pendingFallback.resolve(true);
                  setPendingFallback(null);
                }}
                className="px-2.5 py-1 rounded bg-slate-900 dark:bg-slate-200 text-white dark:text-slate-900 font-medium"
              >
                Switch Provider
              </button>
              <button
                type="button"
                onClick={() => {
                  pendingFallback.resolve(false);
                  setPendingFallback(null);
                }}
                className="px-2.5 py-1 rounded border border-amber-300 dark:border-amber-700"
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        {/* Workspace Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 sm:px-6 py-2.5 bg-white dark:bg-[#15181F] border-b border-slate-200 dark:border-[#262B35] shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={openMobileHistory}
              aria-label="Show chat history"
              className="md:hidden inline-flex items-center gap-1 h-7 px-2 text-[11px] font-medium rounded-md border border-slate-200 dark:border-[#2E3440] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#222731] whitespace-nowrap"
            >
              <History className="w-3 h-3 text-slate-600 dark:text-slate-300" />
              History
            </button>

            <button
              type="button"
              onClick={toggleDesktopHistory}
              title={desktopHistoryOpen ? 'Hide chat history' : 'Show chat history'}
              aria-label={desktopHistoryOpen ? 'Hide chat history' : 'Show chat history'}
              className="hidden md:inline-flex items-center gap-1 h-7 px-2 text-[11px] font-medium rounded-md border border-slate-200 dark:border-[#2E3440] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#222731] transition-colors whitespace-nowrap"
            >
              {desktopHistoryOpen ? (
                <>
                  <PanelLeftClose className="w-3 h-3 text-slate-600 dark:text-slate-300" />
                  Hide
                </>
              ) : (
                <>
                  <PanelLeftOpen className="w-3 h-3 text-slate-600 dark:text-slate-300" />
                  Show History
                </>
              )}
            </button>

            {/* Active Conversation Title + Inline Rename */}
            {(activeThread || !user) && (
              <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-50 dark:bg-[#1A1E26] border border-slate-200 dark:border-[#262B35] max-w-[240px]">
                <span className="text-xs font-medium text-slate-800 dark:text-slate-200 truncate">
                  {activeConversationTitle}
                </span>
                {(activeThread || !user) && (
                  <button
                    type="button"
                    onClick={() => {
                      if (!desktopHistoryOpen) setDesktopHistoryOpen(true);
                      if (activeThread) {
                        startEditingThread(activeThread.id, activeThread.title);
                      } else {
                        startEditingThread('guest', guestThreadTitle);
                      }
                    }}
                    title="Rename current conversation"
                    aria-label="Rename current conversation"
                    className="p-0.5 text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 shrink-0"
                  >
                    <Pencil className="w-3 h-3" />
                  </button>
                )}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">

            <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300">
              <span>Voice Speed</span>
              <select
                value={ttsSpeed}
                onChange={(e) => setTtsSpeed(Number(e.target.value))}
                className="px-2 py-1 rounded-md border border-slate-200 dark:border-[#2E3440] bg-white dark:bg-[#1C2029] text-xs font-mono tabular-nums text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-slate-400"
              >
                <option value={0.75}>0.75x</option>
                <option value={1}>1.0x</option>
                <option value={1.25}>1.25x</option>
                <option value={1.5}>1.5x</option>
              </select>
            </label>

            <button
              type="button"
              onClick={() => setLiveOpen(true)}
              disabled={!isOnline}
              title={!isOnline ? 'Live Voice requires an internet connection' : 'Start real-time voice session'}
              className="inline-flex items-center gap-2 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-[#2E3440] bg-slate-50 dark:bg-[#1A1E26] text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-[#222731] disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
            >
              <PhoneCall className="w-3.5 h-3.5" />
              {isOnline ? 'Live Voice' : 'Live Voice (Online Only)'}
            </button>
          </div>
        </div>

        {/* Scrollable Message Thread */}
        <div
          className={`flex-1 min-h-0 overflow-y-auto px-4 sm:px-8 pt-6 ${
            promptBarHidden ? 'pb-20' : 'pb-6'
          }`}
        >
          <div className="max-w-3xl mx-auto space-y-6">
            {displayedMessages.length === 0 ? (
              <div className="py-10 space-y-6">
                <div className="space-y-2">
                  <h1 className="text-2xl sm:text-3xl font-bold font-display text-slate-900 dark:text-slate-100">
                    Ask Nimo anything
                  </h1>
                  <p className="text-[15px] text-slate-600 dark:text-slate-400 max-w-2xl">
                    Powered by multi-provider AI routing with local Ollama &amp; Chrome Gemini Nano support, multimodal image analysis, and optional voice playback.
                  </p>
                </div>
                <div className="grid sm:grid-cols-3 gap-3">
                  {STARTER_PROMPTS.map((starter) => (
                    <button
                      key={starter}
                      type="button"
                      onClick={() => sendMessage(starter)}
                      className="text-left p-4 rounded-xl bg-white dark:bg-[#181B22] border border-slate-200 dark:border-[#2A303B] hover:border-slate-400 dark:hover:border-slate-500 hover:bg-slate-50 dark:hover:bg-[#1E232D] transition-colors text-sm text-slate-700 dark:text-slate-200 leading-relaxed"
                    >
                      {starter}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              displayedMessages.map((msg, idx) => {
                const isUser = msg.role === 'user';
                const timeText = formatMessageTime(msg.createdAt);
                const resolvedSource =
                  msg.inferenceSource ||
                  (!isUser
                    ? msg.modelUsed.includes('on-device')
                      ? 'on_device'
                      : 'in_cloud'
                    : 'user');
                return (
                  <div
                    key={msg.id}
                    className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
                  >
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400 mb-1.5 px-1">
                      <span className="font-medium text-slate-700 dark:text-slate-300">
                        {isUser ? 'You' : 'Nimo'}
                      </span>
                      {!isUser && (
                        <InferenceBadge
                          source={resolvedSource}
                          modelUsed={msg.modelUsed}
                          latencyMs={msg.latencyMs}
                        />
                      )}
                      {msg.hasImage && <span>· Image attached</span>}
                      {timeText && <span className="font-mono tabular-nums">{timeText}</span>}
                    </div>

                    <div
                      className={`max-w-[90%] rounded-xl px-4 py-3 ${
                        isUser
                          ? 'bg-slate-900 dark:bg-[#242934] text-white dark:text-slate-100 border border-transparent dark:border-[#323946]'
                          : 'bg-white dark:bg-[#181B22] border border-slate-200 dark:border-[#2A303B] text-slate-800 dark:text-slate-100'
                      }`}
                    >
                      {msg.imagePreview && (
                        <img
                          src={msg.imagePreview}
                          alt="Uploaded context"
                          referrerPolicy="no-referrer"
                          className="max-h-52 rounded-lg mb-2 object-contain"
                        />
                      )}
                      {isUser ? (
                        <p className="text-[15px] leading-relaxed whitespace-pre-wrap">
                          {msg.content}
                        </p>
                      ) : (
                        <MarkdownRenderer content={msg.content} />
                      )}
                    </div>

                    {!isUser && (
                      <div className="mt-1.5 px-1 flex flex-wrap items-center gap-4">
                        <button
                          type="button"
                          onClick={() => handleSpeakMessage(msg)}
                          className="inline-flex items-center gap-1.5 text-xs text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 transition-colors whitespace-nowrap"
                        >
                          {speakingMessageId === msg.id ? (
                            <>
                              <VolumeX className="w-3.5 h-3.5" />
                              Stop Audio
                            </>
                          ) : (
                            <>
                              <Volume2 className="w-3.5 h-3.5" />
                              Listen
                            </>
                          )}
                        </button>

                        <button
                          type="button"
                          onClick={() => handleCopyMessage(msg)}
                          className="inline-flex items-center gap-1.5 text-xs text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 transition-colors whitespace-nowrap"
                        >
                          {copiedMessageId === msg.id ? (
                            <>
                              <Check className="w-3.5 h-3.5 text-emerald-500" />
                              Copied
                            </>
                          ) : (
                            <>
                              <Copy className="w-3.5 h-3.5" />
                              Copy
                            </>
                          )}
                        </button>

                        {idx === lastAssistantIdx && (
                          <button
                            type="button"
                            onClick={regenerateLastResponse}
                            disabled={sending}
                            className="inline-flex items-center gap-1.5 text-xs text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 transition-colors whitespace-nowrap disabled:opacity-40"
                          >
                            <RefreshCw className="w-3.5 h-3.5" />
                            Regenerate
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })
            )}

            {sending && (
              <div className="flex flex-wrap items-center gap-3 text-sm text-slate-500 dark:text-slate-400">
                <div className="flex items-center gap-2">
                  <Loader2 className="w-4 h-4 animate-spin text-slate-600 dark:text-slate-300" />
                  <span>Nimo is generating a response...</span>
                </div>
                <button
                  type="button"
                  onClick={() => cancelHybridRequest('chat-send')}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md border border-slate-200 dark:border-[#2E3440] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#222731] transition-colors"
                >
                  <Square className="w-3 h-3" />
                  Cancel
                </button>
              </div>
            )}

            {syncNotice && (
              <p className="text-xs text-amber-700 dark:text-amber-300">{syncNotice}</p>
            )}

            {errorState && (
              <div className="p-4 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-sm text-red-700 dark:text-red-300 space-y-2.5">
                <div className="flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{errorState.message}</span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {errorState.lastPrompt && (
                    <button
                      type="button"
                      onClick={() => {
                        const p = errorState.lastPrompt!;
                        setSending(true);
                        void generateAndStoreReply({
                          promptText: p,
                          history: displayedMessages.map((m) => ({
                            role: m.role,
                            content: m.content,
                          })),
                          image: errorState.lastImage || null,
                          threadId: activeThreadId,
                          skipUserAppend: true,
                        });
                      }}
                      className="px-3 py-1.5 text-xs font-medium rounded-lg bg-white dark:bg-[#181B22] border border-red-300 dark:border-red-800 text-slate-900 dark:text-white hover:bg-slate-50 dark:hover:bg-[#222731] whitespace-nowrap"
                    >
                      Retry Request
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={onOpenHybridSettings}
                    className="px-3 py-1.5 text-xs font-medium rounded-lg border border-red-300 dark:border-red-800 text-red-800 dark:text-red-200 hover:bg-red-100/50 whitespace-nowrap"
                  >
                    Open Hybrid Runtime Setup
                  </button>
                </div>
              </div>
            )}

            {ttsFallbackNotice && (
              <p className="text-xs text-amber-700 dark:text-amber-300">{ttsFallbackNotice}</p>
            )}

            <div ref={bottomRef} />
          </div>
        </div>

        {/* Stationary Rounded Collapsible Composer */}
        {!promptBarHidden && (
          <div className="shrink-0 px-3 sm:px-6 pt-1.5 pb-[max(0.75rem,env(safe-area-inset-bottom))] bg-[#F6F7F9]/95 dark:bg-[#111317]/95 backdrop-blur-xs border-t border-slate-200 dark:border-[#262B35]">
            <div className="max-w-3xl mx-auto space-y-1.5">
              <div className="flex items-center justify-between gap-2 px-1">
                <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 truncate">
                  {activeConversationTitle || 'Message Nimo'}
                </span>
                <button
                  type="button"
                  onClick={() => setPromptBarHidden(true)}
                  aria-label="Hide prompt bar"
                  title="Hide prompt bar"
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-lg border border-slate-200 dark:border-[#2E3440] bg-white dark:bg-[#181B22] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#222731] transition-colors whitespace-nowrap shrink-0"
                >
                  <ChevronDown className="w-3.5 h-3.5" />
                  <span>Hide</span>
                </button>
              </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                sendMessage();
              }}
              className="rounded-2xl border border-slate-200 dark:border-[#2E3440] bg-white dark:bg-[#181B22] shadow-sm focus-within:border-slate-400 dark:focus-within:border-slate-500 focus-within:ring-1 focus-within:ring-slate-400/30 px-3 pt-2.5 pb-2 transition-colors space-y-2"
            >
              {attachedImage && (
                <div className="inline-flex items-center gap-3 p-2 rounded-xl border border-slate-200 dark:border-[#2E3440] bg-slate-50 dark:bg-[#13161C]">
                  <img
                    src={attachedImage.previewUrl}
                    alt="Attachment preview"
                    referrerPolicy="no-referrer"
                    className="h-11 w-11 rounded-lg object-cover"
                  />
                  <span className="text-xs text-slate-600 dark:text-slate-300">
                    Image ready for multimodal analysis
                  </span>
                  <button
                    type="button"
                    onClick={() => setAttachedImage(null)}
                    aria-label="Remove image"
                    className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-white"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}

              <AutoResizeTextarea
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onSubmit={() => sendMessage()}
                maxHeightPx={168}
                placeholder={
                  recording
                    ? 'Recording audio... click Stop to transcribe'
                    : 'Message Nimo, attach an image, or dictate...'
                }
                aria-label="Message Nimo"
                className="w-full bg-transparent px-1 py-1 text-sm leading-relaxed text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none"
              />

              <div className="flex items-center justify-between gap-2 pt-1">
                <div className="flex items-center gap-1.5">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    onChange={handleImageSelect}
                    className="hidden"
                  />

                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    title="Attach photo for visual analysis"
                    aria-label="Attach image"
                    className="p-2 rounded-xl border border-slate-200 dark:border-[#2E3440] text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#222731] transition-colors shrink-0"
                  >
                    <ImagePlus className="w-4 h-4" />
                  </button>

                  <button
                    type="button"
                    onClick={toggleVoiceRecording}
                    disabled={transcribing}
                    title={recording ? 'Stop recording and transcribe' : 'Dictate via microphone'}
                    aria-label={recording ? 'Stop recording' : 'Start voice dictation'}
                    className={`p-2 rounded-xl border transition-colors shrink-0 ${
                      recording
                        ? 'border-red-500 bg-red-50 dark:bg-red-950/50 text-red-600 dark:text-red-400'
                        : 'border-slate-200 dark:border-[#2E3440] text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#222731]'
                    }`}
                  >
                    {transcribing ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : recording ? (
                      <Square className="w-4 h-4" />
                    ) : (
                      <Mic className="w-4 h-4" />
                    )}
                  </button>
                </div>

                <div className="flex items-center gap-2.5">
                  <span className="hidden sm:inline text-[11px] text-slate-400 dark:text-slate-500 select-none">
                    Enter to send · Shift+Enter newline
                  </span>
                  {sending ? (
                    <button
                      type="button"
                      onClick={() => cancelHybridRequest('chat-send')}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 hover:bg-red-100 dark:hover:bg-red-900/50 text-xs sm:text-sm font-medium transition-colors whitespace-nowrap shrink-0"
                    >
                      <Square className="w-3.5 h-3.5" />
                      <span>Stop</span>
                    </button>
                  ) : (
                    <button
                      type="submit"
                      disabled={!input.trim() && !attachedImage}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 dark:bg-slate-200 hover:bg-slate-800 dark:hover:bg-white disabled:opacity-40 text-white dark:text-slate-900 text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 shadow-xs"
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>Send</span>
                    </button>
                  )}
                </div>
              </div>
            </form>
            </div>
          </div>
        )}

        {/* Stationary Small Keyboard Restore Button when Prompt Bar is Hidden */}
        {promptBarHidden && (
          <button
            type="button"
            onClick={() => setPromptBarHidden(false)}
            aria-label="Show prompt bar"
            title="Show prompt bar"
            className="absolute bottom-[max(1rem,env(safe-area-inset-bottom))] right-4 z-30 inline-flex items-center justify-center w-9 h-9 rounded-lg bg-slate-900 dark:bg-slate-200 hover:bg-slate-800 dark:hover:bg-white text-white dark:text-slate-900 shadow-md border border-slate-700/40 dark:border-slate-300/40 transition-transform active:scale-95"
          >
            <Keyboard className="w-4 h-4" />
          </button>
        )}
      </section>

      <LiveVoiceModal open={liveOpen} onClose={() => setLiveOpen(false)} mode="chat" />
    </div>
  );
}
