import { useState } from 'react';

interface PricingViewProps {
  onStartUsing: () => void;
}

export function PricingView({ onStartUsing }: PricingViewProps) {
  const [students, setStudents] = useState(30);
  const [assignmentsPerMonth, setAssignmentsPerMonth] = useState(8);
  const [questionsPerAssignment, setQuestionsPerAssignment] = useState(10);
  const [tier, setTier] = useState<'economy' | 'deep'>('economy');

  // Cost math based on transparent per-request estimate
  const costPerGen = tier === 'economy' ? 0.0005 : 0.0022;
  const costPerGrade = tier === 'economy' ? 0.0004 : 0.0016;
  const totalGenRuns = assignmentsPerMonth;
  const totalSubmissions = students * assignmentsPerMonth;
  const monthlyApiCost = totalGenRuns * costPerGen + totalSubmissions * costPerGrade;
  const manualGradingMinutes = totalSubmissions * questionsPerAssignment * 0.45;
  const hoursSaved = Math.round((manualGradingMinutes / 60) * 10) / 10;

  return (
    <div className="space-y-12">
      <div className="max-w-2xl">
        <p className="text-xs font-medium text-[#1D4ED8] mb-2">
          Transparent classroom economics
        </p>
        <h1 className="font-display text-3xl sm:text-4xl font-semibold text-[#0F172A] tracking-tight [text-wrap:balance]">
          Practical and affordable for every student and school
        </h1>
        <p className="mt-3 text-[15px] text-[#475569] leading-relaxed">
          QuillMark uses fast, lightweight AI models by default so generating a complete quiz or
          grading a short-answer response costs a fraction of a cent—not an expensive per-seat
          enterprise contract.
        </p>
      </div>

      {/* Cost Calculator */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-slate-200">
          <div>
            <h2 className="font-display text-xl sm:text-2xl font-semibold text-[#0F172A]">
              Monthly Usage Estimator
            </h2>
            <p className="mt-1 text-sm text-[#64748B]">
              Adjust class size and workload to see estimated model cost and grading time saved.
            </p>
          </div>
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg self-start">
            <button
              type="button"
              onClick={() => setTier('economy')}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                tier === 'economy'
                  ? 'bg-white text-[#0F172A] shadow-xs'
                  : 'text-[#475569] hover:text-[#0F172A]'
              }`}
            >
              Economy Mode
            </button>
            <button
              type="button"
              onClick={() => setTier('deep')}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                tier === 'deep'
                  ? 'bg-white text-[#0F172A] shadow-xs'
                  : 'text-[#475569] hover:text-[#0F172A]'
              }`}
            >
              Deep Reasoning
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 pt-6 items-center">
          <div className="lg:col-span-7 space-y-5">
            <div>
              <div className="flex justify-between text-xs mb-1.5">
                <label htmlFor="calc-students" className="font-medium text-[#475569]">
                  Students in class
                </label>
                <span className="font-mono font-medium text-[#0F172A] tabular-nums">
                  {students} students
                </span>
              </div>
              <input
                id="calc-students"
                type="range"
                min={1}
                max={200}
                value={students}
                onChange={(e) => setStudents(Number(e.target.value))}
                className="w-full accent-[#1D4ED8]"
              />
            </div>

            <div>
              <div className="flex justify-between text-xs mb-1.5">
                <label htmlFor="calc-assignments" className="font-medium text-[#475569]">
                  Assignments per month
                </label>
                <span className="font-mono font-medium text-[#0F172A] tabular-nums">
                  {assignmentsPerMonth} / month
                </span>
              </div>
              <input
                id="calc-assignments"
                type="range"
                min={1}
                max={30}
                value={assignmentsPerMonth}
                onChange={(e) => setAssignmentsPerMonth(Number(e.target.value))}
                className="w-full accent-[#1D4ED8]"
              />
            </div>

            <div>
              <div className="flex justify-between text-xs mb-1.5">
                <label htmlFor="calc-questions" className="font-medium text-[#475569]">
                  Average questions per assignment
                </label>
                <span className="font-mono font-medium text-[#0F172A] tabular-nums">
                  {questionsPerAssignment} questions
                </span>
              </div>
              <input
                id="calc-questions"
                type="range"
                min={4}
                max={25}
                value={questionsPerAssignment}
                onChange={(e) => setQuestionsPerAssignment(Number(e.target.value))}
                className="w-full accent-[#1D4ED8]"
              />
            </div>
          </div>

          <div className="lg:col-span-5 lg:pl-8 lg:border-l lg:border-slate-200 grid grid-cols-2 gap-6">
            <div>
              <p className="text-xs text-[#64748B]">Estimated AI cost</p>
              <p className="mt-1 font-mono text-3xl font-semibold text-[#0F172A] tabular-nums">
                ${monthlyApiCost.toFixed(2)}
              </p>
              <p className="mt-1 text-xs text-[#64748B]">per month total</p>
            </div>
            <div>
              <p className="text-xs text-[#64748B]">Grading time saved</p>
              <p className="mt-1 font-mono text-3xl font-semibold text-[#1D4ED8] tabular-nums">
                {hoursSaved}h
              </p>
              <p className="mt-1 text-xs text-[#64748B]">per month estimate</p>
            </div>
            <div className="col-span-2 pt-4 border-t border-slate-200 flex items-center justify-between text-xs text-[#475569]">
              <span>Submissions auto-graded</span>
              <span className="font-mono font-medium text-[#0F172A] tabular-nums">
                {totalSubmissions.toLocaleString()} / month
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* Plan Matrix */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col">
          <p className="text-xs text-[#64748B] mb-1">For individual learners</p>
          <h3 className="font-display text-xl font-semibold text-[#0F172A]">Student Free</h3>
          <p className="mt-3 font-mono text-3xl font-semibold text-[#0F172A] tabular-nums">
            $0 <span className="font-sans text-xs font-normal text-[#64748B]">/ month</span>
          </p>
          <ul className="mt-6 space-y-2.5 text-sm text-[#475569] flex-1">
            <li>Up to 30 solved or generated assignments/mo</li>
            <li>Text, PDF, and mobile camera worksheet input</li>
            <li>Study Mode with revealable explanations</li>
            <li>Offline app access after install</li>
          </ul>
          <button
            type="button"
            onClick={onStartUsing}
            className="mt-6 w-full min-h-[42px] px-4 py-2 text-sm font-medium text-[#0F172A] bg-white border border-slate-300 rounded-lg hover:border-[#1D4ED8] hover:text-[#1D4ED8] transition-colors cursor-pointer"
          >
            Start Free
          </button>
        </div>

        <div className="bg-white border border-[#1D4ED8] rounded-xl p-6 flex flex-col">
          <p className="text-xs text-[#1D4ED8] font-medium mb-1">For classroom educators</p>
          <h3 className="font-display text-xl font-semibold text-[#0F172A]">Teacher Classroom</h3>
          <p className="mt-3 font-mono text-3xl font-semibold text-[#0F172A] tabular-nums">
            $5 <span className="font-sans text-xs font-normal text-[#64748B]">/ month</span>
          </p>
          <ul className="mt-6 space-y-2.5 text-sm text-[#475569] flex-1">
            <li>Unlimited saved assignments & answer keys</li>
            <li>Share codes hiding answers from students</li>
            <li>AI short-answer grading against custom rubrics</li>
            <li>Print/PDF sheets and CSV gradebook exports</li>
          </ul>
          <button
            type="button"
            onClick={onStartUsing}
            className="mt-6 w-full min-h-[42px] px-4 py-2 text-sm font-medium text-white bg-[#1D4ED8] rounded-lg hover:bg-[#1E40AF] transition-colors cursor-pointer"
          >
            Try Workbench
          </button>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col">
          <p className="text-xs text-[#64748B] mb-1">For departments & tutoring centers</p>
          <h3 className="font-display text-xl font-semibold text-[#0F172A]">Pay-As-You-Go</h3>
          <p className="mt-3 font-mono text-3xl font-semibold text-[#0F172A] tabular-nums">
            ~$0.001 <span className="font-sans text-xs font-normal text-[#64748B]">/ run</span>
          </p>
          <ul className="mt-6 space-y-2.5 text-sm text-[#475569] flex-1">
            <li>Direct usage cost with zero per-seat markup</li>
            <li>Shared assignment banks across sections</li>
            <li>Switch between Economy and Deep Reasoning per task</li>
            <li>Full ownership of exported worksheets</li>
          </ul>
          <button
            type="button"
            onClick={onStartUsing}
            className="mt-6 w-full min-h-[42px] px-4 py-2 text-sm font-medium text-[#0F172A] bg-white border border-slate-300 rounded-lg hover:border-[#1D4ED8] hover:text-[#1D4ED8] transition-colors cursor-pointer"
          >
            Open Studio
          </button>
        </div>
      </section>
    </div>
  );
}
