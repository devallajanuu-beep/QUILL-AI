import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  Copy,
  Loader2,
  Plus,
  Search,
  Sparkles,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import {
  deleteAssignmentRecord,
  listSubmissionsForAssignment,
  saveAssignment,
  saveGradedSubmission,
  toggleShareAssignment,
  updateAssignmentContent,
} from '../lib/firebase';
import type {
  AssignmentDraft,
  AssignmentRecord,
  SubmissionRecord,
} from '../types';
import { AssignmentSheet } from './AssignmentSheet';

interface LibraryViewProps {
  user: User | null;
  assignments: AssignmentRecord[];
  isLoading: boolean;
  onRefresh: () => Promise<void>;
  onSignIn: () => Promise<void>;
  onStartNew: () => void;
  onTakeAssignment: (record: AssignmentRecord) => void;
}

type FilterMode = 'all' | 'generated' | 'solved' | 'shared';

const SAMPLE_STARTER: AssignmentDraft = {
  title: 'Photosynthesis & Cellular Energy Check',
  subject: 'Biology',
  gradeLevel: 'High School',
  mode: 'generated',
  sourceSummary:
    'Covers how chloroplasts capture light energy to build glucose, the role of water and carbon dioxide in the two stages of photosynthesis, and why leaves appear green.',
  modelTier: 'economy',
  estimatedCostUsd: 0.0004,
  mcqs: [
    {
      id: 'mcq-1',
      prompt: 'Which organelle carries out photosynthesis in eukaryotic plant cells?',
      options: ['Mitochondria', 'Chloroplast', 'Ribosome', 'Lysosome'],
      correctIndex: 1,
      explanation: 'Chloroplasts house chlorophyll pigments and thylakoid membranes where light energy is converted to chemical energy.',
      points: 2,
    },
    {
      id: 'mcq-2',
      prompt: 'Which gas is taken in by plants and fixed into glucose during the Calvin cycle?',
      options: ['Oxygen', 'Nitrogen', 'Carbon dioxide', 'Hydrogen'],
      correctIndex: 2,
      explanation: 'Carbon dioxide enters through stomata and is reduced into carbohydrates during light-independent reactions.',
      points: 2,
    },
    {
      id: 'mcq-3',
      prompt: 'During the light-dependent reactions, splitting water molecules directly releases which byproduct?',
      options: ['Methane', 'Oxygen gas', 'Lactic acid', 'Carbon monoxide'],
      correctIndex: 1,
      explanation: 'Photolysis breaks H2O into electrons, protons, and O2 gas released into the atmosphere.',
      points: 2,
    },
  ],
  shortAnswers: [
    {
      id: 'sa-1',
      prompt: 'Explain why most plant leaves appear green to the human eye.',
      sampleAnswer:
        'Chlorophyll strongly absorbs blue and red wavelengths of visible light for photosynthesis while reflecting green wavelengths, which reach our eyes.',
      rubric: 'Full credit (5 pts): identifies chlorophyll pigment, notes absorption of red/blue light, and mentions reflection of green light.',
      points: 5,
    },
  ],
};

export function LibraryView({
  user,
  assignments,
  isLoading,
  onRefresh,
  onSignIn,
  onStartNew,
  onTakeAssignment,
}: LibraryViewProps) {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<FilterMode>('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detailTab, setDetailTab] = useState<'sheet' | 'submissions'>('sheet');
  const [editDraft, setEditDraft] = useState<AssignmentDraft | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isSeeding, setIsSeeding] = useState(false);
  const [submissions, setSubmissions] = useState<SubmissionRecord[]>([]);
  const [loadingSubs, setLoadingSubs] = useState(false);
  const [gradingSubId, setGradingSubId] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const selectedRecord = useMemo(
    () => assignments.find((a) => a.id === selectedId) || null,
    [assignments, selectedId]
  );

  useEffect(() => {
    if (selectedRecord) {
      setEditDraft({
        id: selectedRecord.id,
        title: selectedRecord.title,
        subject: selectedRecord.subject,
        gradeLevel: selectedRecord.gradeLevel,
        mode: selectedRecord.mode,
        sourceSummary: selectedRecord.sourceSummary,
        modelTier: selectedRecord.modelTier,
        estimatedCostUsd: selectedRecord.estimatedCostUsd,
        mcqs: selectedRecord.mcqs,
        shortAnswers: selectedRecord.shortAnswers,
        isShared: selectedRecord.isShared,
        shareCode: selectedRecord.shareCode,
      });
    } else {
      setEditDraft(null);
    }
  }, [selectedRecord]);

  useEffect(() => {
    if (!selectedRecord || detailTab !== 'submissions') return;
    let cancelled = false;
    setLoadingSubs(true);
    setErrorMsg(null);
    listSubmissionsForAssignment(selectedRecord.id)
      .then((rows) => {
        if (!cancelled) setSubmissions(rows);
      })
      .catch((err) => {
        if (!cancelled) setErrorMsg(err instanceof Error ? err.message : 'Failed to load submissions.');
      })
      .finally(() => {
        if (!cancelled) setLoadingSubs(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedRecord, detailTab]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return assignments.filter((a) => {
      if (filter === 'generated' && a.mode !== 'generated') return false;
      if (filter === 'solved' && a.mode !== 'solved') return false;
      if (filter === 'shared' && !a.isShared) return false;
      if (!q) return true;
      return (
        a.title.toLowerCase().includes(q) ||
        a.subject.toLowerCase().includes(q) ||
        a.shareCode.toLowerCase().includes(q)
      );
    });
  }, [assignments, filter, search]);

  const handleSeedStarter = async () => {
    if (!user) return;
    setIsSeeding(true);
    setErrorMsg(null);
    try {
      await saveAssignment(SAMPLE_STARTER, user, true);
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not save sample assignment.');
    } finally {
      setIsSeeding(false);
    }
  };

  const handleSaveUpdates = async () => {
    if (!selectedRecord || !editDraft) return;
    setIsSaving(true);
    setErrorMsg(null);
    try {
      await updateAssignmentContent(selectedRecord, {
        title: editDraft.title,
        subject: editDraft.subject,
        gradeLevel: editDraft.gradeLevel,
        sourceSummary: editDraft.sourceSummary,
        mcqs: editDraft.mcqs,
        shortAnswers: editDraft.shortAnswers,
      });
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not save changes.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleToggleShare = async (enable: boolean) => {
    if (!selectedRecord || !user) return;
    setIsSaving(true);
    setErrorMsg(null);
    try {
      await toggleShareAssignment(selectedRecord, user, enable);
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not update share status.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!selectedRecord) return;
    setErrorMsg(null);
    try {
      await deleteAssignmentRecord(selectedRecord);
      setSelectedId(null);
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not delete assignment.');
    }
  };

  const handleAutoGradeSubmission = async (sub: SubmissionRecord) => {
    if (!selectedRecord) return;
    setGradingSubId(sub.id);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/grade', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          assignmentTitle: selectedRecord.title,
          mcqs: selectedRecord.mcqs,
          shortAnswers: selectedRecord.shortAnswers,
          mcqResponses: sub.mcqResponses,
          shortResponses: sub.shortResponses,
          modelTier: selectedRecord.modelTier,
        }),
      });
      const graded = await res.json();
      if (!res.ok) throw new Error(graded?.error || 'Auto-grading failed.');

      await saveGradedSubmission(selectedRecord.id, sub.id, {
        totalScore: graded.totalScore,
        maxScore: graded.maxScore,
        overallFeedback: graded.overallFeedback,
        itemGrades: graded.itemGrades,
      });

      const refreshed = await listSubmissionsForAssignment(selectedRecord.id);
      setSubmissions(refreshed);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not auto-grade submission.');
    } finally {
      setGradingSubId(null);
    }
  };

  if (!user) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-8 sm:p-12 text-center max-w-2xl mx-auto">
        <h1 className="font-display text-2xl sm:text-3xl font-semibold text-[#0F172A]">
          Sign in to sync your assignment library
        </h1>
        <p className="mt-3 text-sm text-[#475569] leading-relaxed max-w-md mx-auto">
          Save generated quizzes, solved worksheets, answer keys, and student submissions across
          your computer and phone.
        </p>
        <button
          type="button"
          onClick={() => void onSignIn()}
          className="mt-6 min-h-[44px] px-6 py-2.5 text-sm font-medium text-white bg-[#1D4ED8] rounded-lg hover:bg-[#1E40AF] transition-colors cursor-pointer"
        >
          Sign in with Google
        </button>
      </div>
    );
  }

  if (selectedRecord && editDraft) {
    return (
      <div className="space-y-5">
        <div className="no-print flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            <button
              type="button"
              onClick={() => setDetailTab('sheet')}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                detailTab === 'sheet'
                  ? 'bg-white text-[#0F172A] shadow-xs'
                  : 'text-[#475569] hover:text-[#0F172A]'
              }`}
            >
              Assignment & Key
            </button>
            <button
              type="button"
              onClick={() => setDetailTab('submissions')}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                detailTab === 'submissions'
                  ? 'bg-white text-[#0F172A] shadow-xs'
                  : 'text-[#475569] hover:text-[#0F172A]'
              }`}
            >
              Submissions & Grading
            </button>
          </div>
          <button
            type="button"
            onClick={() => {
              setSelectedId(null);
              setDetailTab('sheet');
            }}
            className="text-xs font-medium text-[#475569] hover:text-[#0F172A] cursor-pointer"
          >
            ← All Saved Assignments
          </button>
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

        {detailTab === 'sheet' ? (
          <AssignmentSheet
            draft={editDraft}
            isSaved={true}
            isSaving={isSaving}
            isSignedIn={true}
            onRequireSignIn={() => void onSignIn()}
            onChange={(updated) => setEditDraft(updated)}
            onSave={() => handleSaveUpdates()}
            onToggleShare={handleToggleShare}
            onStartPractice={() => onTakeAssignment(selectedRecord)}
            onDelete={handleDelete}
            onBack={() => setSelectedId(null)}
          />
        ) : (
          <div className="bg-white border border-slate-200 rounded-xl p-5 sm:p-8">
            <div className="flex flex-wrap items-baseline justify-between gap-3 pb-5 border-b border-slate-200">
              <div>
                <h2 className="font-display text-2xl font-semibold text-[#0F172A]">
                  {selectedRecord.title}
                </h2>
                <p className="mt-1 text-xs text-[#64748B]">
                  {selectedRecord.isShared && selectedRecord.shareCode
                    ? `Students submit via Share Code ${selectedRecord.shareCode}`
                    : 'Enable Share Code on the assignment sheet to collect student submissions.'}
                </p>
              </div>
              <span className="font-mono text-xs text-[#64748B] tabular-nums">
                {submissions.length} submissions
              </span>
            </div>

            {loadingSubs ? (
              <div className="py-12 flex items-center justify-center gap-2 text-sm text-[#64748B]">
                <Loader2 className="w-4 h-4 animate-spin" />
                Loading submissions...
              </div>
            ) : submissions.length === 0 ? (
              <div className="py-12 text-center">
                <p className="text-sm font-medium text-[#0F172A]">No submissions yet</p>
                <p className="mt-1 text-xs text-[#64748B]">
                  Take the quiz yourself or share code{' '}
                  <span className="font-mono text-[#0F172A]">
                    {selectedRecord.shareCode || '—'}
                  </span>{' '}
                  with students to collect responses.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-slate-200 mt-2">
                {submissions.map((sub) => {
                  const pct =
                    sub.maxScore > 0 ? Math.round((sub.totalScore / sub.maxScore) * 100) : 0;
                  return (
                    <div key={sub.id} className="py-5 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div>
                          <p className="text-sm font-semibold text-[#0F172A]">{sub.studentName}</p>
                          <p className="text-xs text-[#64748B] flex items-center gap-2 mt-0.5">
                            <span>
                              {sub.status === 'graded' ? 'Graded' : 'Needs grading'}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums">
                              {sub.mcqResponses.length} MCQ · {sub.shortResponses.length} short
                            </span>
                          </p>
                        </div>

                        {sub.status === 'graded' ? (
                          <div className="text-right">
                            <p className="font-mono text-lg font-semibold text-[#0F172A] tabular-nums">
                              {sub.totalScore}/{sub.maxScore}
                            </p>
                            <p className="font-mono text-xs text-[#059669] tabular-nums">
                              {pct}% score
                            </p>
                          </div>
                        ) : (
                          <button
                            type="button"
                            disabled={gradingSubId === sub.id}
                            onClick={() => void handleAutoGradeSubmission(sub)}
                            className="inline-flex items-center gap-1.5 min-h-[38px] px-4 py-1.5 text-xs font-medium text-white bg-[#1D4ED8] rounded-lg hover:bg-[#1E40AF] disabled:opacity-60 cursor-pointer"
                          >
                            {gradingSubId === sub.id ? (
                              <>
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                Grading...
                              </>
                            ) : (
                              <>
                                <Sparkles className="w-3.5 h-3.5" />
                                Auto-Grade with Key
                              </>
                            )}
                          </button>
                        )}
                      </div>

                      {sub.overallFeedback && (
                        <p className="text-xs sm:text-sm text-[#475569] leading-relaxed bg-[#F8FAFC] border border-slate-200 rounded-lg p-3.5">
                          {sub.overallFeedback}
                        </p>
                      )}

                      {sub.itemGrades.length > 0 && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                          {sub.itemGrades.map((g) => (
                            <div
                              key={g.questionId}
                              className="p-3 rounded-lg border border-slate-200 text-xs"
                            >
                              <div className="flex items-center justify-between gap-2 mb-1">
                                <span className="font-mono text-[#64748B]">
                                  {g.questionId.toUpperCase()}
                                </span>
                                <span
                                  className={`font-medium tabular-nums ${
                                    g.status === 'correct'
                                      ? 'text-[#059669]'
                                      : g.status === 'partial'
                                        ? 'text-[#B45309]'
                                        : 'text-[#DC2626]'
                                  }`}
                                >
                                  {g.status === 'correct'
                                    ? 'Correct'
                                    : g.status === 'partial'
                                      ? 'Partial'
                                      : 'Incorrect'}{' '}
                                  · {g.earnedPoints}/{g.maxPoints}
                                </span>
                              </div>
                              <p className="text-[#475569] leading-snug">{g.feedback}</p>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-semibold text-[#0F172A] tracking-tight">
            Assignment Library
          </h1>
          <p className="mt-1 text-sm text-[#64748B]">
            Your saved assignments, shareable classroom codes, and graded student submissions.
          </p>
        </div>

        <button
          type="button"
          onClick={onStartNew}
          className="inline-flex items-center justify-center gap-1.5 min-h-[42px] px-4 py-2 text-sm font-medium text-white bg-[#1D4ED8] rounded-lg hover:bg-[#1E40AF] transition-colors whitespace-nowrap self-start sm:self-auto cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          New Assignment
        </button>
      </div>

      {/* Filter & Search Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg self-start overflow-x-auto max-w-full">
          {([
            ['all', 'All'],
            ['generated', 'Generated'],
            ['solved', 'Auto-Solved'],
            ['shared', 'Shared'],
          ] as const).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setFilter(key)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                filter === key
                  ? 'bg-white text-[#0F172A] shadow-xs'
                  : 'text-[#475569] hover:text-[#0F172A]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search title, subject, code"
            className="w-full min-h-[40px] pl-9 pr-3 py-1.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#1D4ED8]"
          />
        </div>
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

      {isLoading ? (
        <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-200">
          {[1, 2, 3].map((i) => (
            <div key={i} className="p-5 animate-pulse flex justify-between gap-4">
              <div className="space-y-2 flex-1">
                <div className="h-4 bg-slate-200 rounded w-1/3" />
                <div className="h-3 bg-slate-100 rounded w-1/2" />
              </div>
              <div className="h-4 bg-slate-100 rounded w-20" />
            </div>
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center">
          <p className="font-display text-xl font-semibold text-[#0F172A]">
            {assignments.length === 0 ? 'No saved assignments yet' : 'No matching assignments'}
          </p>
          <p className="mt-2 text-sm text-[#64748B] max-w-md mx-auto">
            {assignments.length === 0
              ? 'Generate or auto-solve your first assignment from the Workbench, or add a ready-made Biology sample to explore grading and share codes.'
              : 'Try clearing your search term or switching filter tabs.'}
          </p>
          {assignments.length === 0 && (
            <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={onStartNew}
                className="min-h-[42px] px-5 py-2 text-sm font-medium text-white bg-[#1D4ED8] rounded-lg hover:bg-[#1E40AF] cursor-pointer"
              >
                Open Workbench
              </button>
              <button
                type="button"
                disabled={isSeeding}
                onClick={() => void handleSeedStarter()}
                className="min-h-[42px] px-5 py-2 text-sm font-medium text-[#0F172A] bg-white border border-slate-300 rounded-lg hover:border-[#1D4ED8] cursor-pointer disabled:opacity-60"
              >
                {isSeeding ? 'Adding Sample...' : 'Add Sample Assignment'}
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-200">
          {filtered.map((item) => (
            <div
              key={item.id}
              className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-[#F8FAFC] transition-colors"
            >
              <button
                type="button"
                onClick={() => {
                  setSelectedId(item.id);
                  setDetailTab('sheet');
                }}
                className="text-left flex-1 min-w-0 cursor-pointer"
              >
                <p className="text-[15px] font-semibold text-[#0F172A] truncate">{item.title}</p>
                <p className="mt-1 text-xs text-[#64748B] flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  <span>{item.mode === 'solved' ? 'Auto-Solved' : 'Generated'}</span>
                  <span aria-hidden="true">·</span>
                  <span>{item.subject}</span>
                  <span aria-hidden="true">·</span>
                  <span>{item.gradeLevel}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">{item.questionCount} questions</span>
                </p>
              </button>

              <div className="flex flex-wrap items-center gap-3 shrink-0">
                {item.isShared && item.shareCode && (
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(item.shareCode);
                        setCopiedCode(item.shareCode);
                        setTimeout(() => setCopiedCode(null), 1500);
                      } catch {
                        // ignore
                      }
                    }}
                    className="inline-flex items-center gap-1.5 font-mono text-xs text-[#059669] hover:underline cursor-pointer"
                  >
                    {copiedCode === item.shareCode ? (
                      <Check className="w-3.5 h-3.5" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    {item.shareCode}
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setSelectedId(item.id);
                    setDetailTab('submissions');
                  }}
                  className="text-xs font-medium text-[#475569] hover:text-[#0F172A] cursor-pointer whitespace-nowrap"
                >
                  Submissions
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setSelectedId(item.id);
                    setDetailTab('sheet');
                  }}
                  className="px-3.5 py-1.5 text-xs font-medium text-[#1D4ED8] bg-white border border-slate-300 rounded-lg hover:border-[#1D4ED8] cursor-pointer whitespace-nowrap"
                >
                  Open
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
