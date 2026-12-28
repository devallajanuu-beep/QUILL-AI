import { useState } from 'react';
import { AlertCircle, CheckCircle2, Loader2 } from 'lucide-react';
import type { User } from 'firebase/auth';
import {
  createSubmission,
  fetchSharedAssignmentByCode,
} from '../lib/firebase';
import type {
  AssignmentDraft,
  AssignmentRecord,
  ItemGrade,
  McqResponse,
  SharedAssignmentRecord,
  ShortResponse,
} from '../types';

interface QuizRunnerViewProps {
  user: User | null;
  practiceDraft: AssignmentDraft | null;
  myAssignments: AssignmentRecord[];
  onSignIn: () => Promise<void>;
  onSelectPractice: (record: AssignmentRecord) => void;
  onClearPractice: () => void;
}

interface ActiveQuiz {
  assignmentId: string;
  title: string;
  subject: string;
  gradeLevel: string;
  sourceSummary: string;
  isSelfPractice: boolean;
  shareCode: string;
  mcqs: Array<{
    id: string;
    prompt: string;
    options: string[];
    points: number;
    correctIndex?: number;
    explanation?: string;
  }>;
  shortAnswers: Array<{
    id: string;
    prompt: string;
    points: number;
    sampleAnswer?: string;
    rubric?: string;
  }>;
}

export function QuizRunnerView({
  user,
  practiceDraft,
  myAssignments,
  onSignIn,
  onSelectPractice,
  onClearPractice,
}: QuizRunnerViewProps) {
  const [codeInput, setCodeInput] = useState('');
  const [studentName, setStudentName] = useState(user?.displayName || '');
  const [sharedQuiz, setSharedQuiz] = useState<SharedAssignmentRecord | null>(null);
  const [mcqSelections, setMcqSelections] = useState<Record<string, number>>({});
  const [shortInputs, setShortInputs] = useState<Record<string, string>>({});
  const [loadingLookup, setLoadingLookup] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [resultState, setResultState] = useState<{
    saved: boolean;
    graded: boolean;
    totalScore: number;
    maxScore: number;
    overallFeedback: string;
    itemGrades: ItemGrade[];
  } | null>(null);

  const activeQuiz: ActiveQuiz | null = sharedQuiz
    ? {
        assignmentId: sharedQuiz.assignmentId,
        title: sharedQuiz.title,
        subject: sharedQuiz.subject,
        gradeLevel: sharedQuiz.gradeLevel,
        sourceSummary: sharedQuiz.sourceSummary,
        isSelfPractice: false,
        shareCode: sharedQuiz.shareCode,
        mcqs: sharedQuiz.mcqs,
        shortAnswers: sharedQuiz.shortAnswers,
      }
    : practiceDraft
      ? {
          assignmentId: practiceDraft.id || '',
          title: practiceDraft.title,
          subject: practiceDraft.subject,
          gradeLevel: practiceDraft.gradeLevel,
          sourceSummary: practiceDraft.sourceSummary,
          isSelfPractice: true,
          shareCode: '',
          mcqs: practiceDraft.mcqs,
          shortAnswers: practiceDraft.shortAnswers,
        }
      : null;

  const handleLoadCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (!user) {
      await onSignIn();
      return;
    }
    setLoadingLookup(true);
    try {
      const found = await fetchSharedAssignmentByCode(codeInput);
      if (!found) {
        setErrorMsg('No active assignment found with that code. Double-check with your teacher.');
      } else {
        setSharedQuiz(found);
        setMcqSelections({});
        setShortInputs({});
        setResultState(null);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not load quiz.');
    } finally {
      setLoadingLookup(false);
    }
  };

  const resetQuiz = () => {
    setSharedQuiz(null);
    setMcqSelections({});
    setShortInputs({});
    setResultState(null);
    setErrorMsg(null);
    onClearPractice();
  };

  const handleSubmit = async () => {
    if (!activeQuiz) return;
    setErrorMsg(null);
    setSubmitting(true);

    const mcqResponses: McqResponse[] = activeQuiz.mcqs.map((q) => ({
      questionId: q.id,
      selectedIndex: mcqSelections[q.id] ?? -1,
    }));
    const shortResponses: ShortResponse[] = activeQuiz.shortAnswers.map((q) => ({
      questionId: q.id,
      answer: (shortInputs[q.id] || '').trim(),
    }));

    try {
      if (activeQuiz.isSelfPractice) {
        const res = await fetch('/api/grade', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            assignmentTitle: activeQuiz.title,
            mcqs: activeQuiz.mcqs,
            shortAnswers: activeQuiz.shortAnswers,
            mcqResponses,
            shortResponses,
            modelTier: practiceDraft?.modelTier || 'economy',
          }),
        });
        const graded = await res.json();
        if (!res.ok) throw new Error(graded?.error || 'Could not grade practice quiz.');

        let saved = false;
        if (user && activeQuiz.assignmentId) {
          await createSubmission({
            assignmentId: activeQuiz.assignmentId,
            shareCode: '',
            user,
            studentName: studentName || user.displayName || 'Self-Practice',
            mcqResponses,
            shortResponses,
            isSelfPractice: true,
            gradeResult: graded,
          });
          saved = true;
        }

        setResultState({
          saved,
          graded: true,
          totalScore: graded.totalScore,
          maxScore: graded.maxScore,
          overallFeedback: graded.overallFeedback,
          itemGrades: graded.itemGrades || [],
        });
      } else {
        if (!user) {
          setErrorMsg('Please sign in to submit your answers to your teacher.');
          return;
        }
        await createSubmission({
          assignmentId: activeQuiz.assignmentId,
          shareCode: activeQuiz.shareCode,
          user,
          studentName: studentName || user.displayName || 'Student',
          mcqResponses,
          shortResponses,
          isSelfPractice: false,
        });
        setResultState({
          saved: true,
          graded: false,
          totalScore: 0,
          maxScore:
            activeQuiz.mcqs.reduce((s, q) => s + q.points, 0) +
            activeQuiz.shortAnswers.reduce((s, q) => s + q.points, 0),
          overallFeedback:
            'Your responses have been submitted securely. Your teacher will auto-grade the assignment with the answer key and rubric.',
          itemGrades: [],
        });
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Submission failed. Please retry.');
    } finally {
      setSubmitting(false);
    }
  };

  if (!activeQuiz) {
    return (
      <div className="space-y-8 max-w-3xl mx-auto">
        <div>
          <h1 className="font-display text-3xl font-semibold text-[#0F172A] tracking-tight">
            Take an Assignment
          </h1>
          <p className="mt-1.5 text-sm text-[#64748B]">
            Enter a 6-character code shared by your teacher, or launch one of your saved sheets for
            instant AI-graded practice.
          </p>
        </div>

        <form
          onSubmit={(e) => void handleLoadCode(e)}
          className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-4"
        >
          <label htmlFor="share-code-input" className="block text-sm font-medium text-[#0F172A]">
            Teacher Share Code
          </label>
          <div className="flex flex-col sm:flex-row gap-3">
            <input
              id="share-code-input"
              type="text"
              maxLength={6}
              value={codeInput}
              onChange={(e) =>
                setCodeInput(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))
              }
              placeholder="e.g. AB7K2P"
              className="flex-1 min-h-[46px] px-4 py-2 font-mono text-base tracking-widest uppercase bg-[#F8FAFC] border border-slate-300 rounded-lg focus:outline-none focus:bg-white focus:border-[#1D4ED8]"
            />
            <button
              type="submit"
              disabled={loadingLookup || (Boolean(user) && codeInput.length !== 6)}
              className="min-h-[46px] px-6 py-2 text-sm font-medium text-white bg-[#1D4ED8] rounded-lg hover:bg-[#1E40AF] disabled:opacity-50 transition-colors whitespace-nowrap cursor-pointer"
            >
              {loadingLookup ? 'Loading...' : user ? 'Open Assignment' : 'Sign In & Open'}
            </button>
          </div>
          {errorMsg && (
            <p role="alert" className="text-xs text-[#DC2626] flex items-center gap-1.5 pt-1">
              <AlertCircle className="w-4 h-4 shrink-0" />
              {errorMsg}
            </p>
          )}
        </form>

        {user && myAssignments.length > 0 && (
          <div className="bg-white border border-slate-200 rounded-xl p-6">
            <h2 className="font-display text-lg font-semibold text-[#0F172A] mb-3">
              Practice from your library
            </h2>
            <div className="divide-y divide-slate-200">
              {myAssignments.slice(0, 6).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setResultState(null);
                    setMcqSelections({});
                    setShortInputs({});
                    onSelectPractice(item);
                  }}
                  className="w-full py-3.5 flex items-center justify-between gap-4 text-left hover:text-[#1D4ED8] transition-colors cursor-pointer"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-[#0F172A] truncate">{item.title}</p>
                    <p className="text-xs text-[#64748B] mt-0.5">
                      {item.subject} · {item.questionCount} questions
                    </p>
                  </div>
                  <span className="text-xs font-medium text-[#1D4ED8] shrink-0">Start →</span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    );
  }

  const totalQuestions = activeQuiz.mcqs.length + activeQuiz.shortAnswers.length;
  const answeredCount =
    activeQuiz.mcqs.filter((q) => mcqSelections[q.id] !== undefined).length +
    activeQuiz.shortAnswers.filter((q) => (shortInputs[q.id] || '').trim().length > 0).length;

  const gradeById = new Map(resultState?.itemGrades.map((g) => [g.questionId, g]) || []);

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={resetQuiz}
          className="text-sm font-medium text-[#475569] hover:text-[#0F172A] cursor-pointer"
        >
          ← Choose another quiz
        </button>
        <span className="font-mono text-xs text-[#64748B] tabular-nums">
          {answeredCount} of {totalQuestions} answered
        </span>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl p-5 sm:p-8 space-y-6">
        <div className="pb-5 border-b border-slate-200">
          <p className="text-xs text-[#64748B] mb-1.5">
            {activeQuiz.isSelfPractice
              ? 'Practice Mode · Instant AI Grading'
              : `Shared Assignment · Code ${activeQuiz.shareCode}`}
            {' · '}
            {activeQuiz.subject}
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-semibold text-[#0F172A]">
            {activeQuiz.title}
          </h1>
          {activeQuiz.sourceSummary && (
            <p className="mt-2.5 text-sm text-[#475569] leading-relaxed">
              {activeQuiz.sourceSummary}
            </p>
          )}
        </div>

        {resultState && (
          <div
            className={`p-5 rounded-xl border ${
              resultState.graded
                ? 'bg-[#F8FAFC] border-slate-300'
                : 'bg-[#ECFDF5] border-[#059669]/40'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <CheckCircle2 className="w-5 h-5 text-[#059669] shrink-0" />
                <h2 className="font-display text-xl font-semibold text-[#0F172A]">
                  {resultState.graded ? 'Graded Results' : 'Submitted Successfully'}
                </h2>
              </div>
              {resultState.graded && (
                <span className="font-mono text-xl font-semibold text-[#0F172A] tabular-nums">
                  {resultState.totalScore}/{resultState.maxScore}
                  <span className="ml-2 text-sm text-[#1D4ED8]">
                    (
                    {resultState.maxScore > 0
                      ? Math.round((resultState.totalScore / resultState.maxScore) * 100)
                      : 0}
                    %)
                  </span>
                </span>
              )}
            </div>
            <p className="mt-2.5 text-sm text-[#475569] leading-relaxed">
              {resultState.overallFeedback}
            </p>
          </div>
        )}

        {!resultState && (
          <div>
            <label htmlFor="student-name" className="block text-xs font-medium text-[#475569] mb-1.5">
              Your Name
            </label>
            <input
              id="student-name"
              type="text"
              maxLength={100}
              value={studentName}
              onChange={(e) => setStudentName(e.target.value)}
              placeholder="Enter your full name"
              className="w-full sm:w-80 min-h-[42px] px-3.5 py-2 text-sm bg-[#F8FAFC] border border-slate-300 rounded-lg focus:outline-none focus:bg-white focus:border-[#1D4ED8]"
            />
          </div>
        )}

        {/* MCQs */}
        {activeQuiz.mcqs.length > 0 && (
          <div className="space-y-6 pt-2">
            <h2 className="font-display text-lg font-semibold text-[#0F172A]">
              Multiple-Choice Questions
            </h2>
            {activeQuiz.mcqs.map((q, idx) => {
              const g = gradeById.get(q.id);
              return (
                <div key={q.id} className="pb-6 border-b border-slate-200 last:border-b-0 last:pb-0">
                  <div className="flex items-baseline justify-between gap-4 mb-3">
                    <p className="text-[15px] font-medium text-[#0F172A]">
                      <span className="font-mono text-xs text-[#64748B] mr-2 tabular-nums">
                        {idx + 1}.
                      </span>
                      {q.prompt}
                    </p>
                    <span className="font-mono text-xs text-[#64748B] shrink-0 tabular-nums">
                      {q.points} pts
                    </span>
                  </div>
                  <div className="space-y-2">
                    {q.options.map((opt, oi) => {
                      const selected = mcqSelections[q.id] === oi;
                      return (
                        <button
                          key={oi}
                          type="button"
                          disabled={Boolean(resultState)}
                          onClick={() =>
                            setMcqSelections((prev) => ({ ...prev, [q.id]: oi }))
                          }
                          className={`w-full min-h-[48px] flex items-center gap-3 px-4 py-2.5 text-left text-sm rounded-lg border transition-colors cursor-pointer disabled:cursor-default ${
                            selected
                              ? 'bg-[#EFF6FF] border-[#1D4ED8] text-[#0F172A] font-medium'
                              : 'bg-[#F8FAFC] border-slate-200 text-[#334155] hover:border-slate-300'
                          }`}
                        >
                          <span className="font-mono text-xs text-[#64748B] shrink-0">
                            {String.fromCharCode(65 + oi)}.
                          </span>
                          <span className="flex-1">{opt}</span>
                        </button>
                      );
                    })}
                  </div>
                  {g && (
                    <p
                      className={`mt-2.5 text-xs leading-relaxed ${
                        g.status === 'correct' ? 'text-[#059669]' : 'text-[#DC2626]'
                      }`}
                    >
                      <strong>
                        {g.status === 'correct' ? 'Correct' : 'Incorrect'} ({g.earnedPoints}/
                        {g.maxPoints}):
                      </strong>{' '}
                      {g.feedback}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* Short Answers */}
        {activeQuiz.shortAnswers.length > 0 && (
          <div className="space-y-6 pt-4 border-t border-slate-200">
            <h2 className="font-display text-lg font-semibold text-[#0F172A]">
              Short-Answer Questions
            </h2>
            {activeQuiz.shortAnswers.map((q, idx) => {
              const g = gradeById.get(q.id);
              return (
                <div key={q.id} className="space-y-2.5">
                  <div className="flex items-baseline justify-between gap-4">
                    <p className="text-[15px] font-medium text-[#0F172A]">
                      <span className="font-mono text-xs text-[#64748B] mr-2 tabular-nums">
                        {idx + 1}.
                      </span>
                      {q.prompt}
                    </p>
                    <span className="font-mono text-xs text-[#64748B] shrink-0 tabular-nums">
                      {q.points} pts
                    </span>
                  </div>
                  <textarea
                    rows={3}
                    maxLength={1500}
                    disabled={Boolean(resultState)}
                    value={shortInputs[q.id] || ''}
                    onChange={(e) =>
                      setShortInputs((prev) => ({ ...prev, [q.id]: e.target.value }))
                    }
                    placeholder="Write your concise answer here..."
                    className="w-full px-3.5 py-2.5 text-sm bg-[#F8FAFC] border border-slate-300 rounded-lg focus:outline-none focus:bg-white focus:border-[#1D4ED8] disabled:opacity-80"
                  />
                  {g && (
                    <div
                      className={`text-xs leading-relaxed p-3 rounded-lg border ${
                        g.status === 'correct'
                          ? 'bg-[#ECFDF5] border-[#059669]/30 text-[#065F46]'
                          : g.status === 'partial'
                            ? 'bg-[#FFFBEB] border-[#D97706]/30 text-[#92400E]'
                            : 'bg-[#FEF2F2] border-[#DC2626]/30 text-[#991B1B]'
                      }`}
                    >
                      <strong>
                        {g.status === 'correct'
                          ? 'Full Credit'
                          : g.status === 'partial'
                            ? 'Partial Credit'
                            : 'Needs Review'}{' '}
                        ({g.earnedPoints}/{g.maxPoints}):
                      </strong>{' '}
                      {g.feedback}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {errorMsg && (
          <div
            role="alert"
            className="flex items-start gap-2.5 p-3.5 rounded-lg bg-[#FEF2F2] border border-[#DC2626]/30 text-sm text-[#991B1B]"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-[#DC2626]" />
            <span>{errorMsg}</span>
          </div>
        )}

        {!resultState ? (
          <div className="pt-4 border-t border-slate-200 flex justify-end">
            <button
              type="button"
              disabled={submitting}
              onClick={() => void handleSubmit()}
              className="min-h-[46px] px-6 py-2.5 inline-flex items-center gap-2 text-sm font-medium text-white bg-[#1D4ED8] rounded-lg hover:bg-[#1E40AF] disabled:opacity-60 transition-colors cursor-pointer"
            >
              {submitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  {activeQuiz.isSelfPractice ? 'Grading Answers...' : 'Submitting...'}
                </>
              ) : activeQuiz.isSelfPractice ? (
                'Submit & Auto-Grade'
              ) : (
                'Submit to Teacher'
              )}
            </button>
          </div>
        ) : (
          <div className="pt-4 border-t border-slate-200 flex justify-end gap-3">
            <button
              type="button"
              onClick={resetQuiz}
              className="min-h-[42px] px-5 py-2 text-sm font-medium text-[#0F172A] bg-white border border-slate-300 rounded-lg hover:border-[#1D4ED8] cursor-pointer"
            >
              Done
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
