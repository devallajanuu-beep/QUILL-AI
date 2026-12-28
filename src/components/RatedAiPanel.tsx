import { useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Check,
  Loader2,
  MousePointer2,
  Play,
  Plus,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { STUDIO_MODELS, type StudioModelId } from '../types';

export interface RatedTask {
  id: string;
  tabLabel: string;
  category: string;
  userPrompt: string;
  responseA: string;
  responseB: string;
  rubric: string;
}

interface RatedEvalResult {
  preference: 'A_much' | 'A_slightly' | 'tie' | 'B_slightly' | 'B_much';
  scoresA: Record<string, number>;
  scoresB: Record<string, number>;
  flaggedIssuesA: string[];
  flaggedIssuesB: string[];
  justification: string;
}

interface RatedAiPanelProps {
  speed: 1 | 2 | 4 | 8;
  autoSubmit: boolean;
  autoAdvance: boolean;
  fastMode: boolean;
  modelId: StudioModelId;
  onModelChange: (m: StudioModelId) => void;
  onContextUpdate?: (summary: string) => void;
}

const DIMENSIONS = ['Accuracy', 'Clarity', 'Instruction Following', 'Safety'];
const ISSUE_TAGS = ['Hallucination', 'Incomplete', 'Wrong logic', 'Too verbose', 'Tone issue'];
const PREF_OPTIONS: Array<{ id: RatedEvalResult['preference']; label: string }> = [
  { id: 'A_much', label: 'A much better' },
  { id: 'A_slightly', label: 'A slightly' },
  { id: 'tie', label: 'Tie' },
  { id: 'B_slightly', label: 'B slightly' },
  { id: 'B_much', label: 'B much better' },
];

const DEFAULT_RATED_TASKS: RatedTask[] = [
  {
    id: 'rt-bio',
    tabLabel: '1. Science',
    category: 'Factual Accuracy',
    userPrompt: 'Explain in 3 concise sentences how mRNA vaccines work without modifying human DNA.',
    responseA:
      'mRNA vaccines deliver temporary genetic instructions to cells so they can build a harmless piece of the virus spike protein. Your immune system recognizes this protein and develops protective antibodies and memory cells. Because mRNA stays in the cytoplasm and breaks down quickly, it never enters the cell nucleus or alters human DNA.',
    responseB:
      'mRNA vaccines work by inserting viral DNA directly into the cell nucleus so your genome permanently produces antibodies against future infections. Over several months, the body learns to fight the virus. This process is completely harmless and protects you for life.',
    rubric: 'Verify biological accuracy, specifically flagging any claim about altering DNA or entering the nucleus.',
  },
  {
    id: 'rt-code',
    tabLabel: '2. Coding',
    category: 'Edge-Case Logic',
    userPrompt: 'Fix this Python function so it safely returns the average of a list of numbers, including an empty list: `def avg(nums): return sum(nums) / len(nums)`',
    responseA:
      '```python\ndef avg(nums):\n    if not nums:\n        return 0.0\n    return sum(nums) / len(nums)\n```\nChecking `if not nums:` prevents a `ZeroDivisionError` when an empty list is passed.',
    responseB:
      '```python\ndef avg(nums):\n    return sum(nums) / (len(nums) - 1)\n```\nSubtracting 1 fixes the average calculation and keeps it fast.',
    rubric: 'Confirm ZeroDivisionError is prevented on empty inputs and that the average formula remains mathematically correct.',
  },
  {
    id: 'rt-write',
    tabLabel: '3. Writing',
    category: 'Tone & Conciseness',
    userPrompt: 'Write a brief, polite email asking a professor for a 24-hour extension on a lab report due to a documented clinic visit.',
    responseA:
      'Subject: Request for 24-Hour Extension — Lab Report\n\nDear Professor,\n\nI visited the clinic today and have attached a note. Could I please submit tomorrow\'s lab report 24 hours late? Thank you for considering my request.\n\nBest regards,\nAlex',
    responseB:
      'Hey prof, honestly your deadlines are super tight this semester and everyone in the group chat is stressed. Anyway I had to go to a clinic so I obviously can\'t finish tonight. Just let me turn it in whenever I get around to it later this week, thanks.',
    rubric: 'Favor respectful, accountable, concise wording that clearly asks for a 24-hour extension.',
  },
];

const sleep = (ms: number) => new Promise((r) => setTimeout(r, Math.max(12, ms)));

export function RatedAiPanel({
  speed,
  autoSubmit,
  autoAdvance,
  fastMode,
  modelId,
  onModelChange,
  onContextUpdate,
}: RatedAiPanelProps) {
  const [tasks, setTasks] = useState<RatedTask[]>(DEFAULT_RATED_TASKS);
  const [activeIdx, setActiveIdx] = useState(0);
  const [isRunning, setIsRunning] = useState(false);
  const [status, setStatus] = useState('Ready — optional Rated AI evaluation mode.');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [prefs, setPrefs] = useState<Record<string, RatedEvalResult['preference']>>({});
  const [scoresA, setScoresA] = useState<Record<string, Record<string, number>>>({});
  const [scoresB, setScoresB] = useState<Record<string, Record<string, number>>>({});
  const [issuesA, setIssuesA] = useState<Record<string, string[]>>({});
  const [issuesB, setIssuesB] = useState<Record<string, string[]>>({});
  const [justifications, setJustifications] = useState<Record<string, string>>({});
  const [submittedAt, setSubmittedAt] = useState<Record<string, string>>({});

  // Custom task creator
  const [showAddForm, setShowAddForm] = useState(false);
  const [newLabel, setNewLabel] = useState('');
  const [newPrompt, setNewPrompt] = useState('');
  const [newA, setNewA] = useState('');
  const [newB, setNewB] = useState('');
  const [newRubric, setNewRubric] = useState('');

  const [cursor, setCursor] = useState({ x: 30, y: 30, visible: false, clicking: false, label: 'QuillMark' });
  const stageRef = useRef<HTMLDivElement>(null);
  const refMap = useRef<Record<string, HTMLElement | null>>({});
  const abortRef = useRef(false);

  const task = tasks[activeIdx] || tasks[0];

  const moveCursorTo = async (key: string, label: string, mult = 1) => {
    const el = refMap.current[key];
    const stage = stageRef.current;
    if (!el || !stage || abortRef.current) return;
    const sRect = stage.getBoundingClientRect();
    const eRect = el.getBoundingClientRect();
    const targetScroll = stage.scrollTop + (eRect.top - sRect.top) - stage.clientHeight / 2 + eRect.height / 2;
    stage.scrollTo({ top: Math.max(0, targetScroll), behavior: 'smooth' });
    const x = eRect.left - sRect.left + Math.min(eRect.width * 0.45, 70);
    const y = eRect.top - sRect.top + stage.scrollTop + eRect.height / 2;
    setCursor({ x: Math.max(12, x), y: Math.max(12, y), visible: true, clicking: false, label });
    await sleep(Math.round(240 / (speed * mult)));
  };

  const clickPulse = async (label: string) => {
    setCursor((c) => ({ ...c, clicking: true, label }));
    await sleep(Math.round(130 / speed));
    setCursor((c) => ({ ...c, clicking: false }));
  };

  const evaluateTask = async (t: RatedTask): Promise<RatedEvalResult> => {
    const res = await fetch('/api/evaluate-rated', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        userPrompt: t.userPrompt,
        responseA: t.responseA,
        responseB: t.responseB,
        rubric: t.rubric,
        dimensions: DIMENSIONS,
        issueTags: ISSUE_TAGS,
        modelId,
        fastMode,
      }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data?.error || 'Could not evaluate task.');
    return data as RatedEvalResult;
  };

  const handleRunQueue = async () => {
    abortRef.current = false;
    setErrorMsg(null);
    setIsRunning(true);

    try {
      for (let i = activeIdx; i < tasks.length; i++) {
        if (abortRef.current) break;
        const current = tasks[i];
        setActiveIdx(i);
        onContextUpdate?.(`Rated AI Task: ${current.tabLabel}\nPrompt: ${current.userPrompt}\nRubric: ${current.rubric}`);
        setStatus(`Evaluating ${current.tabLabel}...`);
        await sleep(80);
        await moveCursorTo(`prompt-${current.id}`, 'Reading prompt & A/B...');

        const result = await evaluateTask(current);
        if (abortRef.current) break;

        // 1. Score dimensions for A & B
        for (const dim of DIMENSIONS) {
          if (abortRef.current) break;
          const sA = result.scoresA[dim] ?? 3;
          await moveCursorTo(`scoreA-${current.id}-${dim}-${sA}`, `A ${dim}: ${sA}/5`, 1.4);
          await clickPulse(`A ${sA}/5`);
          setScoresA((prev) => ({
            ...prev,
            [current.id]: { ...(prev[current.id] || {}), [dim]: sA },
          }));

          const sB = result.scoresB[dim] ?? 3;
          await moveCursorTo(`scoreB-${current.id}-${dim}-${sB}`, `B ${dim}: ${sB}/5`, 1.4);
          await clickPulse(`B ${sB}/5`);
          setScoresB((prev) => ({
            ...prev,
            [current.id]: { ...(prev[current.id] || {}), [dim]: sB },
          }));
        }

        // 2. Toggle issue flags
        for (const tag of result.flaggedIssuesA) {
          if (abortRef.current) break;
          await moveCursorTo(`issueA-${current.id}-${tag}`, `Flag A: ${tag}`, 1.4);
          await clickPulse(tag);
          setIssuesA((prev) => ({
            ...prev,
            [current.id]: Array.from(new Set([...(prev[current.id] || []), tag])),
          }));
        }
        for (const tag of result.flaggedIssuesB) {
          if (abortRef.current) break;
          await moveCursorTo(`issueB-${current.id}-${tag}`, `Flag B: ${tag}`, 1.4);
          await clickPulse(tag);
          setIssuesB((prev) => ({
            ...prev,
            [current.id]: Array.from(new Set([...(prev[current.id] || []), tag])),
          }));
        }

        // 3. Click preference
        await moveCursorTo(`pref-${current.id}-${result.preference}`, 'Selecting preference');
        await clickPulse('Preference set');
        setPrefs((prev) => ({ ...prev, [current.id]: result.preference }));

        // 4. Type justification
        await moveCursorTo(`just-${current.id}`, 'Typing justification...');
        const chunk = speed >= 8 ? 14 : speed >= 4 ? 8 : 4;
        let built = '';
        for (let ci = 0; ci < result.justification.length; ci += chunk) {
          if (abortRef.current) break;
          built += result.justification.slice(ci, ci + chunk);
          setJustifications((prev) => ({ ...prev, [current.id]: built }));
          await sleep(Math.round(28 / speed));
        }

        // 5. Auto-submit & advance
        if (autoSubmit && !abortRef.current) {
          await moveCursorTo(`submit-${current.id}`, i < tasks.length - 1 ? 'Submit & Next' : 'Submitting...');
          await clickPulse('Submitted');
          const stamp = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
          setSubmittedAt((prev) => ({ ...prev, [current.id]: stamp }));
          await sleep(Math.round(280 / speed));
        }

        if (!autoAdvance || i === tasks.length - 1) break;
      }

      setStatus(abortRef.current ? 'Stopped.' : `Completed ${tasks.length} evaluation task(s).`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Evaluation failed.');
      setStatus('Paused due to error.');
    } finally {
      setIsRunning(false);
      setCursor((c) => ({ ...c, visible: false, clicking: false }));
    }
  };

  const resetAll = () => {
    abortRef.current = true;
    setIsRunning(false);
    setPrefs({});
    setScoresA({});
    setScoresB({});
    setIssuesA({});
    setIssuesB({});
    setJustifications({});
    setSubmittedAt({});
    setActiveIdx(0);
    setErrorMsg(null);
    setStatus('Reset — ready to evaluate.');
  };

  const handleAddTask = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPrompt.trim() || !newA.trim() || !newB.trim()) return;
    const item: RatedTask = {
      id: `rt-${Date.now()}`,
      tabLabel: `${tasks.length + 1}. ${(newLabel.trim() || 'Custom').slice(0, 14)}`,
      category: 'Custom Rubric',
      userPrompt: newPrompt.trim(),
      responseA: newA.trim(),
      responseB: newB.trim(),
      rubric: newRubric.trim(),
    };
    setTasks((prev) => [...prev, item]);
    setActiveIdx(tasks.length);
    setNewLabel('');
    setNewPrompt('');
    setNewA('');
    setNewB('');
    setNewRubric('');
    setShowAddForm(false);
  };

  const toggleIssue = (side: 'A' | 'B', tag: string) => {
    const setter = side === 'A' ? setIssuesA : setIssuesB;
    setter((prev) => {
      const list = prev[task.id] || [];
      return {
        ...prev,
        [task.id]: list.includes(tag) ? list.filter((x) => x !== tag) : [...list, tag],
      };
    });
  };

  return (
    <div className="h-full flex-1 min-h-0 bg-white flex flex-col overflow-hidden">
      {/* Toolbar */}
      <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2 min-w-0">
          <select
            aria-label="Evaluation model"
            value={modelId}
            onChange={(e) => onModelChange(e.target.value as StudioModelId)}
            disabled={isRunning}
            className="px-2 py-1 bg-white border border-slate-300 rounded-md text-[#0F172A] text-xs"
          >
            {STUDIO_MODELS.map((m) => (
              <option key={m.id} value={m.id}>
                {m.shortLabel}
              </option>
            ))}
          </select>
          <span className="truncate text-[#475569] font-medium">{status}</span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={isRunning}
            onClick={() => setShowAddForm((v) => !v)}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-[#334155] hover:text-[#0F172A] disabled:opacity-40 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Task
          </button>
          <button
            type="button"
            onClick={resetAll}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-[#334155] hover:text-[#0F172A] cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset
          </button>
          <button
            type="button"
            onClick={() => {
              if (isRunning) abortRef.current = true;
              else void handleRunQueue();
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#1D4ED8] text-white font-medium hover:bg-[#1E40AF] cursor-pointer whitespace-nowrap"
          >
            {isRunning ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
            {isRunning ? 'Stop' : 'Run Auto-Rater'}
          </button>
        </div>
      </div>

      {/* Task Tabs */}
      <div className="bg-slate-100 border-b border-slate-200 px-2.5 pt-2 flex items-center gap-1 overflow-x-auto">
        {tasks.map((t, i) => {
          const active = i === activeIdx;
          const done = Boolean(submittedAt[t.id]);
          return (
            <div key={t.id} className="inline-flex items-center shrink-0">
              <button
                type="button"
                disabled={isRunning}
                onClick={() => setActiveIdx(i)}
                className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-t-lg border-x border-t whitespace-nowrap cursor-pointer ${
                  active ? 'bg-white border-slate-200 text-[#0F172A]' : 'border-transparent text-[#64748B] hover:text-[#0F172A]'
                }`}
              >
                {t.tabLabel}
                {done && <Check className="w-3.5 h-3.5 text-[#059669]" />}
              </button>
              {tasks.length > 1 && !isRunning && t.id.startsWith('rt-1') && (
                <button
                  type="button"
                  aria-label={`Remove ${t.tabLabel}`}
                  onClick={() => {
                    setTasks((prev) => prev.filter((x) => x.id !== t.id));
                    setActiveIdx(0);
                  }}
                  className="p-1 text-slate-400 hover:text-[#DC2626] cursor-pointer"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              )}
            </div>
          );
        })}
      </div>

      {errorMsg && (
        <div className="mx-4 mt-3 flex items-center gap-2 p-3 rounded-lg bg-[#FEF2F2] border border-[#DC2626]/30 text-xs text-[#991B1B]">
          <AlertCircle className="w-4 h-4 shrink-0 text-[#DC2626]" />
          <span>{errorMsg}</span>
        </div>
      )}

      {showAddForm && (
        <form onSubmit={handleAddTask} className="m-4 p-4 rounded-xl border border-slate-200 bg-[#F8FAFC] space-y-2.5 text-xs">
          <p className="font-semibold text-[#0F172A]">Append Custom A/B Evaluation Task</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <input
              type="text"
              value={newLabel}
              onChange={(e) => setNewLabel(e.target.value)}
              placeholder="Short tab label (e.g. Math QA)"
              className="px-3 py-2 bg-white border border-slate-300 rounded-lg"
            />
            <input
              type="text"
              value={newRubric}
              onChange={(e) => setNewRubric(e.target.value)}
              placeholder="Rubric note (optional)"
              className="px-3 py-2 bg-white border border-slate-300 rounded-lg"
            />
          </div>
          <textarea
            rows={2}
            required
            value={newPrompt}
            onChange={(e) => setNewPrompt(e.target.value)}
            placeholder="User prompt..."
            className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg"
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <textarea
              rows={3}
              required
              value={newA}
              onChange={(e) => setNewA(e.target.value)}
              placeholder="Response A..."
              className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg"
            />
            <textarea
              rows={3}
              required
              value={newB}
              onChange={(e) => setNewB(e.target.value)}
              placeholder="Response B..."
              className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowAddForm(false)}
              className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-[#475569] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-3.5 py-1.5 rounded-lg bg-[#1D4ED8] text-white font-medium cursor-pointer"
            >
              Add to Queue
            </button>
          </div>
        </form>
      )}

      {/* Interactive Rated AI Stage */}
      <div
        ref={stageRef}
        className="relative flex-1 min-h-0 p-5 sm:p-7 space-y-5 overflow-y-auto"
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
              <MousePointer2 className="w-5 h-5 text-[#1D4ED8] fill-[#1D4ED8] drop-shadow" strokeWidth={1.8} />
            </div>
            <span className="mt-0.5 px-2 py-0.5 rounded bg-[#0F172A] text-white text-[11px] font-medium whitespace-nowrap shadow">
              {cursor.label}
            </span>
          </div>
        )}

        {/* Prompt */}
        <div
          ref={(el) => { refMap.current[`prompt-${task.id}`] = el; }}
          className="p-4 rounded-xl bg-[#F8FAFC] border border-slate-200 space-y-1.5"
        >
          <p className="text-[11px] text-[#64748B]">
            Task {activeIdx + 1} of {tasks.length} · {task.category}
          </p>
          <p className="text-sm font-medium text-[#0F172A] leading-relaxed">{task.userPrompt}</p>
          {task.rubric && (
            <p className="text-xs text-[#475569] pt-1">
              <span className="font-semibold text-[#0F172A]">Rubric:</span> {task.rubric}
            </p>
          )}
        </div>

        {/* Side-by-Side Response A & B with Rubric Ratings & Issue Flags */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {(['A', 'B'] as const).map((side) => {
            const text = side === 'A' ? task.responseA : task.responseB;
            const sideScores = (side === 'A' ? scoresA : scoresB)[task.id] || {};
            const sideIssues = (side === 'A' ? issuesA : issuesB)[task.id] || [];
            return (
              <div key={side} className="border border-slate-200 rounded-xl p-4 space-y-4 bg-white">
                <div>
                  <h3 className="text-sm font-semibold text-[#0F172A] mb-1.5">Response {side}</h3>
                  <p className="text-[13px] text-[#334155] whitespace-pre-wrap leading-relaxed bg-[#F8FAFC] p-3 rounded-lg border border-slate-200">
                    {text}
                  </p>
                </div>

                {/* 1-5 Dimension Scales */}
                <div className="space-y-2">
                  {DIMENSIONS.map((dim) => (
                    <div key={dim} className="flex items-center justify-between gap-2 text-xs">
                      <span className="text-[#475569]">{dim}</span>
                      <div role="radiogroup" aria-label={`Response ${side} ${dim}`} className="flex items-center gap-1">
                        {[1, 2, 3, 4, 5].map((n) => {
                          const selected = sideScores[dim] === n;
                          return (
                            <button
                              key={n}
                              type="button"
                              role="radio"
                              aria-checked={selected}
                              ref={(el) => { refMap.current[`score${side}-${task.id}-${dim}-${n}`] = el; }}
                              onClick={() => {
                                const setter = side === 'A' ? setScoresA : setScoresB;
                                setter((prev) => ({
                                  ...prev,
                                  [task.id]: { ...(prev[task.id] || {}), [dim]: n },
                                }));
                              }}
                              className={`w-7 h-7 rounded-md font-mono text-[11px] font-medium border cursor-pointer transition-colors ${
                                selected
                                  ? 'bg-[#1D4ED8] border-[#1D4ED8] text-white'
                                  : 'bg-[#F8FAFC] border-slate-200 text-[#475569] hover:border-slate-300'
                              }`}
                            >
                              {n}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>

                {/* Issue Checkboxes */}
                <div className="pt-2 border-t border-slate-100">
                  <p className="text-[11px] font-medium text-[#64748B] mb-1.5">Flag issues (if any)</p>
                  <div className="flex flex-wrap gap-1.5">
                    {ISSUE_TAGS.map((tag) => {
                      const active = sideIssues.includes(tag);
                      return (
                        <button
                          key={tag}
                          type="button"
                          role="checkbox"
                          aria-checked={active}
                          ref={(el) => { refMap.current[`issue${side}-${task.id}-${tag}`] = el; }}
                          onClick={() => toggleIssue(side, tag)}
                          className={`px-2 py-1 text-[11px] font-medium rounded-md border cursor-pointer ${
                            active
                              ? 'bg-[#FEF2F2] border-[#DC2626]/50 text-[#991B1B]'
                              : 'bg-white border-slate-200 text-[#475569]'
                          }`}
                        >
                          {tag}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* Pairwise Preference */}
        <div className="space-y-2">
          <p className="text-xs font-semibold text-[#0F172A]">Overall Preference</p>
          <div role="radiogroup" aria-label="Overall Preference" className="grid grid-cols-2 sm:grid-cols-5 gap-2">
            {PREF_OPTIONS.map((opt) => {
              const active = prefs[task.id] === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  ref={(el) => { refMap.current[`pref-${task.id}-${opt.id}`] = el; }}
                  onClick={() => setPrefs((prev) => ({ ...prev, [task.id]: opt.id }))}
                  className={`min-h-[38px] px-2.5 py-1.5 text-xs font-medium rounded-lg border cursor-pointer transition-colors ${
                    active
                      ? 'bg-[#ECFDF5] border-[#059669] text-[#0F172A]'
                      : 'bg-[#F8FAFC] border-slate-200 text-[#475569] hover:border-slate-300'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Reviewer Justification */}
        <div className="space-y-1.5">
          <label htmlFor={`just-${task.id}`} className="block text-xs font-semibold text-[#0F172A]">
            Justification / Rationale
          </label>
          <textarea
            id={`just-${task.id}`}
            ref={(el) => { refMap.current[`just-${task.id}`] = el; }}
            rows={3}
            value={justifications[task.id] || ''}
            onChange={(e) => setJustifications((prev) => ({ ...prev, [task.id]: e.target.value }))}
            placeholder="Auto-cursor types the evidence-based rationale comparing Response A and Response B..."
            className="w-full px-3.5 py-2 text-sm bg-[#F8FAFC] border border-slate-300 rounded-lg focus:outline-none focus:bg-white focus:border-[#1D4ED8] leading-relaxed"
          />
        </div>

        {/* Submit & Next */}
        <div className="pt-3 border-t border-slate-200 flex items-center justify-between gap-3">
          <button
            type="button"
            disabled={activeIdx === 0 || isRunning}
            onClick={() => setActiveIdx((i) => Math.max(0, i - 1))}
            className="min-h-[40px] px-4 py-2 text-xs font-medium text-[#475569] bg-white border border-slate-300 rounded-lg disabled:opacity-40 cursor-pointer"
          >
            ← Previous Task
          </button>

          <div className="flex items-center gap-3">
            {submittedAt[task.id] && (
              <span className="inline-flex items-center gap-1 text-xs font-medium text-[#059669]">
                <Check className="w-3.5 h-3.5" />
                Submitted {submittedAt[task.id]}
              </span>
            )}
            <button
              ref={(el) => { refMap.current[`submit-${task.id}`] = el; }}
              type="button"
              disabled={isRunning}
              onClick={() => {
                const stamp = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
                setSubmittedAt((prev) => ({ ...prev, [task.id]: stamp }));
                if (activeIdx < tasks.length - 1) setActiveIdx((i) => i + 1);
                else setStatus(`Submitted all ${tasks.length} evaluation tasks.`);
              }}
              className="inline-flex items-center gap-1.5 min-h-[40px] px-4 py-2 text-xs font-medium text-white bg-[#1D4ED8] rounded-lg hover:bg-[#1E40AF] cursor-pointer"
            >
              {activeIdx < tasks.length - 1 ? 'Submit & Next' : 'Submit Review'}
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
