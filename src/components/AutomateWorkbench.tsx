import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  Camera,
  FileUp,
  Loader2,
  X,
} from 'lucide-react';
import {
  STUDIO_MODELS,
  type AssignmentDraft,
  type AttachmentFile,
  type ModelTier,
  type StudioModelId,
  type ThinkingLevel,
} from '../types';
import { AssignmentSheet } from './AssignmentSheet';
import { PWAInstallButton } from './PWAControls';

const HERO_IMG = '/src/assets/images/hero_study_desk_1798425572496.jpg';
const TEACHER_IMG = '/src/assets/images/teacher_review_desk_1798425573343.jpg';
const STUDENT_IMG = '/src/assets/images/student_notes_study_1798425574749.jpg';

const SAMPLE_TOPICS = [
  {
    label: 'Cellular Respiration',
    text: 'Cellular respiration is the metabolic process cells use to convert glucose into usable ATP energy. It proceeds in three main stages: glycolysis in the cytoplasm (yielding 2 ATP and pyruvate), the citric acid cycle (Krebs cycle) inside the mitochondrial matrix, and oxidative phosphorylation along the inner mitochondrial membrane where oxygen acts as the final electron acceptor to generate roughly 32 to 34 ATP.',
    grade: 'High School',
  },
  {
    label: 'Industrial Revolution',
    text: 'The First Industrial Revolution began in Britain in the late 18th century driven by coal, iron, steam power, mechanized textiles, and expanding railway networks. It shifted populations rapidly from agrarian villages to dense factory cities, increasing productivity and trade while also introducing harsh factory working conditions, child labor, and urban sanitation challenges that eventually prompted labor reform laws.',
    grade: 'Middle School',
  },
];

const SAMPLE_WORKSHEET = `Biology Quick Check — Photosynthesis

1. Which organelle is primarily responsible for photosynthesis in plant cells?
A) Mitochondria
B) Chloroplast
C) Ribosome
D) Golgi apparatus

2. Which gas do plants absorb during the light-independent (Calvin) cycle?
A) Oxygen
B) Nitrogen
C) Carbon dioxide
D) Methane

3. Short Answer: Explain why plants appear green to the human eye in terms of light absorption and reflection.

4. Short Answer: Describe one way the light-dependent reactions depend on water molecules.`;

interface AutomateWorkbenchProps {
  currentDraft: AssignmentDraft | null;
  savedDraftId: string | null;
  isSaving: boolean;
  isSignedIn: boolean;
  initialTopicText?: string;
  onClearInitialTopic?: () => void;
  onRequireSignIn: () => void;
  onDraftChange: (draft: AssignmentDraft | null) => void;
  onSaveDraft: (shareImmediately?: boolean) => Promise<void>;
  onToggleShare?: (enable: boolean) => Promise<void>;
  onStartPractice: () => void;
  onNavigatePricing: () => void;
  onOpenStudio?: () => void;
}

function ImageFrame({
  src,
  alt,
  className,
}: {
  src: string;
  alt: string;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);
  if (failed) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-slate-100 border border-slate-200 text-slate-500 p-6 ${className || ''}`}
      >
        <BookOpen className="w-8 h-8 mb-2 text-[#1D4ED8]" />
        <span className="text-xs font-medium text-center">{alt}</span>
      </div>
    );
  }
  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
}

export function AutomateWorkbench({
  currentDraft,
  savedDraftId,
  isSaving,
  isSignedIn,
  initialTopicText,
  onClearInitialTopic,
  onRequireSignIn,
  onDraftChange,
  onSaveDraft,
  onToggleShare,
  onStartPractice,
  onNavigatePricing,
  onOpenStudio,
}: AutomateWorkbenchProps) {
  const [studioMode, setStudioMode] = useState<'solve' | 'generate'>('generate');
  const [topicText, setTopicText] = useState('');
  const [solveText, setSolveText] = useState('');
  const [gradeLevel, setGradeLevel] = useState('High School');
  const [difficulty, setDifficulty] = useState('Intermediate');
  const [questionStyle, setQuestionStyle] = useState('Balanced');
  const [outputLanguage, setOutputLanguage] = useState('English');
  const [mcqCount, setMcqCount] = useState(5);
  const [shortCount, setShortCount] = useState(2);
  const [modelTier, setModelTier] = useState<ModelTier>('economy');
  const [modelId, setModelId] = useState<StudioModelId>('gemini-helium');
  const [thinkingLevel, setThinkingLevel] = useState<ThinkingLevel>('low');
  const [attachment, setAttachment] = useState<AttachmentFile | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const workbenchRef = useRef<HTMLElement>(null);
  const resultRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (initialTopicText) {
      setStudioMode('generate');
      setTopicText(initialTopicText.slice(0, 16000));
      setErrorMsg(null);
      onClearInitialTopic?.();
      setTimeout(() => {
        workbenchRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 80);
    }
  }, [initialTopicText, onClearInitialTopic]);

  const handleFileSelected = (file: File | undefined) => {
    if (!file) return;
    if (file.size > 7 * 1024 * 1024) {
      setErrorMsg('Please choose a file under 7 MB.');
      return;
    }
    const allowed = ['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'application/pdf'];
    if (!allowed.includes(file.type)) {
      setErrorMsg('Upload a JPG, PNG, WebP image, or PDF document.');
      return;
    }
    setErrorMsg(null);
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const base64 = result.includes(',') ? result.split(',')[1] : result;
      setAttachment({
        fileName: file.name,
        mimeType: file.type,
        base64Data: base64,
        sizeBytes: file.size,
      });
    };
    reader.readAsDataURL(file);
  };

  const handleRun = async () => {
    setErrorMsg(null);
    const payloadText = studioMode === 'generate' ? topicText.trim() : solveText.trim();
    if (!payloadText && !attachment) {
      setErrorMsg(
        studioMode === 'generate'
          ? 'Enter a topic or reading passage, or attach a study document.'
          : 'Paste assignment questions or upload a photo/PDF of the worksheet.'
      );
      return;
    }

    setIsLoading(true);
    try {
      const endpoint = studioMode === 'generate' ? '/api/generate' : '/api/solve';
      const body =
        studioMode === 'generate'
          ? {
              topic: payloadText,
              gradeLevel,
              difficulty,
              questionStyle,
              outputLanguage,
              mcqCount,
              shortAnswerCount: shortCount,
              modelTier,
              modelId,
              thinkingLevel,
              attachment,
            }
          : {
              content: payloadText,
              gradeLevel,
              outputLanguage,
              modelTier,
              modelId,
              thinkingLevel,
              attachment,
            };

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || 'Could not process the assignment.');
      }
      onDraftChange(data as AssignmentDraft);
      setTimeout(() => {
        resultRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 120);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Network error. Please retry.');
    } finally {
      setIsLoading(false);
    }
  };

  const scrollToWorkbench = (targetMode?: 'solve' | 'generate') => {
    if (targetMode) setStudioMode(targetMode);
    workbenchRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <div className="space-y-14 sm:space-y-20">
      {/* Hero Split */}
      <section className="no-print grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-stretch pt-2 sm:pt-4">
        <div className="lg:col-span-6 flex flex-col justify-center">
          <p className="text-xs font-medium text-[#1D4ED8] mb-3">
            Built for students and classrooms · PC and mobile app
          </p>
          <h1 className="font-display text-[clamp(2.25rem,4vw,3.4rem)] font-semibold text-[#0F172A] leading-[1.08] tracking-[-0.02em] [text-wrap:balance]">
            Read any topic. Automate every question and answer.
          </h1>
          <p className="mt-5 text-[15px] sm:text-base text-[#475569] leading-relaxed max-w-xl">
            Paste notes, upload a PDF handout, or snap a worksheet photo from your phone.
            QuillMark generates or solves multiple-choice and short-answer assignments with clear
            explanations and grading rubrics at a fraction of a cent per page.
          </p>

          <div className="mt-7 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => scrollToWorkbench('generate')}
              className="min-h-[44px] px-6 py-2.5 text-sm font-medium text-white bg-[#1D4ED8] rounded-lg hover:bg-[#1E40AF] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Start Automating
            </button>
            <button
              type="button"
              onClick={() => scrollToWorkbench('solve')}
              className="min-h-[44px] px-5 py-2.5 text-sm font-medium text-[#0F172A] bg-white border border-slate-300 rounded-lg hover:border-slate-400 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Auto-Solve Worksheet
            </button>
            {onOpenStudio && (
              <button
                type="button"
                onClick={onOpenStudio}
                className="min-h-[44px] px-5 py-2.5 text-sm font-medium text-[#1D4ED8] bg-[#EFF6FF] border border-[#1D4ED8]/25 rounded-lg hover:bg-[#DBEAFE] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Open AI Studio
              </button>
            )}
            <PWAInstallButton />
          </div>

          <dl className="mt-8 pt-6 border-t border-slate-200 grid grid-cols-3 gap-4 max-w-lg">
            <div>
              <dt className="text-xs text-[#64748B]">Typical cost</dt>
              <dd className="mt-1 font-mono text-base font-medium text-[#0F172A] tabular-nums">
                &lt;$0.001
              </dd>
            </div>
            <div>
              <dt className="text-xs text-[#64748B]">Formats</dt>
              <dd className="mt-1 text-sm font-semibold text-[#0F172A]">MCQ + Short</dd>
            </div>
            <div>
              <dt className="text-xs text-[#64748B]">Inputs</dt>
              <dd className="mt-1 text-sm font-semibold text-[#0F172A]">Text, PDF, Photo</dd>
            </div>
          </dl>
        </div>

        <div className="lg:col-span-6">
          <div className="h-64 sm:h-80 lg:h-full lg:min-h-[380px] rounded-xl overflow-hidden border border-slate-200 bg-slate-100">
            <ImageFrame
              src={HERO_IMG}
              alt="Clean university study desk with printed multiple-choice worksheet and fountain pen"
              className="w-full h-full object-cover"
            />
          </div>
        </div>
      </section>

      {/* Interactive Assignment Automation Studio */}
      <section ref={workbenchRef} id="workbench" className="no-print scroll-mt-24">
        <div className="bg-white border border-slate-200 rounded-xl p-5 sm:p-8">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-slate-200">
            <div>
              <h2 className="font-display text-2xl font-semibold text-[#0F172A]">
                Assignment Workbench
              </h2>
              <p className="mt-1 text-sm text-[#64748B]">
                Choose whether to create a fresh assignment from a topic or automatically answer an existing worksheet.
              </p>
            </div>

            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg self-start sm:self-auto">
              <button
                type="button"
                onClick={() => {
                  setStudioMode('generate');
                  setErrorMsg(null);
                }}
                className={`min-h-[38px] px-4 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  studioMode === 'generate'
                    ? 'bg-white text-[#0F172A] shadow-xs'
                    : 'text-[#475569] hover:text-[#0F172A]'
                }`}
              >
                Generate from Topic
              </button>
              <button
                type="button"
                onClick={() => {
                  setStudioMode('solve');
                  setErrorMsg(null);
                }}
                className={`min-h-[38px] px-4 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  studioMode === 'solve'
                    ? 'bg-white text-[#0F172A] shadow-xs'
                    : 'text-[#475569] hover:text-[#0F172A]'
                }`}
              >
                Auto-Solve Worksheet
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 pt-6">
            {/* Left Input Pane */}
            <div className="lg:col-span-8 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label
                  htmlFor="assignment-input"
                  className="text-sm font-medium text-[#0F172A]"
                >
                  {studioMode === 'generate'
                    ? 'Topic, lecture notes, or reading passage'
                    : 'Paste assignment questions (MCQs and short answers)'}
                </label>

                <div className="flex flex-wrap items-center gap-3 text-xs">
                  {studioMode === 'generate' ? (
                    SAMPLE_TOPICS.map((sample) => (
                      <button
                        key={sample.label}
                        type="button"
                        onClick={() => {
                          setTopicText(sample.text);
                          setGradeLevel(sample.grade);
                          setErrorMsg(null);
                        }}
                        className="text-[#1D4ED8] hover:underline font-medium cursor-pointer"
                      >
                        Try: {sample.label}
                      </button>
                    ))
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setSolveText(SAMPLE_WORKSHEET);
                        setErrorMsg(null);
                      }}
                      className="text-[#1D4ED8] hover:underline font-medium cursor-pointer"
                    >
                      Load sample worksheet
                    </button>
                  )}
                </div>
              </div>

              <textarea
                id="assignment-input"
                rows={7}
                value={studioMode === 'generate' ? topicText : solveText}
                onChange={(e) =>
                  studioMode === 'generate'
                    ? setTopicText(e.target.value)
                    : setSolveText(e.target.value)
                }
                placeholder={
                  studioMode === 'generate'
                    ? 'Paste a chapter summary, topic outline, or reading passage here. Leave blank if uploading a PDF or image below.'
                    : 'Paste numbered MCQs (with A/B/C/D options) and short-answer prompts. Leave blank if snapping a worksheet photo or uploading a PDF below.'
                }
                className="w-full px-4 py-3.5 text-sm sm:text-[15px] text-[#0F172A] placeholder:text-slate-400 bg-[#F8FAFC] border border-slate-300 rounded-lg focus:outline-none focus:bg-white focus:border-[#1D4ED8] leading-relaxed resize-y"
              />

              {/* File & Camera Upload Controls */}
              <div className="flex flex-wrap items-center gap-3">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif,application/pdf"
                  className="hidden"
                  onChange={(e) => handleFileSelected(e.target.files?.[0])}
                />
                <input
                  ref={cameraInputRef}
                  type="file"
                  accept="image/*"
                  capture="environment"
                  className="hidden"
                  onChange={(e) => handleFileSelected(e.target.files?.[0])}
                />

                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-2 min-h-[42px] px-4 py-2 text-xs font-medium text-[#0F172A] bg-white border border-slate-300 rounded-lg hover:border-[#1D4ED8] hover:text-[#1D4ED8] transition-colors cursor-pointer"
                >
                  <FileUp className="w-4 h-4" />
                  Upload PDF or Image
                </button>

                <button
                  type="button"
                  onClick={() => cameraInputRef.current?.click()}
                  className="inline-flex items-center gap-2 min-h-[42px] px-4 py-2 text-xs font-medium text-[#0F172A] bg-white border border-slate-300 rounded-lg hover:border-[#1D4ED8] hover:text-[#1D4ED8] transition-colors cursor-pointer md:hidden"
                >
                  <Camera className="w-4 h-4" />
                  Scan with Camera
                </button>

                {attachment && (
                  <div className="inline-flex items-center gap-2 px-3 py-2 text-xs text-[#0F172A] bg-slate-100 rounded-lg">
                    <span className="truncate max-w-[180px] font-medium">
                      {attachment.fileName}
                    </span>
                    <span className="font-mono text-[#64748B] tabular-nums">
                      {Math.max(1, Math.round(attachment.sizeBytes / 1024))} KB
                    </span>
                    <button
                      type="button"
                      onClick={() => setAttachment(null)}
                      aria-label="Remove attached file"
                      className="text-slate-500 hover:text-[#DC2626] cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>

              {errorMsg && (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 p-3.5 rounded-lg bg-[#FEF2F2] border border-[#DC2626]/30 text-sm text-[#991B1B]"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-[#DC2626]" />
                  <span>{errorMsg}</span>
                </div>
              )}
            </div>

            {/* Right Controls Pane */}
            <div className="lg:col-span-4 space-y-5 lg:pl-6 lg:border-l lg:border-slate-200">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-4">
                <div>
                  <label
                    htmlFor="grade-select"
                    className="block text-xs font-medium text-[#475569] mb-1.5"
                  >
                    Grade / Explanation Level
                  </label>
                  <select
                    id="grade-select"
                    value={gradeLevel}
                    onChange={(e) => setGradeLevel(e.target.value)}
                    className="w-full min-h-[42px] px-3 py-2 text-sm text-[#0F172A] bg-[#F8FAFC] border border-slate-300 rounded-lg focus:outline-none focus:border-[#1D4ED8]"
                  >
                    <option>Elementary School</option>
                    <option>Middle School</option>
                    <option>High School</option>
                    <option>Undergraduate</option>
                    <option>Graduate / Exam Prep</option>
                  </select>
                </div>

                {studioMode === 'generate' && (
                  <div>
                    <label
                      htmlFor="difficulty-select"
                      className="block text-xs font-medium text-[#475569] mb-1.5"
                    >
                      Difficulty
                    </label>
                    <select
                      id="difficulty-select"
                      value={difficulty}
                      onChange={(e) => setDifficulty(e.target.value)}
                      className="w-full min-h-[42px] px-3 py-2 text-sm text-[#0F172A] bg-[#F8FAFC] border border-slate-300 rounded-lg focus:outline-none focus:border-[#1D4ED8]"
                    >
                      <option>Foundational</option>
                      <option>Intermediate</option>
                      <option>Challenging</option>
                    </select>
                  </div>
                )}
              </div>

              {studioMode === 'generate' && (
                <div className="space-y-4">
                  <div>
                    <div className="flex items-center justify-between text-xs mb-1.5">
                      <label htmlFor="mcq-count" className="font-medium text-[#475569]">
                        Multiple-choice questions
                      </label>
                      <span className="font-mono font-medium text-[#0F172A] tabular-nums">
                        {mcqCount} items
                      </span>
                    </div>
                    <input
                      id="mcq-count"
                      type="range"
                      min={0}
                      max={15}
                      value={mcqCount}
                      onChange={(e) => setMcqCount(Number(e.target.value))}
                      className="w-full accent-[#1D4ED8]"
                    />
                  </div>

                  <div>
                    <div className="flex items-center justify-between text-xs mb-1.5">
                      <label htmlFor="short-count" className="font-medium text-[#475569]">
                        Short-answer questions
                      </label>
                      <span className="font-mono font-medium text-[#0F172A] tabular-nums">
                        {shortCount} items
                      </span>
                    </div>
                    <input
                      id="short-count"
                      type="range"
                      min={0}
                      max={10}
                      value={shortCount}
                      onChange={(e) => setShortCount(Number(e.target.value))}
                      className="w-full accent-[#1D4ED8]"
                    />
                  </div>
                </div>
              )}

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="style-select"
                      className="block text-xs font-medium text-[#475569] mb-1.5"
                    >
                      Question Style
                    </label>
                    <select
                      id="style-select"
                      value={questionStyle}
                      onChange={(e) => setQuestionStyle(e.target.value)}
                      className="w-full min-h-[40px] px-2.5 py-2 text-xs text-[#0F172A] bg-[#F8FAFC] border border-slate-300 rounded-lg focus:outline-none focus:border-[#1D4ED8]"
                    >
                      <option>Balanced</option>
                      <option>Recall &amp; Facts</option>
                      <option>Conceptual</option>
                      <option>Application</option>
                      <option>Exam Prep</option>
                    </select>
                  </div>
                  <div>
                    <label
                      htmlFor="lang-select"
                      className="block text-xs font-medium text-[#475569] mb-1.5"
                    >
                      Output Language
                    </label>
                    <select
                      id="lang-select"
                      value={outputLanguage}
                      onChange={(e) => setOutputLanguage(e.target.value)}
                      className="w-full min-h-[40px] px-2.5 py-2 text-xs text-[#0F172A] bg-[#F8FAFC] border border-slate-300 rounded-lg focus:outline-none focus:border-[#1D4ED8]"
                    >
                      <option>English</option>
                      <option>Spanish</option>
                      <option>French</option>
                      <option>German</option>
                      <option>Hindi</option>
                      <option>Telugu</option>
                      <option>Arabic</option>
                      <option>Chinese</option>
                      <option>Japanese</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="wb-model-select"
                    className="block text-xs font-medium text-[#475569] mb-1.5"
                  >
                    AI Model
                  </label>
                  <select
                    id="wb-model-select"
                    value={modelId}
                    onChange={(e) => {
                      const next = e.target.value as StudioModelId;
                      setModelId(next);
                      if (next === 'gemini-4-hydrogen' && thinkingLevel === 'minimal') {
                        setThinkingLevel('low');
                      }
                      setModelTier(next === 'gemini-4-hydrogen' ? 'deep' : 'economy');
                    }}
                    className="w-full min-h-[40px] px-2.5 py-2 text-xs text-[#0F172A] bg-[#F8FAFC] border border-slate-300 rounded-lg focus:outline-none focus:border-[#1D4ED8]"
                  >
                    {STUDIO_MODELS.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                </div>

              <div>
                <p className="text-xs font-medium text-[#475569] mb-2">Thinking Depth</p>
                <div className="grid grid-cols-4 gap-1 p-1 bg-slate-100 rounded-lg">
                  {(['minimal', 'low', 'medium', 'high'] as const).map((lvl) => {
                    const disabled = lvl === 'minimal' && modelId === 'gemini-4-hydrogen';
                    return (
                      <button
                        key={lvl}
                        type="button"
                        disabled={disabled}
                        onClick={() => {
                          setThinkingLevel(lvl);
                          setModelTier(lvl === 'high' ? 'deep' : 'economy');
                        }}
                        className={`min-h-[34px] px-2 py-1 text-[11px] font-medium rounded-md capitalize transition-colors cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed ${
                          thinkingLevel === lvl
                            ? 'bg-white text-[#0F172A] shadow-xs'
                            : 'text-[#475569] hover:text-[#0F172A]'
                        }`}
                      >
                        {lvl === 'minimal' ? 'Min' : lvl}
                      </button>
                    );
                  })}
                </div>
                <p className="mt-2 text-xs text-[#64748B] leading-snug">
                  {thinkingLevel === 'minimal' || thinkingLevel === 'low'
                    ? 'Fast, ultra-affordable mode ideal for daily homework, quizzes, and reading checks.'
                    : 'Extra reasoning depth for multi-step math, science derivations, and nuanced rubrics.'}
                </p>
              </div>

              <button
                type="button"
                onClick={() => void handleRun()}
                disabled={isLoading}
                className="w-full min-h-[48px] inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-medium text-white bg-[#1D4ED8] rounded-lg hover:bg-[#1E40AF] disabled:opacity-60 transition-colors cursor-pointer"
              >
                {isLoading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    {studioMode === 'generate' ? 'Reading & Generating...' : 'Reading & Solving...'}
                  </>
                ) : studioMode === 'generate' ? (
                  'Generate Assignment & Key'
                ) : (
                  'Read & Solve All Answers'
                )}
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Output Sheet */}
      {currentDraft && (
        <section ref={resultRef} className="scroll-mt-24">
          <AssignmentSheet
            draft={currentDraft}
            isSaved={Boolean(savedDraftId)}
            isSaving={isSaving}
            isSignedIn={isSignedIn}
            onRequireSignIn={onRequireSignIn}
            onChange={(updated) => onDraftChange(updated)}
            onSave={onSaveDraft}
            onToggleShare={onToggleShare}
            onStartPractice={onStartPractice}
          />
        </section>
      )}

      {/* Editorial Feature Pairing */}
      <section className="no-print grid grid-cols-1 md:grid-cols-2 gap-8 lg:gap-12 pt-4">
        <article className="flex flex-col">
          <div className="aspect-[4/3] rounded-xl overflow-hidden border border-slate-200 bg-slate-100 mb-5">
            <ImageFrame
              src={TEACHER_IMG}
              alt="Teacher desk with printed short-answer rubric sheets and cobalt blue folder"
              className="w-full h-full object-cover"
            />
          </div>
          <p className="text-xs text-[#64748B] mb-1.5">For Teachers · Automated Workflow</p>
          <h3 className="font-display text-xl sm:text-2xl font-semibold text-[#0F172A] mb-2">
            Generate sheets, share one code, grade in seconds
          </h3>
          <p className="text-sm text-[#475569] leading-relaxed">
            Turn lecture notes into balanced MCQ and short-answer assessments with explicit rubrics.
            Share a 6-character code that hides the answer key from students, then review and
            auto-grade every submitted response in your Library.
          </p>
        </article>

        <article className="flex flex-col">
          <div className="aspect-[4/3] rounded-xl overflow-hidden border border-slate-200 bg-slate-100 mb-5">
            <ImageFrame
              src={STUDENT_IMG}
              alt="Student library table with open notebook and structured diagrams"
              className="w-full h-full object-cover"
            />
          </div>
          <p className="text-xs text-[#64748B] mb-1.5">For Students · Practical Study</p>
          <h3 className="font-display text-xl sm:text-2xl font-semibold text-[#0F172A] mb-2">
            Scan a worksheet on mobile, practice with explanations
          </h3>
          <p className="text-sm text-[#475569] leading-relaxed">
            Install QuillMark directly on your phone or laptop. Photograph printed questions or paste
            prompts to receive step-by-step rationales, switch to Study Mode to test yourself, and
            keep costs low enough for any student budget.
          </p>
          <button
            type="button"
            onClick={onNavigatePricing}
            className="mt-4 self-start text-sm font-medium text-[#1D4ED8] hover:underline cursor-pointer"
          >
            Estimate your monthly cost →
          </button>
        </article>
      </section>
    </div>
  );
}
