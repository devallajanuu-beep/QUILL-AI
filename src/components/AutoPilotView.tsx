import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Check,
  Copy,
  Download,
  ExternalLink,
  Globe,
  History,
  LayoutGrid,
  ListOrdered,
  Loader2,
  Maximize2,
  MessageSquare,
  Minimize2,
  MousePointer2,
  PanelRightClose,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Search,
  Send,
  Settings2,
  Trash2,
  Wand2,
  Zap,
} from 'lucide-react';
import {
  buildChromeExtensionFiles,
  downloadExtensionZip,
} from '../lib/chromeExtension';
import {
  STUDIO_MODELS,
  type AssignmentDraft,
  type AssignmentRecord,
  type GroundedSource,
  type ModelTier,
  type NavTab,
  type StudioModelId,
} from '../types';
import { RatedAiPanel } from './RatedAiPanel';
import { ChromeWebWorkspace, type GeneratedTopicPayload } from './ChromeWebWorkspace';
import { MarkdownMessage } from './MarkdownMessage';

interface AutoPilotViewProps {
  currentDraft: AssignmentDraft | null;
  myAssignments: AssignmentRecord[];
  onNavigate?: (tab: NavTab) => void;
  onOpenCommandPalette?: () => void;
}

interface PilotMcq {
  id: string;
  prompt: string;
  options: string[];
}

interface PilotShort {
  id: string;
  prompt: string;
}

interface TopicSection {
  id: string;
  tabLabel: string;
  title: string;
  passage: string;
  mcqs: PilotMcq[];
  shortAnswers: PilotShort[];
}

interface SolvedAnswer {
  id: string;
  type: string;
  selectedOptionIndex: number;
  textAnswer: string;
  reason: string;
}

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  sources?: GroundedSource[];
}

interface PlatformLink {
  id: string;
  name: string;
  url: string;
}

type SpeedPreset = 1 | 2 | 4 | 8;
type SideTab = 'chat' | 'settings' | 'topics' | 'history' | 'extension';
type TopicStatus = 'pending' | 'reading' | 'answering' | 'done';

interface PilotRunRecord {
  id: string;
  timestamp: number;
  mode: 'Quiz / LMS' | 'Rated AI';
  topicsCompleted: number;
  totalTopics: number;
  questionsAnswered: number;
  durationSec: number;
  modelLabel: string;
  sourceLabel: string;
}

const SPLIT_PCT_KEY = 'quillmark_split_pct_v1';
const RUN_HISTORY_KEY = 'quillmark_pilot_history_v1';

const DEFAULT_PLATFORMS: PlatformLink[] = [
  { id: 'classroom', name: 'Google Classroom', url: 'https://classroom.google.com' },
  { id: 'forms', name: 'Google Forms', url: 'https://docs.google.com/forms' },
  { id: 'canvas', name: 'Canvas LMS', url: 'https://www.instructure.com/canvas' },
  { id: 'khan', name: 'Khan Academy', url: 'https://www.khanacademy.org' },
  { id: 'moodle', name: 'Moodle', url: 'https://moodle.org' },
];

const DEFAULT_MULTI_TOPICS: TopicSection[] = [
  {
    id: 'topic-bio',
    tabLabel: '1. Biology',
    title: 'Photosynthesis & Cellular Energy',
    passage:
      'Plant cells convert light energy into chemical energy inside chloroplasts. Chlorophyll absorbs red and blue wavelengths and reflects green light, giving leaves their color. During light-dependent reactions, water splits to release oxygen and produce ATP and NADPH, which then power the Calvin cycle to convert carbon dioxide into glucose.',
    mcqs: [
      {
        id: 'bio-m1',
        prompt: 'Which organelle performs photosynthesis in plant cells?',
        options: ['Mitochondria', 'Chloroplast', 'Ribosome', 'Lysosome'],
      },
      {
        id: 'bio-m2',
        prompt: 'Which gas is released when water splits in the light-dependent reactions?',
        options: ['Carbon dioxide', 'Nitrogen', 'Oxygen', 'Methane'],
      },
    ],
    shortAnswers: [
      {
        id: 'bio-s1',
        prompt: 'Why do most plant leaves appear green to the human eye?',
      },
    ],
  },
  {
    id: 'topic-econ',
    tabLabel: '2. Economics',
    title: 'Supply, Demand & Equilibrium',
    passage:
      'Market equilibrium occurs where quantity demanded equals quantity supplied. Higher production costs shift the supply curve leftward, increasing equilibrium price and reducing equilibrium quantity. Rising consumer income shifts demand rightward for normal goods, driving both equilibrium price and quantity upward.',
    mcqs: [
      {
        id: 'econ-m1',
        prompt: 'At market equilibrium, quantity demanded equals:',
        options: ['Total tax revenue', 'Quantity supplied', 'Fixed cost', 'Price floor'],
      },
      {
        id: 'econ-m2',
        prompt: 'A raw material shortage that raises costs shifts the supply curve:',
        options: ['Rightward', 'Leftward', 'Vertically flat', 'No shift'],
      },
    ],
    shortAnswers: [
      {
        id: 'econ-s1',
        prompt: 'State what happens to price and quantity when demand rises for a normal good.',
      },
    ],
  },
  {
    id: 'topic-hist',
    tabLabel: '3. History',
    title: 'The Industrial Revolution',
    passage:
      'Beginning in late 18th-century Britain, the Industrial Revolution transformed agrarian economies into mechanized manufacturing centers. Steam engines, coal mining, iron smelting, and railroads dramatically increased output and urbanization, while difficult factory conditions eventually led to labor unions and workplace reform laws.',
    mcqs: [
      {
        id: 'hist-m1',
        prompt: 'Where did the First Industrial Revolution begin?',
        options: ['France', 'Britain', 'Brazil', 'Japan'],
      },
      {
        id: 'hist-m2',
        prompt: 'Which invention most directly sped up factory production and overland transport?',
        options: ['Steam engine', 'Compass', 'Printing press', 'Astrolabe'],
      },
    ],
    shortAnswers: [
      {
        id: 'hist-s1',
        prompt: 'Name one social challenge caused by rapid urbanization during industrialization.',
      },
    ],
  },
];

const PLATFORMS_KEY = 'quillmark_custom_platforms_v1';

export function AutoPilotView({
  currentDraft,
  myAssignments,
  onNavigate,
  onOpenCommandPalette,
}: AutoPilotViewProps) {
  const [topics, setTopics] = useState<TopicSection[]>(DEFAULT_MULTI_TOPICS);
  const [activeTopicIdx, setActiveTopicIdx] = useState(0);
  const [topicStatuses, setTopicStatuses] = useState<Record<string, TopicStatus>>({});
  const [activeSourceLabel, setActiveSourceLabel] = useState('Default 3-Topic Pack');

  // Resizable Split Shell (defaults to 75% Chrome / 25% QuillMark)
  const [panelOpen, setPanelOpen] = useState(true);
  const [chromePct, setChromePct] = useState<number>(() => {
    try {
      const raw = Number(localStorage.getItem(SPLIT_PCT_KEY));
      if (Number.isFinite(raw) && raw >= 50 && raw <= 86) return raw;
    } catch {
      // ignore
    }
    return 75;
  });
  const [isDraggingSplit, setIsDraggingSplit] = useState(false);
  const [sideTab, setSideTab] = useState<SideTab>('chat');
  const [mobilePane, setMobilePane] = useState<'chrome' | 'app'>('chrome');
  const [customChatContext, setCustomChatContext] = useState<{ label: string; text: string } | null>(null);
  const splitContainerRef = useRef<HTMLDivElement>(null);

  // Fast Settings
  const [speed, setSpeed] = useState<SpeedPreset>(4);
  const [autoSubmit, setAutoSubmit] = useState(true);
  const [autoAdvance, setAutoAdvance] = useState(true);
  const [fastMode, setFastMode] = useState(true);
  const [scanChoices, setScanChoices] = useState(true);
  const [autoTypeShort, setAutoTypeShort] = useState(true);
  const [modelTier, setModelTier] = useState<ModelTier>('economy');
  const [chatModelId, setChatModelId] = useState<StudioModelId>('gemini-helium');
  const [chatUseSearch, setChatUseSearch] = useState(false);
  const [pilotMode, setPilotMode] = useState<'lms' | 'rated_ai' | 'web'>('lms');
  const [ratedContext, setRatedContext] = useState('');
  const [submittedTopics, setSubmittedTopics] = useState<Record<string, string>>({});

  // Playback State
  const [isRunning, setIsRunning] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [statusText, setStatusText] = useState('Ready — press Run to read, answer, submit, and advance.');
  const [activePhase, setActivePhase] = useState<'idle' | 'reading' | 'answering' | 'next' | 'done'>('idle');
  const [cursor, setCursor] = useState({
    x: 40,
    y: 40,
    visible: false,
    clicking: false,
    label: 'QuillMark',
  });
  const [selectedMcq, setSelectedMcq] = useState<Record<string, number>>({});
  const [typedShort, setTypedShort] = useState<Record<string, string>>({});
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Side Panel Chat
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([
    {
      id: 'welcome',
      role: 'assistant',
      text: 'Ask anything about the active topic, request an explanation for any choice, or use Settings to adjust cursor speed and auto-advance.',
    },
  ]);
  const [chatInput, setChatInput] = useState('');
  const [chatLoading, setChatLoading] = useState(false);

  // Add Custom Topic & AI URL/Notes Generator
  const [newTopicTitle, setNewTopicTitle] = useState('');
  const [newTopicPassage, setNewTopicPassage] = useState('');
  const [newTopicMcq, setNewTopicMcq] = useState('');
  const [newTopicOptions, setNewTopicOptions] = useState('');
  const [newTopicShort, setNewTopicShort] = useState('');
  const [genSourceInput, setGenSourceInput] = useState('');
  const [genCount, setGenCount] = useState(3);
  const [isGeneratingTopics, setIsGeneratingTopics] = useState(false);
  const [runHistory, setRunHistory] = useState<PilotRunRecord[]>(() => {
    try {
      const saved = localStorage.getItem(RUN_HISTORY_KEY);
      if (saved) return JSON.parse(saved) as PilotRunRecord[];
    } catch {
      // ignore
    }
    return [];
  });

  // Platforms & Chrome Extension
  const [platforms, setPlatforms] = useState<PlatformLink[]>(() => {
    try {
      const saved = localStorage.getItem(PLATFORMS_KEY);
      if (saved) return JSON.parse(saved) as PlatformLink[];
    } catch {
      // ignore
    }
    return DEFAULT_PLATFORMS;
  });
  const [newPlatName, setNewPlatName] = useState('');
  const [newPlatUrl, setNewPlatUrl] = useState('');
  const [copiedFile, setCopiedFile] = useState<string | null>(null);
  const [zipDownloaded, setZipDownloaded] = useState(false);

  const stageRef = useRef<HTMLDivElement>(null);
  const topicRef = useRef<HTMLDivElement>(null);
  const nextBtnRef = useRef<HTMLButtonElement>(null);
  const optionRefs = useRef<Record<string, HTMLElement | null>>({});
  const shortRefs = useRef<Record<string, HTMLTextAreaElement | null>>({});
  const abortRef = useRef(false);
  const pausedRef = useRef(false);
  const speedRef = useRef<SpeedPreset>(speed);
  const autoSubmitRef = useRef(autoSubmit);
  const autoAdvanceRef = useRef(autoAdvance);
  const scanChoicesRef = useRef(scanChoices);
  const autoTypeRef = useRef(autoTypeShort);
  const chatEndRef = useRef<HTMLDivElement>(null);
  const prefetchCache = useRef<Map<string, Promise<Map<string, SolvedAnswer>>>>(new Map());

  useEffect(() => { pausedRef.current = isPaused; }, [isPaused]);
  useEffect(() => { speedRef.current = speed; }, [speed]);
  useEffect(() => { autoSubmitRef.current = autoSubmit; }, [autoSubmit]);
  useEffect(() => { autoAdvanceRef.current = autoAdvance; }, [autoAdvance]);
  useEffect(() => { scanChoicesRef.current = scanChoices; }, [scanChoices]);
  useEffect(() => { autoTypeRef.current = autoTypeShort; }, [autoTypeShort]);
  useEffect(() => () => { abortRef.current = true; }, []);
  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [chatMessages, chatLoading]);

  // Persist draggable split percentage
  useEffect(() => {
    try {
      localStorage.setItem(SPLIT_PCT_KEY, String(Math.round(chromePct)));
    } catch {
      // ignore
    }
  }, [chromePct]);

  // Pointer drag logic for the Chrome / QuillMark divider
  useEffect(() => {
    if (!isDraggingSplit) return;
    const onMove = (e: PointerEvent) => {
      const container = splitContainerRef.current;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      if (rect.width <= 0) return;
      const rawPct = ((e.clientX - rect.left) / rect.width) * 100;
      setChromePct(Math.max(50, Math.min(86, Math.round(rawPct))));
    };
    const onUp = () => setIsDraggingSplit(false);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [isDraggingSplit]);

  const recordRun = (record: Omit<PilotRunRecord, 'id' | 'timestamp'>) => {
    const entry: PilotRunRecord = {
      ...record,
      id: `run-${Date.now()}`,
      timestamp: Date.now(),
    };
    setRunHistory((prev) => {
      const updated = [entry, ...prev].slice(0, 30);
      try {
        localStorage.setItem(RUN_HISTORY_KEY, JSON.stringify(updated));
      } catch {
        // ignore
      }
      return updated;
    });
  };

  const activeTopic = topics[activeTopicIdx] || topics[0];
  const apiOrigin = typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000';
  const extFiles = useMemo(() => buildChromeExtensionFiles(apiOrigin), [apiOrigin]);

  const completedCount = topics.filter((t) => topicStatuses[t.id] === 'done').length;

  const sleep = async (ms: number) => {
    let elapsed = 0;
    const target = Math.max(10, ms);
    while (elapsed < target) {
      if (abortRef.current) return;
      if (!pausedRef.current) {
        const step = Math.min(25, target - elapsed);
        await new Promise((r) => setTimeout(r, step));
        elapsed += step;
      } else {
        await new Promise((r) => setTimeout(r, 60));
      }
    }
  };

  const fetchTopicSolutions = (topic: TopicSection): Promise<Map<string, SolvedAnswer>> => {
    const cached = prefetchCache.current.get(topic.id);
    if (cached) return cached;

    const promise = (async () => {
      const questionsPayload = [
        ...topic.mcqs.map((q) => ({ id: q.id, type: 'mcq', prompt: q.prompt, options: q.options })),
        ...topic.shortAnswers.map((q) => ({ id: q.id, type: 'short', prompt: q.prompt })),
      ];
      const res = await fetch('/api/solve-dom', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          topicContext: `${topic.title}\n${topic.passage}`,
          questions: questionsPayload,
          modelTier,
          fastMode,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || 'Could not solve topic questions.');
      }
      const map = new Map<string, SolvedAnswer>();
      for (const ans of data.answers || []) {
        map.set(ans.id, ans);
      }
      return map;
    })();

    prefetchCache.current.set(topic.id, promise);
    promise.catch(() => prefetchCache.current.delete(topic.id));
    return promise;
  };

  const moveCursorTo = async (
    el: HTMLElement | null,
    label: string,
    click = false,
    speedMultiplier = 1
  ) => {
    if (!el || !stageRef.current || abortRef.current) return;
    el.scrollIntoView({ behavior: 'auto', block: 'nearest' });
    const s = speedRef.current * speedMultiplier;
    const stageRect = stageRef.current.getBoundingClientRect();
    const targetRect = el.getBoundingClientRect();
    const x = Math.max(
      12,
      Math.min(
        stageRect.width - 105,
        targetRect.left - stageRect.left + Math.min(targetRect.width * 0.35, 84)
      )
    );
    const y = Math.max(
      12,
      targetRect.top - stageRect.top + stageRef.current.scrollTop + targetRect.height / 2
    );
    setCursor({ x, y, visible: true, clicking: false, label });
    await sleep(Math.round(520 / s));
    if (click && !abortRef.current) {
      setCursor((prev) => ({ ...prev, clicking: true }));
      await sleep(Math.round(210 / s));
      setCursor((prev) => ({ ...prev, clicking: false }));
    }
  };

  const resetAll = () => {
    abortRef.current = true;
    setIsRunning(false);
    setIsPaused(false);
    setActivePhase('idle');
    setTopicStatuses({});
    setSubmittedTopics({});
    setSelectedMcq({});
    setTypedShort({});
    setReasons({});
    setErrorMsg(null);
    prefetchCache.current.clear();
    setCursor((prev) => ({ ...prev, visible: false, clicking: false }));
    setStatusText('Reset — ready to run through all topics.');
  };

  const runFromTopic = async (startIdx: number) => {
    abortRef.current = true;
    await new Promise((r) => setTimeout(r, 30));
    abortRef.current = false;
    setIsRunning(true);
    setIsPaused(false);
    setErrorMsg(null);

    const runStartMs = Date.now();
    let runTopicsDone = 0;
    let runQuestionsAnswered = 0;

    try {
      // Prefetch current and next topic immediately for zero waiting between topics
      prefetchCache.current.clear();
      if (topics[startIdx]) void fetchTopicSolutions(topics[startIdx]);
      if (topics[startIdx + 1]) void fetchTopicSolutions(topics[startIdx + 1]);

      for (let tIdx = startIdx; tIdx < topics.length; tIdx++) {
        if (abortRef.current) break;
        const topic = topics[tIdx];
        setActiveTopicIdx(tIdx);
        setTopicStatuses((prev) => ({ ...prev, [topic.id]: 'reading' }));
        setActivePhase('reading');
        setStatusText(`Topic ${tIdx + 1}/${topics.length}: Reading "${topic.title}"...`);

        // Prefetch upcoming topic while reading this one
        if (topics[tIdx + 1]) {
          void fetchTopicSolutions(topics[tIdx + 1]);
        }

        // Wait a frame so DOM refs for the newly active topic mount
        await sleep(70);
        const solvePromise = fetchTopicSolutions(topic);
        await moveCursorTo(topicRef.current, `Read Topic ${tIdx + 1}`, false, 1.2);
        const answerMap = await solvePromise;

        if (abortRef.current) break;
        setTopicStatuses((prev) => ({ ...prev, [topic.id]: 'answering' }));
        setActivePhase('answering');

        // Navigate MCQ choices & click answers
        for (let qi = 0; qi < topic.mcqs.length; qi++) {
          if (abortRef.current) break;
          const q = topic.mcqs[qi];
          const solved = answerMap.get(q.id);
          const correctIdx = Math.max(
            0,
            Math.min(q.options.length - 1, Number(solved?.selectedOptionIndex) || 0)
          );

          if (scanChoicesRef.current && correctIdx > 0) {
            setStatusText(`Topic ${tIdx + 1}: Checking choices for Q${qi + 1}...`);
            for (let oi = 0; oi < correctIdx; oi++) {
              if (abortRef.current) break;
              await moveCursorTo(
                optionRefs.current[`${q.id}:${oi}`],
                `Check ${String.fromCharCode(65 + oi)}`,
                false,
                2.2
              );
            }
          }

          const letter = String.fromCharCode(65 + correctIdx);
          setStatusText(`Topic ${tIdx + 1}: Selecting ${letter} on Q${qi + 1}...`);
          await moveCursorTo(
            optionRefs.current[`${q.id}:${correctIdx}`],
            `Click ${letter}`,
            true,
            1.15
          );
          if (abortRef.current) break;
          setSelectedMcq((prev) => ({ ...prev, [q.id]: correctIdx }));
          runQuestionsAnswered += 1;
          if (solved?.reason) {
            setReasons((prev) => ({ ...prev, [q.id]: solved.reason }));
          }
          await sleep(Math.round(240 / speedRef.current));
        }

        // Move to Short-Answer fields & auto-type briskly
        if (autoTypeRef.current) {
          for (let si = 0; si < topic.shortAnswers.length; si++) {
            if (abortRef.current) break;
            const q = topic.shortAnswers[si];
            const solved = answerMap.get(q.id);
            const text = (solved?.textAnswer || 'Answer based on the topic passage above.').trim();

            setStatusText(`Topic ${tIdx + 1}: Typing short answer ${si + 1}...`);
            const area = shortRefs.current[q.id];
            await moveCursorTo(area, `Type SA${si + 1}`, true, 1.2);
            area?.focus();

            const chunk = speedRef.current >= 8 ? 12 : speedRef.current >= 4 ? 6 : speedRef.current >= 2 ? 3 : 2;
            let built = '';
            for (let c = 0; c < text.length; c += chunk) {
              if (abortRef.current) break;
              built += text.slice(c, c + chunk);
              setTypedShort((prev) => ({ ...prev, [q.id]: built }));
              await sleep(Math.round(30 / speedRef.current));
            }
            runQuestionsAnswered += 1;
            if (solved?.reason) {
              setReasons((prev) => ({ ...prev, [q.id]: solved.reason }));
            }
          }
        }

        if (abortRef.current) break;
        const hasNext = tIdx < topics.length - 1;

        if (autoSubmitRef.current) {
          setActivePhase('next');
          const actionLabel = hasNext ? 'Submit & Next →' : 'Submit Assignment';
          setStatusText(
            hasNext
              ? `Topic ${tIdx + 1}: Submitting and advancing to Topic ${tIdx + 2}...`
              : `Topic ${tIdx + 1}: Submitting final assignment...`
          );
          await moveCursorTo(nextBtnRef.current, actionLabel, true, 1.2);
          if (abortRef.current) break;
          const timeStr = new Date().toLocaleTimeString([], {
            hour: '2-digit',
            minute: '2-digit',
          });
          setSubmittedTopics((prev) => ({ ...prev, [topic.id]: timeStr }));
          setTopicStatuses((prev) => ({ ...prev, [topic.id]: 'done' }));
          runTopicsDone += 1;
          await sleep(Math.round(280 / speedRef.current));
          if (!hasNext || !autoAdvanceRef.current) {
            break;
          }
        } else {
          setTopicStatuses((prev) => ({ ...prev, [topic.id]: 'done' }));
          runTopicsDone += 1;
          if (hasNext && autoAdvanceRef.current) {
            setActivePhase('next');
            setStatusText(`Moving to Topic ${tIdx + 2}: ${topics[tIdx + 1].title}...`);
            await moveCursorTo(nextBtnRef.current, 'Next Topic →', true, 1.25);
            await sleep(Math.round(260 / speedRef.current));
          } else {
            break;
          }
        }
      }

      if (!abortRef.current) {
        setActivePhase('done');
        const finishedMsg = autoSubmitRef.current
          ? `Submitted all ${topics.length} topics automatically.`
          : autoAdvanceRef.current
            ? `Finished all ${topics.length} topics cleanly.`
            : `Finished Topic ${activeTopicIdx + 1}. Click Next Topic to continue.`;
        setStatusText(finishedMsg);
        setCursor((prev) => ({ ...prev, label: autoSubmitRef.current ? 'Submitted' : 'Done' }));
        if (runTopicsDone > 0) {
          recordRun({
            mode: 'Quiz / LMS',
            topicsCompleted: runTopicsDone,
            totalTopics: topics.length,
            questionsAnswered: runQuestionsAnswered,
            durationSec: Math.max(1, Math.round((Date.now() - runStartMs) / 1000)),
            modelLabel: modelTier === 'deep' ? 'Deep Reasoning' : 'Economy Fast',
            sourceLabel: activeSourceLabel,
          });
        }
      }
    } catch (err) {
      setActivePhase('idle');
      setErrorMsg(err instanceof Error ? err.message : 'Auto-cursor run stopped.');
      setStatusText('Stopped due to an error.');
    } finally {
      setIsRunning(false);
      setIsPaused(false);
    }
  };

  const handleLoadSource = (mode: 'pack' | 'draft' | string) => {
    resetAll();
    if (mode === 'pack') {
      setTopics(DEFAULT_MULTI_TOPICS);
      setActiveSourceLabel('Default 3-Topic Pack');
      setActiveTopicIdx(0);
      return;
    }
    if (mode === 'draft' && currentDraft) {
      setTopics([
        {
          id: `draft-${Date.now()}`,
          tabLabel: '1. Draft',
          title: currentDraft.title,
          passage: currentDraft.sourceSummary || `Topic: ${currentDraft.title} (${currentDraft.subject})`,
          mcqs: currentDraft.mcqs.map((q) => ({ id: q.id, prompt: q.prompt, options: q.options })),
          shortAnswers: currentDraft.shortAnswers.map((q) => ({ id: q.id, prompt: q.prompt })),
        },
      ]);
      setActiveSourceLabel(currentDraft.title.slice(0, 32));
      setActiveTopicIdx(0);
      return;
    }
    if (mode === 'library-all' && myAssignments.length > 0) {
      setTopics(
        myAssignments.slice(0, 6).map((rec, i) => ({
          id: rec.id,
          tabLabel: `${i + 1}. ${rec.subject.slice(0, 10)}`,
          title: rec.title,
          passage: rec.sourceSummary || `Topic: ${rec.title} (${rec.subject})`,
          mcqs: rec.mcqs.map((q) => ({ id: `${rec.id}-${q.id}`, prompt: q.prompt, options: q.options })),
          shortAnswers: rec.shortAnswers.map((q) => ({ id: `${rec.id}-${q.id}`, prompt: q.prompt })),
        }))
      );
      setActiveSourceLabel(`Library (${Math.min(6, myAssignments.length)} sets)`);
      setActiveTopicIdx(0);
    }
  };

  const handleLoadGeneratedTopics = (generated: GeneratedTopicPayload[], sourceTitle: string) => {
    resetAll();
    setTopics(generated);
    setActiveSourceLabel(sourceTitle.slice(0, 34) || 'Web Extracted Quiz');
    setActiveTopicIdx(0);
    setPilotMode('lms');
    setStatusText(`Loaded ${generated.length} AI-generated topics from "${sourceTitle.slice(0, 36)}".`);
  };

  const handleGenerateTopicsFromInput = async (e: React.FormEvent) => {
    e.preventDefault();
    const raw = genSourceInput.trim();
    if (!raw || isGeneratingTopics) return;
    setIsGeneratingTopics(true);
    setErrorMsg(null);
    const looksLikeUrl = /^(https?:\/\/|www\.)/i.test(raw) || (!raw.includes(' ') && raw.includes('.'));
    try {
      const res = await fetch('/api/url-to-topics', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          looksLikeUrl
            ? { url: raw, topicCount: genCount, modelId: chatModelId, fastMode }
            : { sourceText: raw, topicCount: genCount, modelId: chatModelId, fastMode }
        ),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Could not build quiz topics.');
      handleLoadGeneratedTopics(data.topics, data.pageTitle || (looksLikeUrl ? raw : 'Pasted Notes'));
      setGenSourceInput('');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Topic generation failed.');
    } finally {
      setIsGeneratingTopics(false);
    }
  };

  const exportSessionMarkdown = () => {
    const lines: string[] = [
      `# QuillMark Auto-Pilot Report`,
      `Source: ${activeSourceLabel}`,
      `Date: ${new Date().toLocaleString()}`,
      `Completed: ${completedCount}/${topics.length} topics`,
      '',
    ];
    topics.forEach((t, ti) => {
      lines.push(`## ${ti + 1}. ${t.title}`);
      if (submittedTopics[t.id]) lines.push(`Submitted: ${submittedTopics[t.id]}`);
      lines.push('', t.passage, '');
      t.mcqs.forEach((q, qi) => {
        const chosen = selectedMcq[q.id];
        const ans = chosen !== undefined ? `${String.fromCharCode(65 + chosen)}. ${q.options[chosen]}` : 'Unanswered';
        lines.push(`- **Q${qi + 1}:** ${q.prompt}`);
        lines.push(`  - Answer: ${ans}`);
        if (reasons[q.id]) lines.push(`  - Rationale: ${reasons[q.id]}`);
      });
      t.shortAnswers.forEach((q, si) => {
        lines.push(`- **SA${si + 1}:** ${q.prompt}`);
        lines.push(`  - Answer: ${typedShort[q.id] || 'Unanswered'}`);
      });
      lines.push('');
    });
    const blob = new Blob([lines.join('\n')], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `quillmark-report-${Date.now()}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const exportHistoryCsv = () => {
    const header = 'Timestamp,Mode,Source,Topics Completed,Total Topics,Questions Answered,Duration (s),Model\n';
    const rows = runHistory.map((r) =>
      [
        new Date(r.timestamp).toISOString(),
        `"${r.mode}"`,
        `"${r.sourceLabel.replace(/"/g, '""')}"`,
        r.topicsCompleted,
        r.totalTopics,
        r.questionsAnswered,
        r.durationSec,
        `"${r.modelLabel}"`,
      ].join(',')
    );
    const blob = new Blob([header + rows.join('\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `quillmark-run-history.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleAddCustomTopic = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTopicTitle.trim() || !newTopicPassage.trim()) return;
    const opts = newTopicOptions
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 4);
    while (opts.length > 0 && opts.length < 4) opts.push(`Option ${String.fromCharCode(65 + opts.length)}`);
    const id = `custom-${Date.now()}`;
    const nextTopic: TopicSection = {
      id,
      tabLabel: `${topics.length + 1}. ${newTopicTitle.trim().slice(0, 10)}`,
      title: newTopicTitle.trim(),
      passage: newTopicPassage.trim(),
      mcqs: newTopicMcq.trim()
        ? [{ id: `${id}-m1`, prompt: newTopicMcq.trim(), options: opts.length === 4 ? opts : ['Option A', 'Option B', 'Option C', 'Option D'] }]
        : [],
      shortAnswers: newTopicShort.trim() ? [{ id: `${id}-s1`, prompt: newTopicShort.trim() }] : [],
    };
    setTopics((prev) => [...prev, nextTopic]);
    setNewTopicTitle('');
    setNewTopicPassage('');
    setNewTopicMcq('');
    setNewTopicOptions('');
    setNewTopicShort('');
  };

  const sendChatMessage = async (textOverride?: string) => {
    const msg = (textOverride ?? chatInput).trim();
    if (!msg || chatLoading) return;
    setChatInput('');
    const userMsg: ChatMessage = { id: `u-${Date.now()}`, role: 'user', text: msg };
    const nextHistory = [...chatMessages, userMsg];
    setChatMessages(nextHistory);
    setChatLoading(true);

    const topicContext =
      customChatContext && pilotMode === 'web'
        ? customChatContext.text
        : pilotMode === 'rated_ai' && ratedContext
          ? ratedContext
          : [
              `Title: ${activeTopic.title}`,
              `Passage: ${activeTopic.passage}`,
              ...activeTopic.mcqs.map(
                (q, i) => `Q${i + 1}: ${q.prompt} | Options: ${q.options.map((o, oi) => `${String.fromCharCode(65 + oi)}) ${o}`).join(', ')}`
              ),
              ...activeTopic.shortAnswers.map((q, i) => `SA${i + 1}: ${q.prompt}`),
            ].join('\n');

    const answersSummary = [
      ...activeTopic.mcqs
        .filter((q) => selectedMcq[q.id] !== undefined)
        .map((q, i) => `Q${i + 1}: ${String.fromCharCode(65 + selectedMcq[q.id])}${reasons[q.id] ? ` (${reasons[q.id]})` : ''}`),
      ...activeTopic.shortAnswers
        .filter((q) => typedShort[q.id])
        .map((q, i) => `SA${i + 1}: ${typedShort[q.id]}`),
    ].join('\n');

    try {
      const res = await fetch('/api/pilot-chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: msg,
          history: nextHistory.slice(-6).map((m) => ({ role: m.role, text: m.text })),
          topicContext,
          answersSummary,
          modelTier,
          modelId: chatModelId,
          useSearch: chatUseSearch,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Could not reach assistant.');
      setChatMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          text: data.reply,
          sources: Array.isArray(data.sources) ? data.sources : [],
        },
      ]);
    } catch (err) {
      setChatMessages((prev) => [
        ...prev,
        {
          id: `e-${Date.now()}`,
          role: 'assistant',
          text: err instanceof Error ? err.message : 'Unable to reply right now.',
        },
      ]);
    } finally {
      setChatLoading(false);
    }
  };

  const handleCopyFile = async (name: string, content: string) => {
    try {
      await navigator.clipboard.writeText(content);
      setCopiedFile(name);
      setTimeout(() => setCopiedFile(null), 1500);
    } catch {
      // ignore
    }
  };

  const addPlatform = (e: React.FormEvent) => {
    e.preventDefault();
    const name = newPlatName.trim();
    let url = newPlatUrl.trim();
    if (!name || !url) return;
    if (!/^https?:\/\//i.test(url)) url = `https://${url}`;
    const updated = [...platforms, { id: `custom-${Date.now()}`, name, url }];
    setPlatforms(updated);
    setNewPlatName('');
    setNewPlatUrl('');
    try {
      localStorage.setItem(PLATFORMS_KEY, JSON.stringify(updated));
    } catch {
      // ignore
    }
  };

  const removePlatform = (id: string) => {
    const updated = platforms.filter((p) => p.id !== id);
    setPlatforms(updated);
    try {
      localStorage.setItem(PLATFORMS_KEY, JSON.stringify(updated));
    } catch {
      // ignore
    }
  };

  const companionPct = 100 - chromePct;

  return (
    <div className="h-full w-full flex flex-col bg-[#F1F5F9] overflow-hidden">
      {/* Mobile-only 75/25 Switcher */}
      <div className="lg:hidden flex items-center gap-1 p-1.5 bg-white border-b border-slate-200 shrink-0">
        <button
          type="button"
          onClick={() => setMobilePane('chrome')}
          className={`flex-1 py-2 text-xs font-medium rounded-md cursor-pointer ${
            mobilePane === 'chrome' ? 'bg-[#1D4ED8] text-white' : 'text-[#475569] bg-slate-100'
          }`}
        >
          Chrome View (75%)
        </button>
        <button
          type="button"
          onClick={() => setMobilePane('app')}
          className={`flex-1 py-2 text-xs font-medium rounded-md cursor-pointer ${
            mobilePane === 'app' ? 'bg-[#1D4ED8] text-white' : 'text-[#475569] bg-slate-100'
          }`}
        >
          QuillMark App (25%)
        </button>
      </div>

      {/* Resizable Split Shell (defaults to 75% Chrome / 25% QuillMark) */}
      <div
        ref={splitContainerRef}
        className={`relative flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden ${isDraggingSplit ? 'select-none' : ''}`}
      >
        {/* Pointer drag shield prevents iframes from stealing mouse events while resizing */}
        {isDraggingSplit && <div className="fixed inset-0 z-50 cursor-col-resize" />}

        {/* LEFT Chrome Browser Frame (resizable 50%–86% or 100% fullscreen) */}
        <section
          style={{
            flexBasis: panelOpen ? `${chromePct}%` : '100%',
          }}
          className={`${mobilePane === 'app' ? 'hidden lg:flex' : 'flex'} ${
            panelOpen ? 'lg:grow-0 lg:shrink-0' : 'lg:flex-1'
          } flex-1 min-h-0 min-w-0 flex-col bg-white overflow-hidden`}
        >
          {/* Unified Chrome Window Top Bar */}
          <div className="shrink-0 bg-slate-100 border-b border-slate-200 px-3 pt-2 pb-1.5 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1 overflow-x-auto">
              {([
                ['lms', 'Quiz / LMS'],
                ['rated_ai', 'Rated AI'],
                ['web', 'Web Browser'],
              ] as const).map(([mode, lbl]) => (
                <button
                  key={mode}
                  type="button"
                  disabled={isRunning}
                  onClick={() => setPilotMode(mode)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-t-lg border-x border-t whitespace-nowrap cursor-pointer ${
                    pilotMode === mode
                      ? 'bg-white border-slate-200 text-[#0F172A]'
                      : 'border-transparent text-[#64748B] hover:text-[#0F172A]'
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1.5 shrink-0 pb-0.5">
              {/* Quick Split Snap Presets */}
              <div className="hidden xl:flex items-center gap-0.5 p-0.5 bg-slate-200/80 rounded-md mr-1 text-[11px] font-mono tabular-nums">
                {[50, 75, 85].map((pct) => (
                  <button
                    key={pct}
                    type="button"
                    onClick={() => {
                      setChromePct(pct);
                      setPanelOpen(true);
                    }}
                    className={`px-1.5 py-0.5 rounded cursor-pointer ${
                      panelOpen && Math.round(chromePct) === pct
                        ? 'bg-white text-[#0F172A] shadow-xs'
                        : 'text-[#475569] hover:text-[#0F172A]'
                    }`}
                    title={`Snap to ${pct}% Chrome / ${100 - pct}% QuillMark`}
                  >
                    {pct}/{100 - pct}
                  </button>
                ))}
              </div>
              {pilotMode === 'lms' && (!isRunning ? (
                <button
                  type="button"
                  onClick={() => void runFromTopic(activeTopicIdx)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[#1D4ED8] rounded-md hover:bg-[#1E40AF] whitespace-nowrap cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5" />
                  {completedCount > 0 && activeTopicIdx < topics.length - 1 ? 'Continue' : 'Run All'}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setIsPaused((p) => !p)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#0F172A] bg-white border border-slate-300 rounded-md whitespace-nowrap cursor-pointer"
                >
                  {isPaused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
                  {isPaused ? 'Resume' : 'Pause'}
                </button>
              ))}
              {pilotMode === 'lms' && (
                <>
                  <button
                    type="button"
                    onClick={exportSessionMarkdown}
                    aria-label="Export report"
                    title="Export quiz answers report (.md)"
                    className="p-1.5 text-[#475569] bg-white border border-slate-300 rounded-md hover:text-[#0F172A] cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={resetAll}
                    aria-label="Reset topics"
                    className="p-1.5 text-[#475569] bg-white border border-slate-300 rounded-md hover:text-[#0F172A] cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => setPanelOpen((o) => !o)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#0F172A] bg-white border border-slate-300 rounded-md hover:border-[#1D4ED8] hover:text-[#1D4ED8] whitespace-nowrap cursor-pointer"
                title={panelOpen ? 'Expand Chrome to 100% full screen' : 'Restore 75% Chrome / 25% QuillMark split'}
              >
                {panelOpen ? (
                  <>
                    <Maximize2 className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Full 100%</span>
                  </>
                ) : (
                  <>
                    <Minimize2 className="w-3.5 h-3.5" />
                    <span>75 / 25 Split</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {errorMsg && (
            <div
              role="alert"
              className="mx-3 mt-2 flex items-start gap-2 p-2.5 rounded-lg bg-[#FEF2F2] border border-[#DC2626]/30 text-xs text-[#991B1B] shrink-0"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-[#DC2626]" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Chrome Viewport Body (fills 100% of remaining height) */}
          {pilotMode === 'rated_ai' ? (
            <div className="flex-1 min-h-0 flex flex-col">
              <RatedAiPanel
                speed={speed}
                autoSubmit={autoSubmit}
                autoAdvance={autoAdvance}
                fastMode={fastMode}
                modelId={chatModelId}
                onModelChange={setChatModelId}
                onContextUpdate={setRatedContext}
              />
            </div>
          ) : pilotMode === 'web' ? (
            <ChromeWebWorkspace
              modelId={chatModelId}
              fastMode={fastMode}
              customPlatforms={platforms}
              onOpenExtensionTab={() => {
                setPanelOpen(true);
                setSideTab('extension');
                setMobilePane('app');
              }}
              onSendContextToChat={(text, label) => {
                setCustomChatContext({ label, text });
                setPanelOpen(true);
                setSideTab('chat');
                setMobilePane('app');
                void sendChatMessage(`Summarize "${label}" and list the 3 most important takeaways.`);
              }}
              onLoadGeneratedTopics={handleLoadGeneratedTopics}
            />
          ) : (
            <div className="flex-1 min-h-0 flex flex-col bg-white overflow-hidden">
              {/* Sub-bar: Topic Tabs */}
              <div className="shrink-0 bg-[#F8FAFC] border-b border-slate-200 px-3 pt-1.5 flex items-center gap-1 overflow-x-auto">
                {topics.map((t, i) => {
                  const active = i === activeTopicIdx;
                  const st = topicStatuses[t.id];
                  return (
                    <button
                      key={t.id}
                      type="button"
                      disabled={isRunning}
                      onClick={() => setActiveTopicIdx(i)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-t-md border-x border-t transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-default ${
                        active
                          ? 'bg-white border-slate-200 text-[#0F172A]'
                          : 'bg-transparent border-transparent text-[#64748B] hover:text-[#0F172A]'
                      }`}
                    >
                      <span>{t.tabLabel}</span>
                      {st === 'done' && <Check className="w-3.5 h-3.5 text-[#059669]" />}
                    </button>
                  );
                })}
              </div>

              {/* Address & Live Status Bar */}
              <div className="shrink-0 bg-white border-b border-slate-200 px-4 py-1.5 flex flex-wrap items-center justify-between gap-2 text-xs text-[#475569]">
                <div className="flex items-center gap-2 min-w-0">
                  <Globe className="w-3.5 h-3.5 text-[#64748B] shrink-0" />
                  <span className="truncate font-mono text-[11px] text-[#64748B]">
                    quillmark.app/topic/{activeTopicIdx + 1} · {completedCount}/{topics.length} done
                  </span>
                </div>
                <div className="flex items-center gap-1.5 min-w-0">
                  {isRunning && !isPaused && (
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-[#1D4ED8] shrink-0" />
                  )}
                  <span className="truncate max-w-[320px] text-[#334155] font-medium">
                    {statusText}
                  </span>
                </div>
              </div>

              {/* Scrollable Assignment Stage with Live Animated Cursor */}
              <div
                ref={stageRef}
                className="relative flex-1 min-h-0 overflow-y-auto p-5 sm:p-8 space-y-6 bg-white"
              >
            {cursor.visible && (
              <div
                aria-hidden="true"
                style={{
                  transform: `translate3d(${Math.round(cursor.x)}px, ${Math.round(cursor.y)}px, 0)`,
                }}
                className="pointer-events-none absolute top-0 left-0 z-30 transition-transform duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] flex items-start gap-1.5"
              >
                <div className="relative">
                  {cursor.clicking && (
                    <span className="absolute -inset-2 rounded-full border-2 border-[#1D4ED8]/80 animate-ping" />
                  )}
                  <MousePointer2
                    className="w-5 h-5 text-[#1D4ED8] fill-[#1D4ED8] drop-shadow"
                    strokeWidth={1.8}
                  />
                </div>
                <span className="mt-0.5 px-2 py-0.5 rounded bg-[#0F172A] text-white text-[11px] font-medium whitespace-nowrap shadow">
                  {cursor.label}
                </span>
              </div>
            )}

            {/* Topic Reading Card */}
            <div
              ref={topicRef}
              className={`rounded-xl border p-4 sm:p-5 transition-colors duration-200 ${
                activePhase === 'reading'
                  ? 'bg-[#EFF6FF] border-[#1D4ED8]'
                  : 'bg-[#F8FAFC] border-slate-200'
              }`}
            >
              <p className="text-[11px] font-medium text-[#64748B] mb-1">
                Topic {activeTopicIdx + 1} of {topics.length} · Reading Passage
              </p>
              <h2 className="font-display text-xl sm:text-2xl font-semibold text-[#0F172A]">
                {activeTopic.title}
              </h2>
              <p className="mt-2 text-sm text-[#334155] leading-relaxed">
                {activeTopic.passage}
              </p>
            </div>

            {/* MCQs */}
            {activeTopic.mcqs.length > 0 && (
              <div className="space-y-5">
                {activeTopic.mcqs.map((q, qi) => {
                  const chosen = selectedMcq[q.id];
                  return (
                    <div
                      key={q.id}
                      className="pb-5 border-b border-slate-200 last:border-b-0 last:pb-0"
                    >
                      <p className="text-[15px] font-medium text-[#0F172A] mb-2.5">
                        <span className="font-mono text-xs text-[#64748B] mr-2 tabular-nums">
                          {qi + 1}.
                        </span>
                        {q.prompt}
                      </p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {q.options.map((opt, oi) => {
                          const isChosen = chosen === oi;
                          return (
                            <button
                              key={oi}
                              type="button"
                              ref={(el) => {
                                optionRefs.current[`${q.id}:${oi}`] = el;
                              }}
                              onClick={() =>
                                setSelectedMcq((prev) => ({ ...prev, [q.id]: oi }))
                              }
                              className={`min-h-[44px] flex items-center gap-2.5 px-3.5 py-2 text-left text-sm rounded-lg border transition-colors cursor-pointer ${
                                isChosen
                                  ? 'bg-[#ECFDF5] border-[#059669] text-[#0F172A] font-medium'
                                  : 'bg-[#F8FAFC] border-slate-200 text-[#334155] hover:border-slate-300'
                              }`}
                            >
                              <span
                                className={`font-mono text-xs shrink-0 ${
                                  isChosen ? 'text-[#059669] font-semibold' : 'text-[#64748B]'
                                }`}
                              >
                                {String.fromCharCode(65 + oi)}.
                              </span>
                              <span className="flex-1">{opt}</span>
                              {isChosen && <Check className="w-4 h-4 text-[#059669] shrink-0" />}
                            </button>
                          );
                        })}
                      </div>
                      {reasons[q.id] && (
                        <p className="mt-2 text-xs text-[#475569]">
                          <span className="font-semibold text-[#0F172A]">Rationale: </span>
                          {reasons[q.id]}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {/* Short Answers */}
            {activeTopic.shortAnswers.length > 0 && (
              <div className="space-y-4 pt-2 border-t border-slate-200">
                {activeTopic.shortAnswers.map((q, si) => (
                  <div key={q.id} className="space-y-1.5">
                    <label
                      htmlFor={`sa-${q.id}`}
                      className="block text-sm font-medium text-[#0F172A]"
                    >
                      <span className="font-mono text-xs text-[#64748B] mr-2 tabular-nums">
                        SA{si + 1}.
                      </span>
                      {q.prompt}
                    </label>
                    <textarea
                      id={`sa-${q.id}`}
                      ref={(el) => {
                        shortRefs.current[q.id] = el;
                      }}
                      rows={2}
                      value={typedShort[q.id] || ''}
                      onChange={(e) =>
                        setTypedShort((prev) => ({ ...prev, [q.id]: e.target.value }))
                      }
                      placeholder="Auto-cursor types the answer here..."
                      className="w-full px-3.5 py-2 text-sm bg-[#F8FAFC] border border-slate-300 rounded-lg focus:outline-none focus:bg-white focus:border-[#1D4ED8] leading-relaxed"
                    />
                  </div>
                ))}
              </div>
            )}

            {/* Topic Navigation Footer (Cursor clicks Next Topic automatically) */}
            <div className="pt-4 border-t border-slate-200 flex items-center justify-between gap-3">
              <button
                type="button"
                disabled={activeTopicIdx === 0 || isRunning}
                onClick={() => setActiveTopicIdx((i) => Math.max(0, i - 1))}
                className="min-h-[40px] px-4 py-2 text-xs font-medium text-[#475569] bg-white border border-slate-300 rounded-lg hover:text-[#0F172A] disabled:opacity-40 cursor-pointer"
              >
                ← Previous Topic
              </button>

              <div className="flex items-center gap-3">
                {submittedTopics[activeTopic.id] && (
                  <span className="inline-flex items-center gap-1 text-xs font-medium text-[#059669]">
                    <Check className="w-3.5 h-3.5" />
                    Submitted {submittedTopics[activeTopic.id]}
                  </span>
                )}

                {activeTopicIdx < topics.length - 1 ? (
                  <button
                    ref={nextBtnRef}
                    type="button"
                    disabled={isRunning}
                    onClick={() => {
                      const timeStr = new Date().toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      });
                      if (autoSubmit) {
                        setSubmittedTopics((prev) => ({ ...prev, [activeTopic.id]: timeStr }));
                        setTopicStatuses((prev) => ({ ...prev, [activeTopic.id]: 'done' }));
                      }
                      setActiveTopicIdx((i) => Math.min(topics.length - 1, i + 1));
                    }}
                    className={`inline-flex items-center gap-1.5 min-h-[40px] px-4 py-2 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
                      activePhase === 'next'
                        ? 'bg-[#059669] text-white'
                        : 'bg-[#1D4ED8] text-white hover:bg-[#1E40AF]'
                    }`}
                  >
                    {autoSubmit ? 'Submit & Next' : 'Next Topic'}
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                ) : (
                  <button
                    ref={nextBtnRef}
                    type="button"
                    disabled={isRunning}
                    onClick={() => {
                      const timeStr = new Date().toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      });
                      setSubmittedTopics((prev) => ({ ...prev, [activeTopic.id]: timeStr }));
                      setTopicStatuses((prev) => ({ ...prev, [activeTopic.id]: 'done' }));
                      setStatusText(`Submitted all ${topics.length} topics.`);
                    }}
                    className={`inline-flex items-center gap-1.5 min-h-[40px] px-4 py-2 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
                      submittedTopics[activeTopic.id]
                        ? 'bg-[#059669] text-white'
                        : 'bg-[#1D4ED8] text-white hover:bg-[#1E40AF]'
                    }`}
                  >
                    <Check className="w-3.5 h-3.5" />
                    {submittedTopics[activeTopic.id] ? 'Submitted' : 'Submit Assignment'}
                  </button>
                )}
              </div>
            </div>
            </div>
            </div>
          )}
        </section>

        {/* Draggable Split Resize Handle (desktop only) */}
        {panelOpen && (
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label="Resize Chrome and QuillMark panels"
            onPointerDown={(e) => {
              e.preventDefault();
              setIsDraggingSplit(true);
            }}
            onDoubleClick={() => setChromePct(75)}
            title="Drag to resize · Double-click to reset 75 / 25"
            className={`hidden lg:flex w-1.5 shrink-0 cursor-col-resize items-center justify-center border-x border-slate-200 transition-colors ${
              isDraggingSplit ? 'bg-[#1D4ED8]/20' : 'bg-slate-100 hover:bg-[#1D4ED8]/15'
            }`}
          >
            <div className={`w-0.5 h-8 rounded-full ${isDraggingSplit ? 'bg-[#1D4ED8]' : 'bg-slate-300'}`} />
          </div>
        )}

        {/* RIGHT QuillMark Companion App (defaults to 25%, resizable 14%–50%) */}
        {panelOpen && (
          <aside
            className={`${mobilePane === 'chrome' ? 'hidden lg:flex' : 'flex'} w-full lg:flex-1 lg:min-w-[260px] bg-white flex-col overflow-hidden min-h-0`}
          >
            {/* Side Panel Header */}
            <div className="shrink-0 px-3.5 py-2.5 border-b border-slate-200 flex items-center justify-between gap-2 bg-[#F8FAFC]">
              <div className="flex items-center gap-2 min-w-0">
                <span className="text-xs font-semibold text-[#0F172A] truncate">QuillMark App</span>
                <span className="text-[10px] font-mono text-[#64748B] tabular-nums shrink-0">
                  {Math.round(companionPct)}%
                </span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {onOpenCommandPalette && (
                  <button
                    type="button"
                    onClick={onOpenCommandPalette}
                    className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-mono text-[#64748B] hover:text-[#0F172A] bg-white border border-slate-300 rounded cursor-pointer"
                    title="Open command palette (Ctrl/⌘ + K)"
                  >
                    <Search className="w-2.5 h-2.5" />
                    ⌘K
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setPanelOpen(false)}
                  aria-label="Collapse QuillMark to expand Chrome full screen"
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-[#64748B] hover:text-[#0F172A] cursor-pointer"
                >
                  <PanelRightClose className="w-3.5 h-3.5" />
                  Hide
                </button>
              </div>
            </div>

            {/* Quick App Switcher inside the 25% Rail */}
            {onNavigate && (
              <div className="shrink-0 px-2.5 py-1.5 border-b border-slate-200 bg-white flex items-center gap-1 overflow-x-auto text-[11px]">
                <LayoutGrid className="w-3 h-3 text-[#64748B] shrink-0 mr-0.5" />
                {([
                  ['automate', 'Automate'],
                  ['studio', 'Studio'],
                  ['library', 'Library'],
                  ['quiz', 'Quiz'],
                  ['pricing', 'Pricing'],
                ] as const).map(([tab, label]) => (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => onNavigate(tab)}
                    className="px-2 py-1 rounded text-[#475569] hover:text-[#1D4ED8] hover:bg-[#EFF6FF] font-medium whitespace-nowrap cursor-pointer"
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}

            {/* Side Panel Tabs */}
            <div className="grid grid-cols-5 border-b border-slate-200 bg-white text-[10px] font-medium shrink-0">
              {([
                ['chat', 'Chat', MessageSquare],
                ['settings', 'Speed', Settings2],
                ['topics', 'Topics', ListOrdered],
                ['history', 'History', History],
                ['extension', 'Chrome', Globe],
              ] as const).map(([key, label, Icon]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setSideTab(key)}
                  className={`flex flex-col items-center justify-center gap-1 py-2 border-b-2 transition-colors cursor-pointer ${
                    sideTab === key
                      ? 'border-[#1D4ED8] text-[#1D4ED8]'
                      : 'border-transparent text-[#64748B] hover:text-[#0F172A]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{label}</span>
                </button>
              ))}
            </div>

            {/* Side Panel Body */}
            <div className="flex-1 overflow-y-auto flex flex-col">
              {sideTab === 'chat' && (
                <div className="flex-1 flex flex-col min-h-0">
                  {customChatContext && pilotMode === 'web' && (
                    <div className="shrink-0 px-3 py-1.5 bg-[#EFF6FF] border-b border-slate-200 flex items-center justify-between gap-2 text-[11px] text-[#1E40AF]">
                      <span className="truncate">Context: {customChatContext.label}</span>
                      <button
                        type="button"
                        onClick={() => setCustomChatContext(null)}
                        className="underline cursor-pointer shrink-0"
                      >
                        Clear
                      </button>
                    </div>
                  )}
                  <div className="flex-1 p-3.5 space-y-3 overflow-y-auto">
                    {chatMessages.map((m) => (
                      <div
                        key={m.id}
                        className={`text-xs sm:text-[13px] leading-relaxed p-3 rounded-lg space-y-2 ${
                          m.role === 'user'
                            ? 'bg-[#1D4ED8] text-white ml-6'
                            : 'bg-[#F8FAFC] border border-slate-200 text-[#1E293B] mr-2'
                        }`}
                      >
                        {m.role === 'assistant' ? (
                          <MarkdownMessage text={m.text} />
                        ) : (
                          <div className="whitespace-pre-wrap">{m.text}</div>
                        )}
                        {m.sources && m.sources.length > 0 && (
                          <div className="pt-1.5 border-t border-slate-200 flex flex-wrap gap-1.5">
                            {m.sources.map((s, si) => (
                              <a
                                key={`${s.url}-${si}`}
                                href={s.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-[10px] text-[#1D4ED8] hover:underline max-w-[200px]"
                              >
                                <ExternalLink className="w-2.5 h-2.5 shrink-0" />
                                <span className="truncate">{s.title || s.url}</span>
                              </a>
                            ))}
                          </div>
                        )}
                      </div>
                    ))}
                    {chatLoading && (
                      <div className="flex items-center gap-2 text-xs text-[#64748B] px-1">
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-[#1D4ED8]" />
                        Thinking...
                      </div>
                    )}
                    <div ref={chatEndRef} />
                  </div>

                  {/* Quick Model + Search Toggle */}
                  <div className="px-3 pb-2 flex items-center justify-between gap-2 text-[11px]">
                    <select
                      aria-label="Side panel chat model"
                      value={chatModelId}
                      onChange={(e) => setChatModelId(e.target.value as StudioModelId)}
                      className="min-w-0 flex-1 px-2 py-1 bg-[#F8FAFC] border border-slate-300 rounded-md text-[#0F172A]"
                    >
                      {STUDIO_MODELS.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.shortLabel}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => setChatUseSearch((v) => !v)}
                      className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border font-medium whitespace-nowrap cursor-pointer ${
                        chatUseSearch
                          ? 'bg-[#EFF6FF] border-[#1D4ED8] text-[#1D4ED8]'
                          : 'bg-white border-slate-300 text-[#475569]'
                      }`}
                    >
                      <Globe className="w-3 h-3" />
                      Search
                    </button>
                  </div>

                  {/* Quick Prompts */}
                  <div className="px-3 pb-2 flex flex-wrap gap-1.5">
                    {[
                      'Summarize topic',
                      'Explain Q1',
                      'Check my answers',
                      'Make flashcards',
                      'Quiz me harder',
                    ].map((prompt) => (
                      <button
                        key={prompt}
                        type="button"
                        onClick={() => void sendChatMessage(prompt)}
                        className="px-2.5 py-1 text-[11px] font-medium text-[#334155] bg-slate-100 hover:bg-slate-200 rounded-md transition-colors cursor-pointer"
                      >
                        {prompt}
                      </button>
                    ))}
                  </div>

                  {/* Chat Input */}
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void sendChatMessage();
                    }}
                    className="p-3 border-t border-slate-200 flex items-center gap-2 bg-white"
                  >
                    <input
                      type="text"
                      value={chatInput}
                      onChange={(e) => setChatInput(e.target.value)}
                      placeholder="Ask about this topic..."
                      className="flex-1 min-h-[38px] px-3 py-1.5 text-xs bg-[#F8FAFC] border border-slate-300 rounded-lg focus:outline-none focus:bg-white focus:border-[#1D4ED8]"
                    />
                    <button
                      type="submit"
                      disabled={chatLoading || !chatInput.trim()}
                      aria-label="Send message"
                      className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-lg bg-[#1D4ED8] text-white hover:bg-[#1E40AF] disabled:opacity-50 cursor-pointer"
                    >
                      <Send className="w-4 h-4" />
                    </button>
                  </form>
                </div>
              )}

              {sideTab === 'settings' && (
                <div className="p-4 space-y-5 text-xs">
                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <span className="font-semibold text-[#0F172A]">Cursor Speed</span>
                      <span className="font-mono text-[#1D4ED8]">
                        {speed === 8 ? 'Turbo' : `${speed}x`}
                      </span>
                    </div>
                    <div className="grid grid-cols-4 gap-1 p-1 bg-slate-100 rounded-lg">
                      {([
                        [1, '1x'],
                        [2, '2x'],
                        [4, '4x'],
                        [8, 'Turbo'],
                      ] as const).map(([val, lbl]) => (
                        <button
                          key={val}
                          type="button"
                          onClick={() => setSpeed(val)}
                          className={`py-1.5 font-mono text-[11px] font-medium rounded-md cursor-pointer ${
                            speed === val
                              ? 'bg-white text-[#0F172A] shadow-xs'
                              : 'text-[#475569]'
                          }`}
                        >
                          {lbl}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-3 pt-2 border-t border-slate-200">
                    <label className="flex items-center justify-between gap-3 cursor-pointer">
                      <span className="text-[#334155] font-medium">Auto-submit each topic</span>
                      <input
                        type="checkbox"
                        checked={autoSubmit}
                        onChange={(e) => setAutoSubmit(e.target.checked)}
                        className="accent-[#1D4ED8] w-4 h-4"
                      />
                    </label>
                    <label className="flex items-center justify-between gap-3 cursor-pointer">
                      <span className="text-[#334155]">Auto-advance to next topic</span>
                      <input
                        type="checkbox"
                        checked={autoAdvance}
                        onChange={(e) => setAutoAdvance(e.target.checked)}
                        className="accent-[#1D4ED8] w-4 h-4"
                      />
                    </label>
                    <label className="flex items-center justify-between gap-3 cursor-pointer">
                      <span className="text-[#334155] flex items-center gap-1">
                        <Zap className="w-3.5 h-3.5 text-[#1D4ED8]" />
                        Fast AI reading (lowest latency)
                      </span>
                      <input
                        type="checkbox"
                        checked={fastMode}
                        onChange={(e) => setFastMode(e.target.checked)}
                        className="accent-[#1D4ED8] w-4 h-4"
                      />
                    </label>
                    <label className="flex items-center justify-between gap-3 cursor-pointer">
                      <span className="text-[#334155]">Navigate choices before clicking</span>
                      <input
                        type="checkbox"
                        checked={scanChoices}
                        onChange={(e) => setScanChoices(e.target.checked)}
                        className="accent-[#1D4ED8] w-4 h-4"
                      />
                    </label>
                    <label className="flex items-center justify-between gap-3 cursor-pointer">
                      <span className="text-[#334155]">Auto-type short answers</span>
                      <input
                        type="checkbox"
                        checked={autoTypeShort}
                        onChange={(e) => setAutoTypeShort(e.target.checked)}
                        className="accent-[#1D4ED8] w-4 h-4"
                      />
                    </label>
                  </div>

                  <div className="pt-2 border-t border-slate-200">
                    <p className="font-semibold text-[#0F172A] mb-2">Model Reasoning</p>
                    <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-lg">
                      <button
                        type="button"
                        onClick={() => setModelTier('economy')}
                        className={`py-1.5 text-[11px] font-medium rounded-md cursor-pointer ${
                          modelTier === 'economy'
                            ? 'bg-white text-[#0F172A] shadow-xs'
                            : 'text-[#475569]'
                        }`}
                      >
                        Economy Fast
                      </button>
                      <button
                        type="button"
                        onClick={() => setModelTier('deep')}
                        className={`py-1.5 text-[11px] font-medium rounded-md cursor-pointer ${
                          modelTier === 'deep'
                            ? 'bg-white text-[#0F172A] shadow-xs'
                            : 'text-[#475569]'
                        }`}
                      >
                        Deep Reasoning
                      </button>
                    </div>
                  </div>

                  <div className="pt-3 border-t border-slate-200">
                    <button
                      type="button"
                      onClick={() => setSideTab('extension')}
                      className="w-full inline-flex items-center justify-center gap-2 min-h-[40px] px-4 py-2 text-xs font-medium text-[#1D4ED8] bg-[#EFF6FF] border border-[#1D4ED8]/30 rounded-lg hover:bg-[#DBEAFE] cursor-pointer"
                    >
                      <Download className="w-4 h-4" />
                      Get Chrome Extension
                    </button>
                  </div>
                </div>
              )}

              {sideTab === 'topics' && (
                <div className="p-4 space-y-5 text-xs">
                  {/* AI URL or Notes -> Quiz Queue Builder */}
                  <form
                    onSubmit={(e) => void handleGenerateTopicsFromInput(e)}
                    className="p-3 bg-[#EFF6FF] border border-[#1D4ED8]/25 rounded-lg space-y-2"
                  >
                    <p className="font-semibold text-[#0F172A] flex items-center gap-1.5">
                      <Wand2 className="w-3.5 h-3.5 text-[#1D4ED8]" />
                      URL or Notes → Quiz Queue
                    </p>
                    <textarea
                      rows={2}
                      value={genSourceInput}
                      onChange={(e) => setGenSourceInput(e.target.value)}
                      placeholder="Paste any webpage URL or study notes..."
                      className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-md focus:outline-none focus:border-[#1D4ED8]"
                    />
                    <div className="flex items-center gap-2">
                      <select
                        aria-label="Number of topics to extract"
                        value={genCount}
                        onChange={(e) => setGenCount(Number(e.target.value))}
                        className="px-2 py-1.5 bg-white border border-slate-300 rounded-md text-[#0F172A]"
                      >
                        <option value={2}>2 topics</option>
                        <option value={3}>3 topics</option>
                        <option value={4}>4 topics</option>
                        <option value={5}>5 topics</option>
                      </select>
                      <button
                        type="submit"
                        disabled={isGeneratingTopics || !genSourceInput.trim()}
                        className="flex-1 inline-flex items-center justify-center gap-1.5 py-1.5 font-medium text-white bg-[#1D4ED8] rounded-md hover:bg-[#1E40AF] disabled:opacity-50 cursor-pointer"
                      >
                        {isGeneratingTopics ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Wand2 className="w-3.5 h-3.5" />}
                        Build Queue
                      </button>
                    </div>
                  </form>

                  <div>
                    <p className="font-semibold text-[#0F172A] mb-2">Load Assignment Set</p>
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleLoadSource('pack')}
                        className="px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 rounded-md font-medium text-[#0F172A] cursor-pointer"
                      >
                        3-Topic Pack
                      </button>
                      {currentDraft && (
                        <button
                          type="button"
                          onClick={() => handleLoadSource('draft')}
                          className="px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 rounded-md font-medium text-[#0F172A] cursor-pointer"
                        >
                          Active Draft
                        </button>
                      )}
                      {myAssignments.length > 0 && (
                        <button
                          type="button"
                          onClick={() => handleLoadSource('library-all')}
                          className="px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 rounded-md font-medium text-[#0F172A] cursor-pointer"
                        >
                          Saved Library
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="divide-y divide-slate-200 border border-slate-200 rounded-lg">
                    {topics.map((t, i) => {
                      const st = topicStatuses[t.id] || 'pending';
                      return (
                        <div
                          key={t.id}
                          className="p-3 flex items-center justify-between gap-2 hover:bg-[#F8FAFC]"
                        >
                          <button
                            type="button"
                            disabled={isRunning}
                            onClick={() => setActiveTopicIdx(i)}
                            className="text-left min-w-0 flex-1 cursor-pointer"
                          >
                            <p className="font-medium text-[#0F172A] truncate">{t.title}</p>
                            <p className="text-[11px] text-[#64748B] mt-0.5">
                              {t.mcqs.length} MCQ · {t.shortAnswers.length} short ·{' '}
                              <span
                                className={
                                  st === 'done'
                                    ? 'text-[#059669] font-medium'
                                    : st === 'reading' || st === 'answering'
                                      ? 'text-[#1D4ED8] font-medium'
                                      : ''
                                }
                              >
                                {st === 'done'
                                  ? 'Completed'
                                  : st === 'reading'
                                    ? 'Reading'
                                    : st === 'answering'
                                      ? 'Answering'
                                      : 'Pending'}
                              </span>
                            </p>
                          </button>
                          {topics.length > 1 && !isRunning && (
                            <button
                              type="button"
                              aria-label={`Remove ${t.title}`}
                              onClick={() => {
                                setTopics((prev) => prev.filter((item) => item.id !== t.id));
                                setActiveTopicIdx(0);
                              }}
                              className="p-1 text-slate-400 hover:text-[#DC2626] cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  <form onSubmit={handleAddCustomTopic} className="space-y-2.5 pt-2 border-t border-slate-200">
                    <p className="font-semibold text-[#0F172A]">Add Topic to Queue</p>
                    <input
                      type="text"
                      value={newTopicTitle}
                      onChange={(e) => setNewTopicTitle(e.target.value)}
                      placeholder="Topic title"
                      className="w-full px-3 py-2 bg-[#F8FAFC] border border-slate-300 rounded-lg focus:outline-none focus:border-[#1D4ED8]"
                    />
                    <textarea
                      rows={2}
                      value={newTopicPassage}
                      onChange={(e) => setNewTopicPassage(e.target.value)}
                      placeholder="Topic reading passage..."
                      className="w-full px-3 py-2 bg-[#F8FAFC] border border-slate-300 rounded-lg focus:outline-none focus:border-[#1D4ED8]"
                    />
                    <input
                      type="text"
                      value={newTopicMcq}
                      onChange={(e) => setNewTopicMcq(e.target.value)}
                      placeholder="MCQ question (optional)"
                      className="w-full px-3 py-2 bg-[#F8FAFC] border border-slate-300 rounded-lg focus:outline-none focus:border-[#1D4ED8]"
                    />
                    <input
                      type="text"
                      value={newTopicOptions}
                      onChange={(e) => setNewTopicOptions(e.target.value)}
                      placeholder="4 options separated by commas"
                      className="w-full px-3 py-2 bg-[#F8FAFC] border border-slate-300 rounded-lg focus:outline-none focus:border-[#1D4ED8]"
                    />
                    <input
                      type="text"
                      value={newTopicShort}
                      onChange={(e) => setNewTopicShort(e.target.value)}
                      placeholder="Short-answer question (optional)"
                      className="w-full px-3 py-2 bg-[#F8FAFC] border border-slate-300 rounded-lg focus:outline-none focus:border-[#1D4ED8]"
                    />
                    <button
                      type="submit"
                      className="w-full inline-flex items-center justify-center gap-1.5 min-h-[38px] px-3 py-1.5 font-medium text-white bg-[#1D4ED8] rounded-lg hover:bg-[#1E40AF] cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Append Topic
                    </button>
                  </form>
                </div>
              )}

              {sideTab === 'history' && (
                <div className="p-4 space-y-4 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <p className="font-semibold text-[#0F172A]">Run History</p>
                    <div className="flex items-center gap-2">
                      {runHistory.length > 0 && (
                        <>
                          <button
                            type="button"
                            onClick={exportHistoryCsv}
                            className="text-[#1D4ED8] font-medium hover:underline cursor-pointer"
                          >
                            CSV
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setRunHistory([]);
                              try {
                                localStorage.removeItem(RUN_HISTORY_KEY);
                              } catch {
                                // ignore
                              }
                            }}
                            className="text-[#DC2626] font-medium hover:underline cursor-pointer"
                          >
                            Clear
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  {runHistory.length === 0 ? (
                    <div className="p-6 text-center bg-[#F8FAFC] border border-slate-200 rounded-lg space-y-2">
                      <History className="w-6 h-6 text-slate-300 mx-auto" />
                      <p className="text-[#475569]">No completed Auto-Pilot runs yet.</p>
                      <button
                        type="button"
                        onClick={() => {
                          setPilotMode('lms');
                          void runFromTopic(0);
                        }}
                        className="px-3 py-1.5 text-[11px] font-medium text-white bg-[#1D4ED8] rounded-md cursor-pointer"
                      >
                        Run First Session
                      </button>
                    </div>
                  ) : (
                    <>
                      <div className="grid grid-cols-2 gap-2">
                        <div className="p-2.5 bg-[#F8FAFC] border border-slate-200 rounded-lg">
                          <p className="text-[10px] text-[#64748B]">Total Runs</p>
                          <p className="text-lg font-semibold text-[#0F172A] tabular-nums">{runHistory.length}</p>
                        </div>
                        <div className="p-2.5 bg-[#F8FAFC] border border-slate-200 rounded-lg">
                          <p className="text-[10px] text-[#64748B]">Questions Solved</p>
                          <p className="text-lg font-semibold text-[#0F172A] tabular-nums">
                            {runHistory.reduce((sum, r) => sum + r.questionsAnswered, 0)}
                          </p>
                        </div>
                      </div>

                      <div className="divide-y divide-slate-200 border border-slate-200 rounded-lg">
                        {runHistory.map((r) => (
                          <div key={r.id} className="p-3 space-y-1">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-medium text-[#0F172A] truncate">{r.sourceLabel}</span>
                              <span className="font-mono text-[10px] text-[#059669] tabular-nums shrink-0">
                                {r.topicsCompleted}/{r.totalTopics} topics
                              </span>
                            </div>
                            <p className="text-[11px] text-[#64748B] tabular-nums">
                              {r.questionsAnswered} answered · {r.durationSec}s · {r.modelLabel}
                            </p>
                            <p className="text-[10px] text-[#94A3B8]">
                              {new Date(r.timestamp).toLocaleString()}
                            </p>
                          </div>
                        ))}
                      </div>
                    </>
                  )}
                </div>
              )}

              {sideTab === 'extension' && (
                <div className="p-4 space-y-4 text-xs">
                  <div className="space-y-2">
                    <p className="font-semibold text-[#0F172A]">Chrome Side Panel (v1.4)</p>
                    <p className="text-[#475569] leading-relaxed">
                      Docks QuillMark natively as a <strong>25% right side panel</strong> beside your{' '}
                      <strong>75% Chrome tab</strong>. Includes <strong>Alt+Shift+Q</strong> shortcut and
                      right-click <strong>Send selection to QuillMark</strong>.
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        downloadExtensionZip(apiOrigin);
                        setZipDownloaded(true);
                        setTimeout(() => setZipDownloaded(false), 2000);
                      }}
                      className="w-full inline-flex items-center justify-center gap-2 min-h-[40px] px-4 py-2 font-medium text-white bg-[#1D4ED8] rounded-lg hover:bg-[#1E40AF] cursor-pointer"
                    >
                      {zipDownloaded ? <Check className="w-4 h-4" /> : <Download className="w-4 h-4" />}
                      {zipDownloaded ? 'Downloaded .zip' : 'Download Extension (.zip)'}
                    </button>
                    <p className="text-[11px] text-[#64748B]">
                      Unzip → open <span className="font-mono text-[#0F172A]">chrome://extensions</span> → Developer mode → Load unpacked.
                    </p>
                  </div>

                  <div className="divide-y divide-slate-200 border border-slate-200 rounded-lg">
                    {extFiles.map((f) => (
                      <div key={f.name} className="px-3 py-2 flex items-center justify-between gap-2 bg-[#F8FAFC]">
                        <span className="font-mono text-[11px] text-[#0F172A]">{f.name}</span>
                        <button
                          type="button"
                          onClick={() => void handleCopyFile(f.name, f.content)}
                          className="inline-flex items-center gap-1 text-[#1D4ED8] font-medium cursor-pointer"
                        >
                          {copiedFile === f.name ? <Check className="w-3 h-3 text-[#059669]" /> : <Copy className="w-3 h-3" />}
                          {copiedFile === f.name ? 'Copied' : 'Copy'}
                        </button>
                      </div>
                    ))}
                  </div>

                  <div className="space-y-2 pt-2 border-t border-slate-200">
                    <p className="font-semibold text-[#0F172A]">Open Platforms in Chrome</p>
                    <div className="divide-y divide-slate-200">
                      {platforms.map((p) => (
                        <div key={p.id} className="py-2 flex items-center justify-between gap-2">
                          <span className="text-[#334155] truncate">{p.name}</span>
                          <div className="flex items-center gap-2 shrink-0">
                            {p.id.startsWith('custom-') && (
                              <button
                                type="button"
                                onClick={() => removePlatform(p.id)}
                                aria-label={`Remove ${p.name}`}
                                className="text-slate-400 hover:text-[#DC2626] cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                            <a
                              href={p.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-[#1D4ED8] font-medium hover:underline"
                            >
                              Open
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          </div>
                        </div>
                      ))}
                    </div>
                    <form onSubmit={addPlatform} className="flex flex-col gap-2 pt-2">
                      <input
                        type="text"
                        value={newPlatName}
                        onChange={(e) => setNewPlatName(e.target.value)}
                        placeholder="Custom platform name"
                        className="px-2.5 py-1.5 bg-[#F8FAFC] border border-slate-300 rounded-md focus:outline-none focus:border-[#1D4ED8]"
                      />
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={newPlatUrl}
                          onChange={(e) => setNewPlatUrl(e.target.value)}
                          placeholder="https://..."
                          className="flex-1 px-2.5 py-1.5 bg-[#F8FAFC] border border-slate-300 rounded-md focus:outline-none focus:border-[#1D4ED8]"
                        />
                        <button
                          type="submit"
                          className="px-3 py-1.5 font-medium text-white bg-[#0F172A] rounded-md cursor-pointer"
                        >
                          Add
                        </button>
                      </div>
                    </form>
                  </div>
                </div>
              )}
            </div>
          </aside>
        )}
      </div>
    </div>
  );
}
