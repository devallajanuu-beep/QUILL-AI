import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  Camera,
  Check,
  ChevronDown,
  ChevronRight,
  Columns2,
  Copy,
  Download,
  ExternalLink,
  FileUp,
  Globe,
  Link2,
  Loader2,
  MessageSquarePlus,
  Mic,
  MicOff,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Pin,
  RefreshCw,
  Search,
  Send,
  Settings2,
  Square,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  STUDIO_MODELS,
  type AttachmentFile,
  type GroundedSource,
  type ResponseLength,
  type StudioArtifact,
  type StudioMessage,
  type StudioModelId,
  type StudioOutputMode,
  type StudioThread,
  type ThinkingLevel,
} from '../types';
import { ArtifactPane } from './ArtifactPane';
import { extractArtifactsFromText, MarkdownMessage } from './MarkdownMessage';

interface AIStudioViewProps {
  onSendToAutomate: (topicText: string) => void;
  onNavigatePricing: () => void;
}

interface CompareResultSide {
  ok: boolean;
  modelId: StudioModelId;
  thinkingLevel: ThinkingLevel;
  text: string;
  sources: GroundedSource[];
  latencyMs: number;
  estCostUsd: number;
  wordCount: number;
  error?: string;
}

interface SavedPrompt {
  id: string;
  title: string;
  prompt: string;
  outputMode: StudioOutputMode;
}

const THREADS_KEY = 'quillmark_studio_threads_v1';
const PROMPTS_KEY = 'quillmark_studio_prompts_v1';

const PERSONA_PRESETS: Array<{ id: string; label: string; instruction: string }> = [
  {
    id: 'tutor',
    label: 'Socratic Tutor',
    instruction:
      'You are a patient Socratic academic tutor. Break concepts into clear steps, check for common misconceptions, and end with one quick practice question to confirm understanding.',
  },
  {
    id: 'grader',
    label: 'Strict Rubric Grader',
    instruction:
      'You are an experienced AP and university rubric grader. Evaluate work objectively against clarity, accuracy, evidence, and structure. Give specific actionable edits and an estimated score breakdown.',
  },
  {
    id: 'engineer',
    label: 'Full-Stack Engineer',
    instruction:
      'You are a senior software engineer. Write clean, typed, production-ready code with concise architectural notes and zero filler.',
  },
  {
    id: 'researcher',
    label: 'Research Analyst',
    instruction:
      'You are a rigorous research analyst. Prioritize verified facts, cite URLs whenever search grounding is enabled, compare trade-offs in tables, and explicitly flag uncertainty.',
  },
  {
    id: 'exam',
    label: 'Exam Coach',
    instruction:
      'You are a high-yield exam prep coach. Distill topics into crisp bullet summaries, key formulas, mnemonics, and likely exam traps.',
  },
];

const SCHEMA_PRESETS: Array<{ id: string; label: string; schema: string }> = [
  {
    id: 'flashcards',
    label: 'Flashcards',
    schema: JSON.stringify(
      {
        type: 'object',
        properties: {
          deckTitle: { type: 'string' },
          cards: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                front: { type: 'string' },
                back: { type: 'string' },
                hint: { type: 'string' },
              },
              required: ['front', 'back'],
            },
          },
        },
        required: ['deckTitle', 'cards'],
      },
      null,
      2
    ),
  },
  {
    id: 'study_plan',
    label: 'Study Plan',
    schema: JSON.stringify(
      {
        type: 'object',
        properties: {
          goal: { type: 'string' },
          sessions: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                day: { type: 'string' },
                focus: { type: 'string' },
                tasks: { type: 'array', items: { type: 'string' } },
              },
              required: ['day', 'focus', 'tasks'],
            },
          },
        },
        required: ['goal', 'sessions'],
      },
      null,
      2
    ),
  },
  {
    id: 'rubric',
    label: 'Grading Rubric',
    schema: JSON.stringify(
      {
        type: 'object',
        properties: {
          criteria: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                name: { type: 'string' },
                maxPoints: { type: 'integer' },
                excellent: { type: 'string' },
                needsWork: { type: 'string' },
              },
              required: ['name', 'maxPoints', 'excellent', 'needsWork'],
            },
          },
        },
        required: ['criteria'],
      },
      null,
      2
    ),
  },
];

const STARTER_CARDS: Array<{
  title: string;
  subtitle: string;
  prompt: string;
  mode: StudioOutputMode;
  useSearch?: boolean;
}> = [
  {
    title: 'Interactive HTML Study Tool',
    subtitle: 'Builds a live previewable app in Canvas',
    prompt:
      'Create a single self-contained HTML flashcard quiz app for the Water Cycle with 5 cards, flip animation, progress counter, and next/previous buttons.',
    mode: 'artifact',
  },
  {
    title: 'Web-Grounded Research Brief',
    subtitle: 'Searches live sources with citations',
    prompt:
      'Compare the latest approaches to solar battery storage for schools in 2025–2026 in a concise comparison table with pros, cons, and verified sources.',
    mode: 'chat',
    useSearch: true,
  },
  {
    title: 'SVG Concept Diagram',
    subtitle: 'Generates clean educational vector art',
    prompt:
      'Create a clean labeled SVG diagram illustrating Photosynthesis inside a chloroplast (sunlight, H2O, CO2 in; O2 and glucose out) using a crisp white background and slate/cobalt/emerald colors.',
    mode: 'artifact',
  },
  {
    title: 'Structured JSON Deck',
    subtitle: 'Strict schema output ready for import',
    prompt:
      'Generate 6 high-yield study flashcards covering Newton’s Three Laws of Motion with clear real-world examples.',
    mode: 'json',
  },
];

function createEmptyThread(): StudioThread {
  return {
    id: `thr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    title: 'New thread',
    updatedAt: Date.now(),
    messages: [],
  };
}

function getModelShort(id?: StudioModelId) {
  return STUDIO_MODELS.find((m) => m.id === id)?.shortLabel || 'Helium';
}

export function AIStudioView({ onSendToAutomate, onNavigatePricing }: AIStudioViewProps) {
  const [threads, setThreads] = useState<StudioThread[]>(() => {
    try {
      const saved = localStorage.getItem(THREADS_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as StudioThread[];
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {
      // ignore
    }
    return [createEmptyThread()];
  });
  const [activeThreadId, setActiveThreadId] = useState<string>(() => threads[0]?.id || '');
  const [threadSearch, setThreadSearch] = useState('');

  // Saved Custom Prompts
  const [savedPrompts, setSavedPrompts] = useState<SavedPrompt[]>(() => {
    try {
      const raw = localStorage.getItem(PROMPTS_KEY);
      if (raw) return JSON.parse(raw) as SavedPrompt[];
    } catch {
      // ignore
    }
    return [];
  });
  const [newPromptTitle, setNewPromptTitle] = useState('');

  // Panels
  const [showThreadsPanel, setShowThreadsPanel] = useState(true);
  const [showSettingsPanel, setShowSettingsPanel] = useState(true);
  const [activeArtifact, setActiveArtifact] = useState<StudioArtifact | null>(null);

  // Run Settings (Google AI Studio / Claude Projects / ChatGPT Controls)
  const [modelId, setModelId] = useState<StudioModelId>('gemini-helium');
  const [thinkingLevel, setThinkingLevel] = useState<ThinkingLevel>('low');
  const [outputMode, setOutputMode] = useState<StudioOutputMode>('chat');
  const [responseLength, setResponseLength] = useState<ResponseLength>('balanced');
  const [systemInstruction, setSystemInstruction] = useState('');
  const [activePersona, setActivePersona] = useState<string>('');
  const [useSearch, setUseSearch] = useState(false);
  const [useUrlContext, setUseUrlContext] = useState(false);
  const [urlsText, setUrlsText] = useState('');
  const [seedText, setSeedText] = useState('');
  const [jsonSchemaText, setJsonSchemaText] = useState(SCHEMA_PRESETS[0].schema);

  // Compare Mode
  const [compareMode, setCompareMode] = useState(false);
  const [compareLeftModel, setCompareLeftModel] = useState<StudioModelId>('gemini-3.5-flash-lite');
  const [compareLeftThink, setCompareLeftThink] = useState<ThinkingLevel>('minimal');
  const [compareRightModel, setCompareRightModel] = useState<StudioModelId>('gemini-4-hydrogen');
  const [compareRightThink, setCompareRightThink] = useState<ThinkingLevel>('high');
  const [compareLoading, setCompareLoading] = useState(false);
  const [compareResult, setCompareResult] = useState<{
    prompt: string;
    left: CompareResultSide;
    right: CompareResultSide;
  } | null>(null);

  // Composer
  const [inputText, setInputText] = useState('');
  const [attachment, setAttachment] = useState<AttachmentFile | null>(null);
  const [isStreaming, setIsStreaming] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [expandedThoughts, setExpandedThoughts] = useState<Record<string, boolean>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const [isListening, setIsListening] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const chatEndRef = useRef<HTMLDivElement>(null);
  const recognitionRef = useRef<{ stop: () => void } | null>(null);

  const activeThread = useMemo(
    () => threads.find((t) => t.id === activeThreadId) || threads[0],
    [threads, activeThreadId]
  );

  // Keep minimal thinking valid when switching to gemini-4-hydrogen
  const modelMeta = STUDIO_MODELS.find((m) => m.id === modelId) || STUDIO_MODELS[1];
  useEffect(() => {
    if (!modelMeta.supportsMinimal && thinkingLevel === 'minimal') {
      setThinkingLevel('low');
    }
  }, [modelMeta.supportsMinimal, thinkingLevel]);

  // Persist threads safely in localStorage (strip attachment base64 — we never store it)
  useEffect(() => {
    try {
      localStorage.setItem(THREADS_KEY, JSON.stringify(threads.slice(0, 30)));
    } catch {
      // ignore quota
    }
  }, [threads]);

  useEffect(() => {
    try {
      localStorage.setItem(PROMPTS_KEY, JSON.stringify(savedPrompts.slice(0, 20)));
    } catch {
      // ignore
    }
  }, [savedPrompts]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [activeThread?.messages.length, isStreaming]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      window.speechSynthesis?.cancel();
      recognitionRef.current?.stop();
    };
  }, []);

  const filteredThreads = useMemo(() => {
    const q = threadSearch.trim().toLowerCase();
    const list = [...threads].sort((a, b) => {
      if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
      return b.updatedAt - a.updatedAt;
    });
    if (!q) return list;
    return list.filter(
      (t) =>
        t.title.toLowerCase().includes(q) ||
        t.messages.some((m) => m.text.toLowerCase().includes(q))
    );
  }, [threads, threadSearch]);

  const handleNewThread = () => {
    abortRef.current?.abort();
    setIsStreaming(false);
    setCompareResult(null);
    setErrorMsg(null);
    const fresh = createEmptyThread();
    setThreads((prev) => [fresh, ...prev]);
    setActiveThreadId(fresh.id);
    setActiveArtifact(null);
  };

  const handleDeleteThread = (id: string) => {
    setThreads((prev) => {
      const next = prev.filter((t) => t.id !== id);
      if (next.length === 0) {
        const fresh = createEmptyThread();
        setActiveThreadId(fresh.id);
        return [fresh];
      }
      if (activeThreadId === id) {
        setActiveThreadId(next[0].id);
      }
      return next;
    });
  };

  const handleTogglePin = (id: string) => {
    setThreads((prev) => prev.map((t) => (t.id === id ? { ...t, pinned: !t.pinned } : t)));
  };

  const handleFile = (file: File | undefined) => {
    if (!file) return;
    if (file.size > 7 * 1024 * 1024) {
      setErrorMsg('Please attach a file smaller than 7 MB.');
      return;
    }
    const allowed = ['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'application/pdf'];
    if (!allowed.includes(file.type)) {
      setErrorMsg('Supported files: PNG, JPG, WebP, GIF, or PDF.');
      return;
    }
    setErrorMsg(null);
    const reader = new FileReader();
    reader.onload = () => {
      const res = String(reader.result || '');
      const base64 = res.includes(',') ? res.split(',')[1] : res;
      setAttachment({
        fileName: file.name,
        mimeType: file.type,
        base64Data: base64,
        sizeBytes: file.size,
      });
    };
    reader.readAsDataURL(file);
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (const item of Array.from(items)) {
      if (item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) {
          handleFile(file);
          break;
        }
      }
    }
  };

  const toggleVoiceInput = () => {
    if (isListening) {
      recognitionRef.current?.stop();
      setIsListening(false);
      return;
    }
    const win = window as unknown as {
      SpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        onresult: (ev: { results: ArrayLike<{ 0: { transcript: string } }> }) => void;
        onerror: () => void;
        onend: () => void;
        start: () => void;
        stop: () => void;
      };
      webkitSpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        onresult: (ev: { results: ArrayLike<{ 0: { transcript: string } }> }) => void;
        onerror: () => void;
        onend: () => void;
        start: () => void;
        stop: () => void;
      };
    };
    const Rec = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!Rec) {
      setErrorMsg('Voice input is not supported in this browser. Try Chrome or Edge.');
      return;
    }
    const rec = new Rec();
    rec.lang = 'en-US';
    rec.interimResults = false;
    rec.onresult = (ev) => {
      const transcript = Array.from(ev.results)
        .map((r) => r[0]?.transcript || '')
        .join(' ')
        .trim();
      if (transcript) {
        setInputText((prev) => (prev ? `${prev} ${transcript}` : transcript));
      }
    };
    rec.onerror = () => setIsListening(false);
    rec.onend = () => setIsListening(false);
    recognitionRef.current = rec;
    setIsListening(true);
    rec.start();
  };

  const toggleSpeak = (msg: StudioMessage) => {
    if (!('speechSynthesis' in window)) return;
    if (speakingId === msg.id) {
      window.speechSynthesis.cancel();
      setSpeakingId(null);
      return;
    }
    window.speechSynthesis.cancel();
    const clean = msg.text.replace(/```[\s\S]*?```/g, ' Code block omitted. ').replace(/[#*_`]/g, '');
    const utter = new SpeechSynthesisUtterance(clean.slice(0, 2500));
    utter.onend = () => setSpeakingId(null);
    utter.onerror = () => setSpeakingId(null);
    setSpeakingId(msg.id);
    window.speechSynthesis.speak(utter);
  };

  const copyMessage = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1500);
    } catch {
      // ignore
    }
  };

  const exportThreadMarkdown = () => {
    if (!activeThread || activeThread.messages.length === 0) return;
    const md = activeThread.messages
      .map((m) => `### ${m.role === 'user' ? 'User' : `Assistant (${getModelShort(m.modelId)})`}\n\n${m.text}`)
      .join('\n\n---\n\n');
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activeThread.title.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'studio-thread'}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const updateThreadMessages = (
    threadId: string,
    updater: (prev: StudioMessage[]) => StudioMessage[],
    newTitle?: string
  ) => {
    setThreads((prev) =>
      prev.map((t) =>
        t.id === threadId
          ? {
              ...t,
              title: newTitle ?? t.title,
              updatedAt: Date.now(),
              messages: updater(t.messages),
            }
          : t
      )
    );
  };

  const runCompare = async (promptOverride?: string) => {
    const prompt = (promptOverride ?? inputText).trim();
    if (!prompt && !attachment) return;
    setErrorMsg(null);
    setCompareLoading(true);
    setCompareResult(null);
    const currentAttach = attachment;
    setAttachment(null);
    setInputText('');

    try {
      const res = await fetch('/api/studio/compare', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: prompt,
          systemInstruction,
          responseLength,
          useSearch,
          attachment: currentAttach,
          left: { modelId: compareLeftModel, thinkingLevel: compareLeftThink },
          right: { modelId: compareRightModel, thinkingLevel: compareRightThink },
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Comparison failed.');
      setCompareResult({
        prompt: prompt || currentAttach?.fileName || 'Attachment comparison',
        left: data.left,
        right: data.right,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to compare models right now.');
    } finally {
      setCompareLoading(false);
    }
  };

  const adoptCompareSide = (side: CompareResultSide, prompt: string) => {
    if (!activeThread) return;
    const isFirst = activeThread.messages.length === 0;
    const userMsg: StudioMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      text: prompt,
      createdAt: Date.now(),
    };
    const asstMsg: StudioMessage = {
      id: `a-${Date.now() + 1}`,
      role: 'assistant',
      text: side.text,
      sources: side.sources,
      modelId: side.modelId,
      thinkingLevel: side.thinkingLevel,
      latencyMs: side.latencyMs,
      estCostUsd: side.estCostUsd,
      createdAt: Date.now() + 1,
    };
    updateThreadMessages(
      activeThread.id,
      (prev) => [...prev, userMsg, asstMsg],
      isFirst ? prompt.slice(0, 44) : undefined
    );
    setCompareResult(null);
    setCompareMode(false);
  };

  const sendMessage = async (opts?: {
    promptOverride?: string;
    modeOverride?: StudioOutputMode;
    searchOverride?: boolean;
    historyOverride?: StudioMessage[];
  }) => {
    if (!activeThread) return;
    const modeToUse = opts?.modeOverride ?? outputMode;
    const searchToUse = opts?.searchOverride ?? useSearch;
    const prompt = (opts?.promptOverride ?? inputText).trim();
    if (!prompt && !attachment) return;

    if (compareMode && !opts?.promptOverride) {
      await runCompare(prompt);
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setErrorMsg(null);
    const currentAttach = attachment;
    if (!opts?.promptOverride) {
      setInputText('');
      setAttachment(null);
    }

    const baseHistory = opts?.historyOverride ?? activeThread.messages;
    const userMsg: StudioMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      text: prompt || `Analyze attachment: ${currentAttach?.fileName || 'file'}`,
      attachmentName: currentAttach?.fileName,
      createdAt: Date.now(),
    };
    const assistantId = `a-${Date.now() + 1}`;
    const placeholderMsg: StudioMessage = {
      id: assistantId,
      role: 'assistant',
      text: '',
      thought: '',
      modelId,
      thinkingLevel,
      createdAt: Date.now() + 1,
    };

    const nextTitle =
      baseHistory.length === 0 ? userMsg.text.slice(0, 44) : undefined;

    updateThreadMessages(
      activeThread.id,
      () => [...baseHistory, userMsg, placeholderMsg],
      nextTitle
    );
    setIsStreaming(true);

    const parsedUrls = urlsText
      .split(/[\n,\s]+/)
      .map((u) => u.trim())
      .filter((u) => /^https?:\/\//i.test(u))
      .slice(0, 5);

    try {
      const res = await fetch('/api/studio/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          message: prompt,
          history: baseHistory.slice(-12).map((m) => ({ role: m.role, text: m.text })),
          modelId,
          thinkingLevel,
          systemInstruction,
          responseLength,
          outputMode: modeToUse,
          jsonSchemaText: modeToUse === 'json' ? jsonSchemaText : '',
          useSearch: searchToUse,
          useUrlContext: useUrlContext || parsedUrls.length > 0,
          urls: parsedUrls,
          seed: seedText.trim() || undefined,
          attachment: currentAttach,
        }),
      });

      if (!res.ok || !res.body) {
        const errData = await res.json().catch(() => ({ error: 'Request failed.' }));
        throw new Error(errData?.error || 'Could not reach AI Studio endpoint.');
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let accumulatedText = '';
      let accumulatedThought = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const frames = buffer.split('\n\n');
        buffer = frames.pop() || '';

        for (const frame of frames) {
          const line = frame.trim();
          if (!line.startsWith('data:')) continue;
          const rawJson = line.slice(5).trim();
          if (!rawJson) continue;
          let event: {
            type?: string;
            text?: string;
            error?: string;
            sources?: GroundedSource[];
            latencyMs?: number;
            estInputTokens?: number;
            estOutputTokens?: number;
            estCostUsd?: number;
            model?: StudioModelId;
            thinkingLevel?: ThinkingLevel;
          };
          try {
            event = JSON.parse(rawJson);
          } catch {
            continue;
          }

          if (event.type === 'delta' && event.text) {
            accumulatedText += event.text;
            updateThreadMessages(activeThread.id, (prev) =>
              prev.map((m) => (m.id === assistantId ? { ...m, text: accumulatedText } : m))
            );
          } else if (event.type === 'thought' && event.text) {
            accumulatedThought += event.text;
            updateThreadMessages(activeThread.id, (prev) =>
              prev.map((m) => (m.id === assistantId ? { ...m, thought: accumulatedThought } : m))
            );
          } else if (event.type === 'sources' && Array.isArray(event.sources)) {
            updateThreadMessages(activeThread.id, (prev) =>
              prev.map((m) => (m.id === assistantId ? { ...m, sources: event.sources } : m))
            );
          } else if (event.type === 'done') {
            updateThreadMessages(activeThread.id, (prev) =>
              prev.map((m) =>
                m.id === assistantId
                  ? {
                      ...m,
                      latencyMs: event.latencyMs,
                      estInputTokens: event.estInputTokens,
                      estOutputTokens: event.estOutputTokens,
                      estCostUsd: event.estCostUsd,
                    }
                  : m
              )
            );
            // Auto-open live Canvas when in Artifact mode or HTML/SVG generated
            const arts = extractArtifactsFromText(accumulatedText);
            if (arts.length > 0 && (modeToUse === 'artifact' || arts[0].language === 'html' || arts[0].language === 'svg')) {
              setActiveArtifact(arts[0]);
            }
          } else if (event.type === 'error') {
            updateThreadMessages(activeThread.id, (prev) =>
              prev.map((m) =>
                m.id === assistantId ? { ...m, error: event.error || 'Generation error.' } : m
              )
            );
          }
        }
      }
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        const message = err instanceof Error ? err.message : 'Streaming failed.';
        setErrorMsg(message);
        updateThreadMessages(activeThread.id, (prev) =>
          prev.map((m) => (m.id === assistantId ? { ...m, error: message } : m))
        );
      }
    } finally {
      setIsStreaming(false);
      abortRef.current = null;
    }
  };

  const regenerateLast = () => {
    if (!activeThread || isStreaming) return;
    const lastUserIdx = [...activeThread.messages].map((m) => m.role).lastIndexOf('user');
    if (lastUserIdx === -1) return;
    const targetUser = activeThread.messages[lastUserIdx];
    const priorHistory = activeThread.messages.slice(0, lastUserIdx);
    void sendMessage({ promptOverride: targetUser.text, historyOverride: priorHistory });
  };

  const handleSaveCurrentPrompt = () => {
    const cleanText = inputText.trim();
    if (!cleanText) return;
    const title = newPromptTitle.trim() || cleanText.slice(0, 32);
    setSavedPrompts((prev) => [
      { id: `pr-${Date.now()}`, title, prompt: cleanText, outputMode },
      ...prev,
    ]);
    setNewPromptTitle('');
  };

  return (
    <div className="space-y-4">
      {/* Studio Toolbar Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white border border-slate-200 rounded-xl px-4 py-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={() => setShowThreadsPanel((v) => !v)}
            aria-label={showThreadsPanel ? 'Hide threads sidebar' : 'Show threads sidebar'}
            className="hidden lg:inline-flex items-center justify-center w-9 h-9 rounded-lg border border-slate-200 text-[#475569] hover:text-[#0F172A] hover:border-slate-300 cursor-pointer"
          >
            {showThreadsPanel ? <PanelLeftClose className="w-4 h-4" /> : <PanelLeftOpen className="w-4 h-4" />}
          </button>
          <div className="min-w-0">
            <h1 className="font-display text-lg sm:text-xl font-semibold text-[#0F172A] truncate">
              AI Studio Workspace
            </h1>
            <p className="text-[11px] text-[#64748B] truncate">
              {modelMeta.label} · {thinkingLevel} thinking · {useSearch ? 'Web Search on' : 'Direct model'}
              {activePersona ? ` · ${PERSONA_PRESETS.find((p) => p.id === activePersona)?.label || ''}` : ''}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setCompareMode((v) => !v);
              setCompareResult(null);
            }}
            className={`inline-flex items-center gap-1.5 min-h-[36px] px-3 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              compareMode
                ? 'bg-[#EFF6FF] border-[#1D4ED8] text-[#1D4ED8]'
                : 'bg-white border-slate-300 text-[#334155] hover:border-slate-400'
            }`}
          >
            <Columns2 className="w-3.5 h-3.5" />
            Compare Models
          </button>

          <button
            type="button"
            onClick={exportThreadMarkdown}
            disabled={!activeThread || activeThread.messages.length === 0}
            className="hidden sm:inline-flex items-center gap-1.5 min-h-[36px] px-3 text-xs font-medium rounded-lg border border-slate-300 bg-white text-[#334155] hover:border-slate-400 disabled:opacity-40 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Export MD
          </button>

          <button
            type="button"
            onClick={() => setShowSettingsPanel((v) => !v)}
            className="inline-flex items-center gap-1.5 min-h-[36px] px-3 text-xs font-medium rounded-lg border border-slate-300 bg-white text-[#334155] hover:border-slate-400 whitespace-nowrap shrink-0 cursor-pointer"
          >
            {showSettingsPanel ? <PanelRightClose className="w-3.5 h-3.5" /> : <PanelRightOpen className="w-3.5 h-3.5" />}
            Settings
          </button>
        </div>
      </div>

      {/* Main 3/4-Pane Responsive Studio Shell */}
      <div className="flex flex-col lg:flex-row gap-4 min-h-[640px]">
        {/* Left: Threads Sidebar (ChatGPT / Claude style) */}
        {showThreadsPanel && (
          <aside className="hidden lg:flex w-[240px] shrink-0 flex-col bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="p-3 border-b border-slate-200 space-y-2">
              <button
                type="button"
                onClick={handleNewThread}
                className="w-full min-h-[38px] inline-flex items-center justify-center gap-2 px-3 text-xs font-medium text-white bg-[#1D4ED8] rounded-lg hover:bg-[#1E40AF] cursor-pointer"
              >
                <MessageSquarePlus className="w-4 h-4" />
                New Thread
              </button>
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={threadSearch}
                  onChange={(e) => setThreadSearch(e.target.value)}
                  placeholder="Search threads..."
                  className="w-full pl-8 pr-2.5 py-1.5 text-xs bg-[#F8FAFC] border border-slate-200 rounded-lg focus:outline-none focus:border-[#1D4ED8]"
                />
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-2 space-y-1">
              {filteredThreads.map((t) => {
                const isActive = t.id === activeThread?.id;
                return (
                  <div
                    key={t.id}
                    className={`group flex items-center gap-1.5 px-2.5 py-2 rounded-lg text-xs transition-colors cursor-pointer ${
                      isActive ? 'bg-[#EFF6FF] text-[#1D4ED8] font-medium' : 'text-[#334155] hover:bg-slate-100'
                    }`}
                    onClick={() => {
                      setActiveThreadId(t.id);
                      setCompareResult(null);
                    }}
                  >
                    <span className="flex-1 truncate">{t.title || 'New thread'}</span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleTogglePin(t.id);
                      }}
                      aria-label={t.pinned ? 'Unpin thread' : 'Pin thread'}
                      className={`p-0.5 rounded hover:bg-white ${t.pinned ? 'text-[#1D4ED8]' : 'text-slate-400 opacity-0 group-hover:opacity-100'} cursor-pointer`}
                    >
                      <Pin className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDeleteThread(t.id);
                      }}
                      aria-label="Delete thread"
                      className="p-0.5 rounded text-slate-400 hover:text-[#DC2626] opacity-0 group-hover:opacity-100 cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                );
              })}
            </div>

            <div className="p-3 border-t border-slate-200 bg-slate-50 flex items-center justify-between text-[11px] text-[#64748B]">
              <span>{threads.length} saved locally</span>
              <button
                type="button"
                onClick={onNavigatePricing}
                className="text-[#1D4ED8] font-medium hover:underline cursor-pointer"
              >
                Pricing
              </button>
            </div>
          </aside>
        )}

        {/* Center: Conversation + Compare + Composer */}
        <section className="flex-1 min-w-0 flex flex-col bg-white border border-slate-200 rounded-xl overflow-hidden">
          {/* Mobile quick thread bar */}
          <div className="lg:hidden flex items-center justify-between gap-2 px-3 py-2 border-b border-slate-200 bg-slate-50">
            <select
              aria-label="Select conversation thread"
              value={activeThread?.id || ''}
              onChange={(e) => setActiveThreadId(e.target.value)}
              className="flex-1 min-w-0 text-xs font-medium text-[#0F172A] bg-white border border-slate-300 rounded-lg px-2.5 py-1.5"
            >
              {filteredThreads.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.title || 'New thread'}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={handleNewThread}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-white bg-[#1D4ED8] rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
            >
              <MessageSquarePlus className="w-3.5 h-3.5" />
              New
            </button>
          </div>

          {/* Compare Configuration Strip */}
          {compareMode && (
            <div className="px-4 py-3 border-b border-slate-200 bg-[#EFF6FF]/60 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="flex items-center gap-2">
                <span className="font-semibold text-[#0F172A] w-12 shrink-0">Model A</span>
                <select
                  value={compareLeftModel}
                  onChange={(e) => {
                    const next = e.target.value as StudioModelId;
                    setCompareLeftModel(next);
                    if (next === 'gemini-4-hydrogen' && compareLeftThink === 'minimal') {
                      setCompareLeftThink('low');
                    }
                  }}
                  className="flex-1 min-w-0 px-2 py-1.5 bg-white border border-slate-300 rounded-lg"
                >
                  {STUDIO_MODELS.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.shortLabel}
                    </option>
                  ))}
                </select>
                <select
                  value={compareLeftThink}
                  onChange={(e) => setCompareLeftThink(e.target.value as ThinkingLevel)}
                  className="px-2 py-1.5 bg-white border border-slate-300 rounded-lg"
                >
                  {compareLeftModel !== 'gemini-4-hydrogen' && <option value="minimal">Minimal</option>}
                  <option value="low">Low</option>
                  <option value="medium">Medium</option>
                  <option value="high">High</option>
                </select>
              </div>

              <div className="flex items-center gap-2">
                <span className="font-semibold text-[#0F172A] w-12 shrink-0">Model B</span>
                <select
                  value={compareRightModel}
                  onChange={(e) => {
                    const next = e.target.value as StudioModelId;
                    setCompareRightModel(next);
                    if (next === 'gemini-4-hydrogen' && compareRightThink === 'minimal') {
                      setCompareRightThink('low');
                    }
                  }}
                  className="flex-1 min-w-0 px-2 py-1.5 bg-white border border-slate-300 rounded-lg"
                >
                  {STUDIO_MODELS.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.shortLabel}
                    </option>
                  ))}
                </select>
                <select
                  value={compareRightThink}
                  onChange={(e) => setCompareRightThink(e.target.value as ThinkingLevel)}
                  className="px-2 py-1.5 bg-white border border-slate-300 rounded-lg"
                >
                  {compareRightModel !== 'gemini-4-hydrogen' && <option value="minimal">Minimal</option>}
                  <option value="low">Low</option>
                  <option value="medium">Medium</option>
                  <option value="high">High</option>
                </select>
              </div>
            </div>
          )}

          {/* Message Stream Area */}
          <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 space-y-5 min-h-[380px] max-h-[620px]">
            {/* Side-by-Side Compare Result */}
            {compareLoading && (
              <div className="flex items-center justify-center gap-2.5 py-12 text-sm text-[#475569]">
                <Loader2 className="w-5 h-5 animate-spin text-[#1D4ED8]" />
                Running both models side by side...
              </div>
            )}

            {compareResult && !compareLoading && (
              <div className="space-y-4">
                <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs text-[#334155]">
                  <span className="font-semibold text-[#0F172A]">Prompt:</span> {compareResult.prompt}
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {[
                    { key: 'left', data: compareResult.left, label: 'Model A' },
                    { key: 'right', data: compareResult.right, label: 'Model B' },
                  ].map(({ key, data, label }) => (
                    <div key={key} className="border border-slate-200 rounded-xl bg-white flex flex-col overflow-hidden">
                      <div className="px-3.5 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-[#0F172A]">
                          {label} · {getModelShort(data.modelId)} ({data.thinkingLevel})
                        </span>
                        <span className="font-mono text-[11px] text-[#64748B] tabular-nums">
                          {data.latencyMs}ms · {data.wordCount}w
                        </span>
                      </div>
                      <div className="p-4 flex-1 overflow-y-auto max-h-[400px]">
                        {data.ok ? (
                          <MarkdownMessage text={data.text} onOpenArtifact={setActiveArtifact} />
                        ) : (
                          <p className="text-xs text-[#DC2626]">{data.error || 'Error running model'}</p>
                        )}
                      </div>
                      {data.ok && (
                        <div className="px-3.5 py-2.5 border-t border-slate-200 bg-slate-50 flex items-center justify-between">
                          <span className="font-mono text-[11px] text-[#64748B] tabular-nums">
                            Est. ${data.estCostUsd.toFixed(5)}
                          </span>
                          <button
                            type="button"
                            onClick={() => adoptCompareSide(data, compareResult.prompt)}
                            className="px-3 py-1.5 text-xs font-medium text-white bg-[#1D4ED8] rounded-lg hover:bg-[#1E40AF] cursor-pointer"
                          >
                            Keep in thread
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Empty Thread Prompt Gallery */}
            {!compareResult && !compareLoading && (!activeThread || activeThread.messages.length === 0) && (
              <div className="py-6 sm:py-10 space-y-6 max-w-2xl mx-auto">
                <div className="text-center space-y-2">
                  <h2 className="font-display text-2xl sm:text-3xl font-semibold text-[#0F172A] [text-wrap:balance]">
                    Chat, reason, search the web, and preview live artifacts
                  </h2>
                  <p className="text-sm text-[#475569]">
                    Switch models, adjust thinking depth, paste screenshots, or compare two models side by side.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {STARTER_CARDS.map((card) => (
                    <button
                      key={card.title}
                      type="button"
                      onClick={() => {
                        setOutputMode(card.mode);
                        if (card.useSearch) setUseSearch(true);
                        void sendMessage({
                          promptOverride: card.prompt,
                          modeOverride: card.mode,
                          searchOverride: card.useSearch ?? useSearch,
                        });
                      }}
                      className="text-left p-4 rounded-xl border border-slate-200 bg-[#F8FAFC] hover:bg-white hover:border-[#1D4ED8]/50 transition-colors cursor-pointer"
                    >
                      <p className="text-sm font-semibold text-[#0F172A]">{card.title}</p>
                      <p className="mt-1 text-xs text-[#64748B]">{card.subtitle}</p>
                    </button>
                  ))}
                </div>

                {savedPrompts.length > 0 && (
                  <div className="pt-4 border-t border-slate-200 space-y-2">
                    <p className="text-xs font-semibold text-[#475569]">Your Saved Prompts</p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {savedPrompts.map((sp) => (
                        <div
                          key={sp.id}
                          className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs"
                        >
                          <button
                            type="button"
                            onClick={() => {
                              setInputText(sp.prompt);
                              setOutputMode(sp.outputMode);
                            }}
                            className="flex-1 text-left truncate font-medium text-[#0F172A] hover:text-[#1D4ED8] cursor-pointer"
                          >
                            {sp.title}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setSavedPrompts((prev) => prev.filter((p) => p.id !== sp.id))
                            }
                            aria-label="Delete saved prompt"
                            className="text-slate-400 hover:text-[#DC2626] cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Conversation Messages */}
            {activeThread?.messages.map((msg, idx) => {
              const isUser = msg.role === 'user';
              const thoughtExpanded = Boolean(expandedThoughts[msg.id]);
              const isLastAssistant =
                !isUser && idx === activeThread.messages.length - 1;

              return (
                <div
                  key={msg.id}
                  className={isUser ? 'flex justify-end' : 'space-y-2'}
                >
                  {isUser ? (
                    <div className="max-w-[85%] sm:max-w-[75%] px-4 py-3 rounded-xl bg-[#1D4ED8] text-white text-sm leading-relaxed whitespace-pre-wrap">
                      {msg.attachmentName && (
                        <p className="text-[11px] text-blue-100 mb-1.5 font-mono">
                          Attached: {msg.attachmentName}
                        </p>
                      )}
                      {msg.text}
                    </div>
                  ) : (
                    <div className="space-y-2 max-w-full">
                      <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#64748B]">
                        <span className="font-semibold text-[#0F172A]">
                          {getModelShort(msg.modelId)}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{msg.thinkingLevel || 'low'} thinking</span>
                        {msg.latencyMs !== undefined && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums">
                              {(msg.latencyMs / 1000).toFixed(2)}s
                            </span>
                          </>
                        )}
                        {msg.estOutputTokens !== undefined && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums">
                              Est. {msg.estInputTokens ?? 0} in / {msg.estOutputTokens} out tok
                            </span>
                          </>
                        )}
                        {msg.estCostUsd !== undefined && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums">
                              ${msg.estCostUsd.toFixed(5)}
                            </span>
                          </>
                        )}
                      </div>

                      {/* Collapsible Reasoning Trace */}
                      {msg.thought && (
                        <div className="rounded-lg border border-slate-200 bg-[#F8FAFC]">
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedThoughts((prev) => ({
                                ...prev,
                                [msg.id]: !prev[msg.id],
                              }))
                            }
                            className="w-full flex items-center gap-2 px-3 py-2 text-xs font-medium text-[#475569] hover:text-[#0F172A] cursor-pointer"
                          >
                            {thoughtExpanded ? (
                              <ChevronDown className="w-3.5 h-3.5" />
                            ) : (
                              <ChevronRight className="w-3.5 h-3.5" />
                            )}
                            Reasoning trace
                          </button>
                          {thoughtExpanded && (
                            <div className="px-3.5 pb-3 text-xs text-[#475569] leading-relaxed whitespace-pre-wrap border-t border-slate-200 pt-2.5">
                              {msg.thought}
                            </div>
                          )}
                        </div>
                      )}

                      {msg.error ? (
                        <div className="flex items-start gap-2 p-3.5 rounded-lg bg-[#FEF2F2] border border-[#DC2626]/30 text-sm text-[#991B1B]">
                          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-[#DC2626]" />
                          <span>{msg.error}</span>
                        </div>
                      ) : msg.text ? (
                        <div className="text-[#1E293B]">
                          <MarkdownMessage
                            text={msg.text}
                            onOpenArtifact={setActiveArtifact}
                          />
                        </div>
                      ) : (
                        isStreaming &&
                        isLastAssistant && (
                          <div className="flex items-center gap-2 text-xs text-[#64748B] py-1">
                            <Loader2 className="w-3.5 h-3.5 animate-spin text-[#1D4ED8]" />
                            Generating response...
                          </div>
                        )
                      )}

                      {/* Grounded Citations */}
                      {msg.sources && msg.sources.length > 0 && (
                        <div className="pt-2 border-t border-slate-100 space-y-1.5">
                          <p className="text-[11px] font-semibold text-[#475569]">Sources</p>
                          <div className="flex flex-wrap gap-2">
                            {msg.sources.map((src, si) => (
                              <a
                                key={`${src.url}-${si}`}
                                href={src.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] text-[#1D4ED8] bg-[#EFF6FF] rounded-md hover:underline max-w-[260px]"
                              >
                                <ExternalLink className="w-3 h-3 shrink-0" />
                                <span className="truncate">{src.title || src.url}</span>
                              </a>
                            ))}
                          </div>
                        </div>
                      )}

                      {/* Turn Action Bar */}
                      {msg.text && !isStreaming && (
                        <div className="flex flex-wrap items-center gap-3 pt-1 text-[11px] text-[#64748B]">
                          <button
                            type="button"
                            onClick={() => void copyMessage(msg.id, msg.text)}
                            className="inline-flex items-center gap-1 hover:text-[#0F172A] cursor-pointer"
                          >
                            {copiedId === msg.id ? (
                              <Check className="w-3.5 h-3.5 text-[#16A34A]" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                            {copiedId === msg.id ? 'Copied' : 'Copy'}
                          </button>
                          <button
                            type="button"
                            onClick={() => toggleSpeak(msg)}
                            className="inline-flex items-center gap-1 hover:text-[#0F172A] cursor-pointer"
                          >
                            {speakingId === msg.id ? (
                              <VolumeX className="w-3.5 h-3.5 text-[#1D4ED8]" />
                            ) : (
                              <Volume2 className="w-3.5 h-3.5" />
                            )}
                            {speakingId === msg.id ? 'Stop' : 'Read aloud'}
                          </button>
                          <button
                            type="button"
                            onClick={() => onSendToAutomate(msg.text)}
                            className="inline-flex items-center gap-1 hover:text-[#1D4ED8] cursor-pointer"
                          >
                            <BookOpen className="w-3.5 h-3.5" />
                            Turn into quiz
                          </button>
                          {isLastAssistant && (
                            <button
                              type="button"
                              onClick={regenerateLast}
                              className="inline-flex items-center gap-1 hover:text-[#0F172A] cursor-pointer"
                            >
                              <RefreshCw className="w-3.5 h-3.5" />
                              Regenerate
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
            <div ref={chatEndRef} />
          </div>

          {errorMsg && (
            <div className="mx-4 mb-2 flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[#FEF2F2] border border-[#DC2626]/30 text-xs text-[#991B1B]">
              <span>{errorMsg}</span>
              <button
                type="button"
                onClick={() => setErrorMsg(null)}
                aria-label="Dismiss error"
                className="cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Composer */}
          <div className="border-t border-slate-200 bg-[#F8FAFC] p-3 sm:p-4 space-y-2.5">
            {attachment && (
              <div className="inline-flex items-center gap-2 px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs">
                <span className="truncate max-w-[200px] font-medium text-[#0F172A]">
                  {attachment.fileName}
                </span>
                <span className="font-mono text-[#64748B] tabular-nums">
                  {Math.max(1, Math.round(attachment.sizeBytes / 1024))} KB
                </span>
                <button
                  type="button"
                  onClick={() => setAttachment(null)}
                  aria-label="Remove attachment"
                  className="text-slate-400 hover:text-[#DC2626] cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
              <button
                type="button"
                onClick={() => setUseSearch((v) => !v)}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md border font-medium cursor-pointer transition-colors ${
                  useSearch
                    ? 'bg-[#EFF6FF] border-[#1D4ED8] text-[#1D4ED8]'
                    : 'bg-white border-slate-300 text-[#475569] hover:text-[#0F172A]'
                }`}
              >
                <Globe className="w-3 h-3" />
                Web Search
              </button>
              <button
                type="button"
                onClick={() => setUseUrlContext((v) => !v)}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md border font-medium cursor-pointer transition-colors ${
                  useUrlContext
                    ? 'bg-[#EFF6FF] border-[#1D4ED8] text-[#1D4ED8]'
                    : 'bg-white border-slate-300 text-[#475569] hover:text-[#0F172A]'
                }`}
              >
                <Link2 className="w-3 h-3" />
                URL Reader
              </button>

              <div className="flex items-center gap-0.5 p-0.5 bg-slate-200/70 rounded-md ml-auto">
                {(['chat', 'artifact', 'json'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setOutputMode(m)}
                    className={`px-2 py-0.5 rounded text-[11px] font-medium cursor-pointer ${
                      outputMode === m ? 'bg-white text-[#0F172A] shadow-xs' : 'text-[#475569]'
                    }`}
                  >
                    {m === 'chat' ? 'Chat' : m === 'artifact' ? 'Canvas' : 'JSON'}
                  </button>
                ))}
              </div>
            </div>

            {useUrlContext && (
              <input
                type="text"
                value={urlsText}
                onChange={(e) => setUrlsText(e.target.value)}
                placeholder="Paste public URLs separated by spaces or commas (up to 5)..."
                className="w-full px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#1D4ED8]"
              />
            )}

            <div className="flex items-end gap-2">
              <input
                ref={fileRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif,application/pdf"
                className="hidden"
                onChange={(e) => handleFile(e.target.files?.[0])}
              />
              <input
                ref={cameraRef}
                type="file"
                accept="image/*"
                capture="environment"
                className="hidden"
                onChange={(e) => handleFile(e.target.files?.[0])}
              />

              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                aria-label="Attach PDF or image"
                className="min-h-[42px] min-w-[38px] inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white text-[#475569] hover:text-[#1D4ED8] hover:border-[#1D4ED8] cursor-pointer"
              >
                <FileUp className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => cameraRef.current?.click()}
                aria-label="Scan with camera"
                className="md:hidden min-h-[42px] min-w-[38px] inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white text-[#475569] hover:text-[#1D4ED8] cursor-pointer"
              >
                <Camera className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={toggleVoiceInput}
                aria-label={isListening ? 'Stop voice input' : 'Voice input'}
                className={`min-h-[42px] min-w-[38px] inline-flex items-center justify-center rounded-lg border cursor-pointer ${
                  isListening
                    ? 'border-[#DC2626] bg-[#FEF2F2] text-[#DC2626]'
                    : 'border-slate-300 bg-white text-[#475569] hover:text-[#1D4ED8]'
                }`}
              >
                {isListening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
              </button>

              <textarea
                rows={2}
                value={inputText}
                onChange={(e) => setInputText(e.target.value)}
                onPaste={handlePaste}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void sendMessage();
                  }
                }}
                placeholder={
                  compareMode
                    ? 'Enter a prompt to compare Model A vs Model B...'
                    : 'Ask anything, paste a screenshot, or request a live HTML/SVG artifact...'
                }
                className="flex-1 px-3 py-2 text-sm text-[#0F172A] placeholder:text-slate-400 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#1D4ED8] resize-none leading-snug"
              />

              {isStreaming ? (
                <button
                  type="button"
                  onClick={() => abortRef.current?.abort()}
                  aria-label="Stop generation"
                  className="min-h-[42px] px-4 inline-flex items-center gap-1.5 rounded-lg bg-[#0F172A] text-white text-xs font-medium hover:bg-slate-800 cursor-pointer"
                >
                  <Square className="w-3.5 h-3.5" />
                  Stop
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void sendMessage()}
                  disabled={compareLoading || (!inputText.trim() && !attachment)}
                  className="min-h-[42px] px-4 inline-flex items-center gap-1.5 rounded-lg bg-[#1D4ED8] text-white text-xs font-medium hover:bg-[#1E40AF] disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Send className="w-3.5 h-3.5" />
                  {compareMode ? 'Compare' : 'Send'}
                </button>
              )}
            </div>
          </div>
        </section>

        {/* Artifact Canvas Pane (Claude / ChatGPT Canvas style) */}
        {activeArtifact && (
          <div className="w-full lg:w-[440px] shrink-0 min-h-[460px]">
            <ArtifactPane
              artifact={activeArtifact}
              onClose={() => setActiveArtifact(null)}
              onSendToAutomate={(content) => onSendToAutomate(content)}
            />
          </div>
        )}

        {/* Right: Run Settings Drawer (Google AI Studio / Gemini-in-Chrome style) */}
        {showSettingsPanel && !activeArtifact && (
          <aside className="w-full lg:w-[300px] shrink-0 bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col">
            <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#0F172A]">
                <Settings2 className="w-4 h-4 text-[#1D4ED8]" />
                Run Settings
              </div>
              <button
                type="button"
                onClick={() => setShowSettingsPanel(false)}
                aria-label="Close run settings"
                className="text-slate-400 hover:text-[#0F172A] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-5 text-xs">
              {/* Model Picker */}
              <div className="space-y-1.5">
                <label htmlFor="studio-model" className="block font-semibold text-[#0F172A]">
                  Model
                </label>
                <select
                  id="studio-model"
                  value={modelId}
                  onChange={(e) => setModelId(e.target.value as StudioModelId)}
                  className="w-full min-h-[38px] px-2.5 py-1.5 bg-[#F8FAFC] border border-slate-300 rounded-lg text-xs text-[#0F172A] focus:outline-none focus:border-[#1D4ED8]"
                >
                  {STUDIO_MODELS.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label}
                    </option>
                  ))}
                </select>
                <p className="text-[11px] text-[#64748B] leading-snug">{modelMeta.description}</p>
              </div>

              {/* Thinking Depth */}
              <div className="space-y-2 pt-3 border-t border-slate-200">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-[#0F172A]">Thinking Depth</span>
                  <span className="font-mono text-[#1D4ED8] capitalize">{thinkingLevel}</span>
                </div>
                <div className="grid grid-cols-4 gap-1 p-1 bg-slate-100 rounded-lg">
                  {(['minimal', 'low', 'medium', 'high'] as const).map((lvl) => {
                    const disabled = lvl === 'minimal' && !modelMeta.supportsMinimal;
                    return (
                      <button
                        key={lvl}
                        type="button"
                        disabled={disabled}
                        onClick={() => setThinkingLevel(lvl)}
                        className={`py-1.5 text-[11px] font-medium rounded-md capitalize cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed ${
                          thinkingLevel === lvl
                            ? 'bg-white text-[#0F172A] shadow-xs'
                            : 'text-[#475569]'
                        }`}
                      >
                        {lvl === 'minimal' ? 'Min' : lvl}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Response Length */}
              <div className="space-y-2 pt-3 border-t border-slate-200">
                <span className="block font-semibold text-[#0F172A]">Response Length</span>
                <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 rounded-lg">
                  {(['concise', 'balanced', 'comprehensive'] as const).map((len) => (
                    <button
                      key={len}
                      type="button"
                      onClick={() => setResponseLength(len)}
                      className={`py-1.5 text-[11px] font-medium rounded-md capitalize cursor-pointer ${
                        responseLength === len
                          ? 'bg-white text-[#0F172A] shadow-xs'
                          : 'text-[#475569]'
                      }`}
                    >
                      {len === 'comprehensive' ? 'Detailed' : len}
                    </button>
                  ))}
                </div>
              </div>

              {/* Persona / System Instructions (Claude Projects / Custom GPTs / AI Studio) */}
              <div className="space-y-2 pt-3 border-t border-slate-200">
                <span className="block font-semibold text-[#0F172A]">
                  System Instructions & Personas
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {PERSONA_PRESETS.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => {
                        setActivePersona(p.id);
                        setSystemInstruction(p.instruction);
                      }}
                      className={`px-2 py-1 rounded-md border text-[11px] font-medium cursor-pointer ${
                        activePersona === p.id
                          ? 'bg-[#EFF6FF] border-[#1D4ED8] text-[#1D4ED8]'
                          : 'bg-[#F8FAFC] border-slate-200 text-[#475569] hover:text-[#0F172A]'
                      }`}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
                <textarea
                  rows={4}
                  value={systemInstruction}
                  onChange={(e) => {
                    setSystemInstruction(e.target.value);
                    setActivePersona('');
                  }}
                  placeholder="Define role, tone, grading standards, or formatting rules..."
                  className="w-full px-2.5 py-2 text-xs bg-[#F8FAFC] border border-slate-300 rounded-lg focus:outline-none focus:bg-white focus:border-[#1D4ED8] resize-y"
                />
              </div>

              {/* Structured JSON Schema Builder */}
              {outputMode === 'json' && (
                <div className="space-y-2 pt-3 border-t border-slate-200">
                  <span className="block font-semibold text-[#0F172A]">JSON Schema</span>
                  <div className="flex flex-wrap gap-1.5">
                    {SCHEMA_PRESETS.map((sp) => (
                      <button
                        key={sp.id}
                        type="button"
                        onClick={() => setJsonSchemaText(sp.schema)}
                        className="px-2 py-1 rounded-md bg-slate-100 hover:bg-slate-200 text-[11px] font-medium text-[#334155] cursor-pointer"
                      >
                        {sp.label}
                      </button>
                    ))}
                  </div>
                  <textarea
                    rows={6}
                    value={jsonSchemaText}
                    onChange={(e) => setJsonSchemaText(e.target.value)}
                    className="w-full px-2.5 py-2 font-mono text-[11px] bg-[#0F172A] text-slate-100 rounded-lg border border-slate-700 focus:outline-none focus:border-[#1D4ED8]"
                  />
                  {(useSearch || useUrlContext) && (
                    <p className="text-[11px] text-[#D97706]">
                      Turn off Web Search / URL Reader to enforce strict JSON schema output.
                    </p>
                  )}
                </div>
              )}

              {/* Optional Deterministic Seed */}
              <div className="space-y-1.5 pt-3 border-t border-slate-200">
                <label htmlFor="studio-seed" className="block font-semibold text-[#0F172A]">
                  Deterministic Seed (optional)
                </label>
                <input
                  id="studio-seed"
                  type="number"
                  value={seedText}
                  onChange={(e) => setSeedText(e.target.value)}
                  placeholder="e.g. 42 for reproducible output"
                  className="w-full px-2.5 py-1.5 text-xs font-mono bg-[#F8FAFC] border border-slate-300 rounded-lg focus:outline-none focus:border-[#1D4ED8]"
                />
              </div>

              {/* Save Prompt Preset */}
              <div className="space-y-2 pt-3 border-t border-slate-200">
                <span className="block font-semibold text-[#0F172A]">Save Current Prompt</span>
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    value={newPromptTitle}
                    onChange={(e) => setNewPromptTitle(e.target.value)}
                    placeholder="Preset name..."
                    className="flex-1 min-w-0 px-2.5 py-1.5 text-xs bg-[#F8FAFC] border border-slate-300 rounded-lg focus:outline-none focus:border-[#1D4ED8]"
                  />
                  <button
                    type="button"
                    onClick={handleSaveCurrentPrompt}
                    disabled={!inputText.trim()}
                    className="px-3 py-1.5 text-xs font-medium text-white bg-[#1D4ED8] rounded-lg hover:bg-[#1E40AF] disabled:opacity-40 cursor-pointer"
                  >
                    Save
                  </button>
                </div>
              </div>
            </div>
          </aside>
        )}
      </div>
    </div>
  );
}
