import { useState } from 'react';
import {
  Check,
  Copy,
  Download,
  FileText,
  Pencil,
  Play,
  Plus,
  Printer,
  Save,
  Share2,
  Trash2,
} from 'lucide-react';
import type { AssignmentDraft, McqItem, ShortAnswerItem } from '../types';

interface AssignmentSheetProps {
  draft: AssignmentDraft;
  isSaved: boolean;
  isSaving: boolean;
  isSignedIn: boolean;
  onRequireSignIn: () => void;
  onChange: (updated: AssignmentDraft) => void;
  onSave: (shareImmediately?: boolean) => Promise<void>;
  onToggleShare?: (enable: boolean) => Promise<void>;
  onStartPractice: () => void;
  onDelete?: () => Promise<void>;
  onBack?: () => void;
}

type SheetViewMode = 'key' | 'study' | 'edit';

export function AssignmentSheet({
  draft,
  isSaved,
  isSaving,
  isSignedIn,
  onRequireSignIn,
  onChange,
  onSave,
  onToggleShare,
  onStartPractice,
  onDelete,
  onBack,
}: AssignmentSheetProps) {
  const [viewMode, setViewMode] = useState<SheetViewMode>('key');
  const [revealedIds, setRevealedIds] = useState<Record<string, boolean>>({});
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const totalPoints =
    draft.mcqs.reduce((sum, q) => sum + (Number(q.points) || 0), 0) +
    draft.shortAnswers.reduce((sum, q) => sum + (Number(q.points) || 0), 0);

  const totalQuestions = draft.mcqs.length + draft.shortAnswers.length;

  const copyText = async (label: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(label);
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // Fallback ignored cleanly
    }
  };

  const buildMarkdown = (includeAnswers: boolean) => {
    const lines: string[] = [
      `# ${draft.title}`,
      `${draft.subject} · ${draft.gradeLevel} · ${totalQuestions} questions · ${totalPoints} points`,
      '',
    ];
    if (draft.sourceSummary) {
      lines.push(`**Topic Summary:** ${draft.sourceSummary}`, '');
    }
    if (draft.mcqs.length > 0) {
      lines.push('## Multiple-Choice Questions', '');
      draft.mcqs.forEach((q, idx) => {
        lines.push(`${idx + 1}. ${q.prompt} (${q.points} pts)`);
        q.options.forEach((opt, oi) => {
          const letter = String.fromCharCode(65 + oi);
          lines.push(`   ${letter}. ${opt}`);
        });
        if (includeAnswers) {
          lines.push(`   **Answer:** ${String.fromCharCode(65 + q.correctIndex)}`);
          if (q.explanation) lines.push(`   *Explanation:* ${q.explanation}`);
        }
        lines.push('');
      });
    }
    if (draft.shortAnswers.length > 0) {
      lines.push('## Short-Answer Questions', '');
      draft.shortAnswers.forEach((q, idx) => {
        lines.push(`${idx + 1}. ${q.prompt} (${q.points} pts)`);
        if (includeAnswers) {
          lines.push(`   **Model Answer:** ${q.sampleAnswer}`);
          lines.push(`   *Rubric:* ${q.rubric}`);
        }
        lines.push('');
      });
    }
    return lines.join('\n');
  };

  const downloadCsv = () => {
    const esc = (s: string | number) => `"${String(s ?? '').replace(/"/g, '""')}"`;
    const rows: string[] = [
      ['Type', 'Number', 'Question', 'Option A', 'Option B', 'Option C', 'Option D', 'Correct Answer / Model Answer', 'Explanation / Rubric', 'Points']
        .map(esc)
        .join(','),
    ];
    draft.mcqs.forEach((q, i) => {
      rows.push(
        [
          'MCQ',
          i + 1,
          q.prompt,
          q.options[0] || '',
          q.options[1] || '',
          q.options[2] || '',
          q.options[3] || '',
          String.fromCharCode(65 + q.correctIndex),
          q.explanation,
          q.points,
        ]
          .map(esc)
          .join(',')
      );
    });
    draft.shortAnswers.forEach((q, i) => {
      rows.push(
        ['Short Answer', i + 1, q.prompt, '', '', '', '', q.sampleAnswer, q.rubric, q.points]
          .map(esc)
          .join(',')
      );
    });
    const blob = new Blob([rows.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${draft.title.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'assignment'}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const updateMcq = (idx: number, patch: Partial<McqItem>) => {
    const next = draft.mcqs.map((item, i) => (i === idx ? { ...item, ...patch } : item));
    onChange({ ...draft, mcqs: next });
  };

  const updateShort = (idx: number, patch: Partial<ShortAnswerItem>) => {
    const next = draft.shortAnswers.map((item, i) => (i === idx ? { ...item, ...patch } : item));
    onChange({ ...draft, shortAnswers: next });
  };

  const addMcq = () => {
    if (draft.mcqs.length >= 20) return;
    onChange({
      ...draft,
      mcqs: [
        ...draft.mcqs,
        {
          id: `mcq-${Date.now().toString(36)}`,
          prompt: 'New multiple-choice question',
          options: ['Option A', 'Option B', 'Option C', 'Option D'],
          correctIndex: 0,
          explanation: 'Add the rationale explaining why Option A is correct.',
          points: 2,
        },
      ],
    });
  };

  const addShort = () => {
    if (draft.shortAnswers.length >= 15) return;
    onChange({
      ...draft,
      shortAnswers: [
        ...draft.shortAnswers,
        {
          id: `sa-${Date.now().toString(36)}`,
          prompt: 'New short-answer question',
          sampleAnswer: 'Provide a concise model answer here.',
          rubric: 'List key terms required for full credit.',
          points: 5,
        },
      ],
    });
  };

  return (
    <div className="print-sheet bg-white border border-slate-200 rounded-xl p-5 sm:p-8">
      {/* Top Meta & Actions */}
      <div className="no-print flex flex-wrap items-center justify-between gap-3 pb-5 border-b border-slate-200">
        <div className="flex items-center gap-3">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className="text-sm font-medium text-[#475569] hover:text-[#0F172A] cursor-pointer whitespace-nowrap"
            >
              ← Back to Library
            </button>
          )}
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            {([
              ['key', 'Answer Key'],
              ['study', 'Study Mode'],
              ['edit', 'Edit'],
            ] as const).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setViewMode(key)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  viewMode === key
                    ? 'bg-white text-[#0F172A] shadow-xs'
                    : 'text-[#475569] hover:text-[#0F172A]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onStartPractice}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#0F172A] bg-white border border-slate-300 rounded-lg hover:border-[#1D4ED8] hover:text-[#1D4ED8] transition-colors whitespace-nowrap cursor-pointer"
          >
            <Play className="w-3.5 h-3.5" />
            Take Quiz
          </button>

          <button
            type="button"
            onClick={() => {
              if (!isSignedIn) {
                onRequireSignIn();
                return;
              }
              void onSave(false);
            }}
            disabled={isSaving}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#1D4ED8] rounded-lg hover:bg-[#1E40AF] disabled:opacity-60 transition-colors whitespace-nowrap cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            {isSaving ? 'Saving...' : isSaved ? 'Save Changes' : 'Save to Library'}
          </button>
        </div>
      </div>

      {/* Assignment Title & Metadata */}
      <div className="pt-6 pb-6 border-b border-slate-200">
        {viewMode === 'edit' ? (
          <div className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-[#475569] mb-1">
                Assignment Title
              </label>
              <input
                type="text"
                value={draft.title}
                maxLength={160}
                onChange={(e) => onChange({ ...draft, title: e.target.value })}
                className="w-full px-3.5 py-2.5 text-base font-semibold text-[#0F172A] border border-slate-300 rounded-lg focus:outline-none focus:border-[#1D4ED8]"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-[#475569] mb-1">Subject</label>
                <input
                  type="text"
                  value={draft.subject}
                  maxLength={80}
                  onChange={(e) => onChange({ ...draft, subject: e.target.value })}
                  className="w-full px-3.5 py-2 text-sm text-[#0F172A] border border-slate-300 rounded-lg focus:outline-none focus:border-[#1D4ED8]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#475569] mb-1">
                  Grade Level
                </label>
                <input
                  type="text"
                  value={draft.gradeLevel}
                  maxLength={60}
                  onChange={(e) => onChange({ ...draft, gradeLevel: e.target.value })}
                  className="w-full px-3.5 py-2 text-sm text-[#0F172A] border border-slate-300 rounded-lg focus:outline-none focus:border-[#1D4ED8]"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#475569] mb-1">
                Topic Summary
              </label>
              <textarea
                rows={3}
                maxLength={1500}
                value={draft.sourceSummary}
                onChange={(e) => onChange({ ...draft, sourceSummary: e.target.value })}
                className="w-full px-3.5 py-2 text-sm text-[#0F172A] border border-slate-300 rounded-lg focus:outline-none focus:border-[#1D4ED8]"
              />
            </div>
          </div>
        ) : (
          <>
            <p className="text-xs text-[#64748B] flex flex-wrap items-center gap-x-2 gap-y-1 mb-2">
              <span>{draft.mode === 'solved' ? 'Auto-Solved' : 'Generated'}</span>
              <span aria-hidden="true">·</span>
              <span>{draft.subject}</span>
              <span aria-hidden="true">·</span>
              <span>{draft.gradeLevel}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">{totalQuestions} questions</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">{totalPoints} pts</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">
                Est. API ${Number(draft.estimatedCostUsd || 0).toFixed(4)}
              </span>
            </p>
            <h2 className="font-display text-2xl sm:text-3xl font-semibold text-[#0F172A] tracking-tight [text-wrap:balance]">
              {draft.title}
            </h2>
            {draft.sourceSummary && (
              <p className="mt-3 text-sm sm:text-[15px] text-[#475569] leading-relaxed max-w-3xl">
                {draft.sourceSummary}
              </p>
            )}
          </>
        )}

        {/* Share & Export Bar */}
        <div className="no-print mt-5 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-[#475569]">
          {isSaved && onToggleShare ? (
            draft.isShared && draft.shareCode ? (
              <div className="flex flex-wrap items-center gap-3">
                <span className="text-[#059669] font-medium">
                  Shared live · Code{' '}
                  <span className="font-mono text-[#0F172A] select-all">{draft.shareCode}</span>
                </span>
                <button
                  type="button"
                  onClick={() => copyText('code', draft.shareCode || '')}
                  className="inline-flex items-center gap-1 font-medium text-[#1D4ED8] hover:underline cursor-pointer"
                >
                  {copiedKey === 'code' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedKey === 'code' ? 'Copied' : 'Copy Code'}
                </button>
                <button
                  type="button"
                  onClick={() => void onToggleShare(false)}
                  className="font-medium text-[#64748B] hover:text-[#DC2626] cursor-pointer"
                >
                  Disable Share
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => void onToggleShare(true)}
                className="inline-flex items-center gap-1.5 font-medium text-[#1D4ED8] hover:underline cursor-pointer"
              >
                <Share2 className="w-3.5 h-3.5" />
                Create Student Share Code
              </button>
            )
          ) : (
            <button
              type="button"
              onClick={() => {
                if (!isSignedIn) {
                  onRequireSignIn();
                  return;
                }
                void onSave(true);
              }}
              className="inline-flex items-center gap-1.5 font-medium text-[#1D4ED8] hover:underline cursor-pointer"
            >
              <Share2 className="w-3.5 h-3.5" />
              Save & Share Code
            </button>
          )}

          <button
            type="button"
            onClick={() => copyText('md', buildMarkdown(viewMode !== 'study'))}
            className="inline-flex items-center gap-1.5 hover:text-[#0F172A] cursor-pointer"
          >
            {copiedKey === 'md' ? <Check className="w-3.5 h-3.5 text-[#059669]" /> : <FileText className="w-3.5 h-3.5" />}
            {copiedKey === 'md' ? 'Copied Text' : 'Copy Markdown'}
          </button>

          <button
            type="button"
            onClick={downloadCsv}
            className="inline-flex items-center gap-1.5 hover:text-[#0F172A] cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>

          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 hover:text-[#0F172A] cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            Print / PDF
          </button>

          {onDelete && (
            confirmDelete ? (
              <span className="inline-flex items-center gap-2 text-[#DC2626]">
                <span>Delete permanently?</span>
                <button
                  type="button"
                  onClick={() => void onDelete()}
                  className="font-semibold underline cursor-pointer"
                >
                  Confirm
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDelete(false)}
                  className="text-[#475569] hover:underline cursor-pointer"
                >
                  Cancel
                </button>
              </span>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                className="inline-flex items-center gap-1 text-[#64748B] hover:text-[#DC2626] cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Delete
              </button>
            )
          )}
        </div>
      </div>

      {/* Multiple-Choice Section */}
      {(draft.mcqs.length > 0 || viewMode === 'edit') && (
        <section className="pt-8">
          <div className="flex items-center justify-between gap-4 mb-5">
            <h3 className="font-display text-xl font-semibold text-[#0F172A]">
              01. Multiple-Choice Questions
            </h3>
            {viewMode === 'edit' && (
              <button
                type="button"
                onClick={addMcq}
                className="inline-flex items-center gap-1 text-xs font-medium text-[#1D4ED8] hover:underline cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Question
              </button>
            )}
          </div>

          <div className="divide-y divide-slate-200">
            {draft.mcqs.map((q, idx) => {
              const isRevealed = viewMode === 'key' || revealedIds[q.id];
              return (
                <div key={q.id} className="py-5 first:pt-0">
                  {viewMode === 'edit' ? (
                    <div className="space-y-3">
                      <div className="flex items-start justify-between gap-3">
                        <span className="font-mono text-xs text-[#64748B] pt-2.5 tabular-nums">
                          Q{idx + 1}
                        </span>
                        <textarea
                          rows={2}
                          value={q.prompt}
                          onChange={(e) => updateMcq(idx, { prompt: e.target.value })}
                          className="flex-1 px-3 py-2 text-sm text-[#0F172A] border border-slate-300 rounded-lg focus:outline-none focus:border-[#1D4ED8]"
                        />
                        <input
                          type="number"
                          min={1}
                          max={20}
                          value={q.points}
                          aria-label="Question points"
                          onChange={(e) =>
                            updateMcq(idx, { points: Math.max(1, Number(e.target.value) || 1) })
                          }
                          className="w-16 px-2 py-2 text-xs font-mono text-right tabular-nums border border-slate-300 rounded-lg"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            onChange({
                              ...draft,
                              mcqs: draft.mcqs.filter((_, i) => i !== idx),
                            })
                          }
                          aria-label="Remove question"
                          className="p-2 text-slate-400 hover:text-[#DC2626] cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pl-7">
                        {q.options.map((opt, oi) => (
                          <div key={oi} className="flex items-center gap-2">
                            <input
                              type="radio"
                              name={`correct-${q.id}`}
                              checked={q.correctIndex === oi}
                              onChange={() => updateMcq(idx, { correctIndex: oi })}
                              aria-label={`Mark option ${String.fromCharCode(65 + oi)} correct`}
                              className="accent-[#1D4ED8]"
                            />
                            <span className="font-mono text-xs text-[#64748B]">
                              {String.fromCharCode(65 + oi)}.
                            </span>
                            <input
                              type="text"
                              value={opt}
                              onChange={(e) => {
                                const nextOpts = [...q.options];
                                nextOpts[oi] = e.target.value;
                                updateMcq(idx, { options: nextOpts });
                              }}
                              className="flex-1 px-2.5 py-1.5 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-[#1D4ED8]"
                            />
                          </div>
                        ))}
                      </div>
                      <div className="pl-7">
                        <input
                          type="text"
                          value={q.explanation}
                          placeholder="Explanation for the correct answer"
                          onChange={(e) => updateMcq(idx, { explanation: e.target.value })}
                          className="w-full px-3 py-1.5 text-xs text-[#475569] border border-slate-200 rounded-md focus:outline-none focus:border-[#1D4ED8]"
                        />
                      </div>
                    </div>
                  ) : (
                    <div>
                      <div className="flex items-baseline justify-between gap-4 mb-3">
                        <p className="text-[15px] font-medium text-[#0F172A] leading-relaxed">
                          <span className="font-mono text-xs text-[#64748B] mr-2.5 tabular-nums">
                            {idx + 1}.
                          </span>
                          {q.prompt}
                        </p>
                        <span className="font-mono text-xs text-[#64748B] shrink-0 tabular-nums">
                          {q.points} pts
                        </span>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pl-0 sm:pl-6">
                        {q.options.map((opt, oi) => {
                          const isCorrect = oi === q.correctIndex;
                          const highlight = isRevealed && isCorrect;
                          return (
                            <div
                              key={oi}
                              className={`flex items-start gap-2.5 px-3.5 py-2.5 rounded-lg border text-sm transition-colors ${
                                highlight
                                  ? 'bg-[#ECFDF5] border-[#059669]/40 text-[#0F172A]'
                                  : 'bg-[#F8FAFC] border-slate-200 text-[#334155]'
                              }`}
                            >
                              <span
                                className={`font-mono text-xs mt-0.5 shrink-0 ${
                                  highlight ? 'text-[#059669] font-semibold' : 'text-[#64748B]'
                                }`}
                              >
                                {String.fromCharCode(65 + oi)}.
                              </span>
                              <span className="flex-1 leading-snug">{opt}</span>
                              {highlight && (
                                <span className="text-xs font-medium text-[#059669] shrink-0">
                                  Correct
                                </span>
                              )}
                            </div>
                          );
                        })}
                      </div>

                      {viewMode === 'study' && (
                        <div className="no-print pl-0 sm:pl-6 mt-3">
                          <button
                            type="button"
                            onClick={() =>
                              setRevealedIds((prev) => ({ ...prev, [q.id]: !prev[q.id] }))
                            }
                            className="text-xs font-medium text-[#1D4ED8] hover:underline cursor-pointer"
                          >
                            {isRevealed ? 'Hide Answer' : 'Reveal Answer & Explanation'}
                          </button>
                        </div>
                      )}

                      {isRevealed && q.explanation && (
                        <p className="pl-0 sm:pl-6 mt-3 text-xs sm:text-[13px] text-[#475569] leading-relaxed">
                          <span className="font-semibold text-[#0F172A]">Rationale: </span>
                          {q.explanation}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Short-Answer Section */}
      {(draft.shortAnswers.length > 0 || viewMode === 'edit') && (
        <section className="pt-8 mt-6 border-t border-slate-200">
          <div className="flex items-center justify-between gap-4 mb-5">
            <h3 className="font-display text-xl font-semibold text-[#0F172A]">
              02. Short-Answer Questions
            </h3>
            {viewMode === 'edit' && (
              <button
                type="button"
                onClick={addShort}
                className="inline-flex items-center gap-1 text-xs font-medium text-[#1D4ED8] hover:underline cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Question
              </button>
            )}
          </div>

          <div className="divide-y divide-slate-200">
            {draft.shortAnswers.map((q, idx) => {
              const isRevealed = viewMode === 'key' || revealedIds[q.id];
              return (
                <div key={q.id} className="py-5 first:pt-0">
                  {viewMode === 'edit' ? (
                    <div className="space-y-3">
                      <div className="flex items-start gap-3">
                        <span className="font-mono text-xs text-[#64748B] pt-2.5 tabular-nums">
                          SA{idx + 1}
                        </span>
                        <textarea
                          rows={2}
                          value={q.prompt}
                          onChange={(e) => updateShort(idx, { prompt: e.target.value })}
                          className="flex-1 px-3 py-2 text-sm text-[#0F172A] border border-slate-300 rounded-lg focus:outline-none focus:border-[#1D4ED8]"
                        />
                        <input
                          type="number"
                          min={1}
                          max={50}
                          value={q.points}
                          aria-label="Short answer points"
                          onChange={(e) =>
                            updateShort(idx, { points: Math.max(1, Number(e.target.value) || 1) })
                          }
                          className="w-16 px-2 py-2 text-xs font-mono text-right tabular-nums border border-slate-300 rounded-lg"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            onChange({
                              ...draft,
                              shortAnswers: draft.shortAnswers.filter((_, i) => i !== idx),
                            })
                          }
                          aria-label="Remove short answer"
                          className="p-2 text-slate-400 hover:text-[#DC2626] cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                      <div className="pl-9 space-y-2">
                        <textarea
                          rows={2}
                          placeholder="Model answer"
                          value={q.sampleAnswer}
                          onChange={(e) => updateShort(idx, { sampleAnswer: e.target.value })}
                          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#1D4ED8]"
                        />
                        <input
                          type="text"
                          placeholder="Grading rubric criteria"
                          value={q.rubric}
                          onChange={(e) => updateShort(idx, { rubric: e.target.value })}
                          className="w-full px-3 py-1.5 text-xs text-[#475569] border border-slate-200 rounded-md focus:outline-none focus:border-[#1D4ED8]"
                        />
                      </div>
                    </div>
                  ) : (
                    <div>
                      <div className="flex items-baseline justify-between gap-4 mb-3">
                        <p className="text-[15px] font-medium text-[#0F172A] leading-relaxed">
                          <span className="font-mono text-xs text-[#64748B] mr-2.5 tabular-nums">
                            {idx + 1}.
                          </span>
                          {q.prompt}
                        </p>
                        <span className="font-mono text-xs text-[#64748B] shrink-0 tabular-nums">
                          {q.points} pts
                        </span>
                      </div>

                      {viewMode === 'study' && (
                        <div className="no-print pl-0 sm:pl-6 mt-2">
                          <div className="hidden print:block h-20 border border-slate-300 rounded-md" />
                          <button
                            type="button"
                            onClick={() =>
                              setRevealedIds((prev) => ({ ...prev, [q.id]: !prev[q.id] }))
                            }
                            className="text-xs font-medium text-[#1D4ED8] hover:underline cursor-pointer"
                          >
                            {isRevealed ? 'Hide Model Answer' : 'Reveal Model Answer & Rubric'}
                          </button>
                        </div>
                      )}

                      {isRevealed && (
                        <div className="pl-0 sm:pl-6 mt-3 space-y-2 bg-[#F8FAFC] border border-slate-200 rounded-lg p-4">
                          <p className="text-sm text-[#0F172A] leading-relaxed">
                            <span className="font-semibold">Model Answer: </span>
                            {q.sampleAnswer}
                          </p>
                          <p className="text-xs text-[#475569] leading-relaxed">
                            <span className="font-semibold text-[#334155]">Rubric: </span>
                            {q.rubric}
                          </p>
                        </div>
                      )}

                      {viewMode === 'study' && (
                        <div className="hidden print:block h-24 border-b border-slate-300 mt-4" />
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {viewMode === 'edit' && (
        <div className="no-print pt-6 mt-6 border-t border-slate-200 flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={() => setViewMode('key')}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-[#0F172A] bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
          >
            <Pencil className="w-3.5 h-3.5" />
            Preview Sheet
          </button>
        </div>
      )}
    </div>
  );
}
