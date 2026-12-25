import { useState, useMemo, useRef } from 'react';
import {
  ArrowRight,
  BookOpen,
  Check,
  CheckCircle2,
  ClipboardCopy,
  FileText,
  HardDrive,
  Printer,
  RotateCcw,
  Save,
  Table2,
  XCircle,
  AlertCircle,
  ExternalLink,
} from 'lucide-react';
import type { DriveStudyFile, Lesson, StudyLevel } from '../types';

const SUGGESTED_TOPICS: Array<{ label: string; level: StudyLevel }> = [
  { label: 'Binary search', level: 'Beginner' },
  { label: 'Bayes theorem', level: 'Exam-ready' },
  { label: 'Operating system deadlocks', level: 'Exam-ready' },
  { label: 'Cellular respiration', level: 'Beginner' },
  { label: 'Monetary policy and inflation', level: 'Beginner' },
];

const OPTION_LETTERS = ['A', 'B', 'C', 'D'] as const;

interface StudyWorkspaceProps {
  topicInput: string;
  onTopicInputChange: (value: string) => void;
  level: StudyLevel;
  onLevelChange: (level: StudyLevel) => void;
  lesson: Lesson | null;
  linkedDriveFile: DriveStudyFile | null;
  picks: Record<number, number>;
  onPickChange: (questionIndex: number, optionIndex: number) => void;
  checkedNotes: number[];
  onToggleNote: (index: number) => void;
  quizSubmitted: boolean;
  onSubmitQuiz: () => void;
  onRetakeQuiz: () => void;
  onGenerate: (overrideTopic?: string, overrideLevel?: StudyLevel) => void;
  isGenerating: boolean;
  generateError: string | null;
  onSaveToDrive: () => void;
  onUpdateDriveFile: () => void;
  onExportDocToDrive: () => void;
  isSavingDrive: boolean;
  driveFeedback: { type: 'success' | 'error'; message: string; link?: string } | null;
  onLogScoreToSheets: () => void;
  isLoggingSheet: boolean;
  sheetFeedback: { type: 'success' | 'error'; message: string; link?: string } | null;
  hasLoggedCurrentAttempt: boolean;
  onResetLesson: () => void;
}

export function StudyWorkspace({
  topicInput,
  onTopicInputChange,
  level,
  onLevelChange,
  lesson,
  linkedDriveFile,
  picks,
  onPickChange,
  checkedNotes,
  onToggleNote,
  quizSubmitted,
  onSubmitQuiz,
  onRetakeQuiz,
  onGenerate,
  isGenerating,
  generateError,
  onSaveToDrive,
  onUpdateDriveFile,
  onExportDocToDrive,
  isSavingDrive,
  driveFeedback,
  onLogScoreToSheets,
  isLoggingSheet,
  sheetFeedback,
  hasLoggedCurrentAttempt,
  onResetLesson,
}: StudyWorkspaceProps) {
  const [copiedNotes, setCopiedNotes] = useState(false);
  const resultsRef = useRef<HTMLDivElement>(null);

  const quiz = lesson?.quiz ?? [];
  const answeredCount = useMemo(
    () => quiz.reduce((count, _q, idx) => (picks[idx] !== undefined ? count + 1 : count), 0),
    [quiz, picks],
  );
  const allAnswered = quiz.length > 0 && answeredCount === quiz.length;

  const wrongQuestions = useMemo(
    () => (quizSubmitted ? quiz.filter((q, idx) => picks[idx] !== q.answer) : []),
    [quizSubmitted, quiz, picks],
  );

  const correctCount = quiz.length - wrongQuestions.length;
  const accuracy = quiz.length > 0 ? Math.round((correctCount / quiz.length) * 100) : 0;

  const weakSubtopics = useMemo(() => {
    const seen = new Set<string>();
    const list: string[] = [];
    for (const q of wrongQuestions) {
      const normalized = q.subtopic.trim();
      if (normalized && !seen.has(normalized.toLowerCase())) {
        seen.add(normalized.toLowerCase());
        list.push(normalized);
      }
    }
    return list;
  }, [wrongQuestions]);

  const explanationParagraphs = useMemo(() => {
    if (!lesson?.explanation) return [];
    return lesson.explanation
      .split(/\n{2,}/)
      .map((p) => p.trim())
      .filter(Boolean);
  }, [lesson?.explanation]);

  async function handleCopyNotes() {
    if (!lesson) return;
    const text = [
      `${lesson.topic} (${lesson.level}) — Revision Notes`,
      '',
      ...lesson.notes.map((n, i) => `${i + 1}. ${n}`),
    ].join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopiedNotes(true);
      window.setTimeout(() => setCopiedNotes(false), 2000);
    } catch {
      setCopiedNotes(false);
    }
  }

  function handleFormSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!topicInput.trim() || isGenerating) return;
    onGenerate();
  }

  function handleQuizSubmitClick() {
    if (!allAnswered) return;
    onSubmitQuiz();
    window.setTimeout(() => {
      resultsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }, 60);
  }

  const masteryLabel =
    accuracy >= 80 ? 'Strong understanding' : accuracy >= 60 ? 'Good progress' : 'Needs focused review';

  return (
    <div className="space-y-8">
      <section aria-label="Create a study lesson" className="no-print">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 shadow-sm">
          <div className="flex flex-col gap-1 mb-4">
            <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-slate-900 dark:text-slate-50">
              What are you studying today?
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Generate a focused explanation, one worked example, revision notes, and a 5-question quiz.
            </p>
          </div>

          <form onSubmit={handleFormSubmit} className="flex flex-col md:flex-row gap-3">
            <div className="flex-1 min-w-0">
              <label htmlFor="study-topic-input" className="sr-only">
                Study topic
              </label>
              <input
                id="study-topic-input"
                type="text"
                maxLength={160}
                value={topicInput}
                onChange={(e) => onTopicInputChange(e.target.value)}
                placeholder="Enter a topic, e.g. Binary search, Mitosis, Keynesian multiplier"
                disabled={isGenerating}
                className="w-full min-h-[44px] rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-4 py-2.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-500 dark:placeholder:text-slate-500 focus:border-blue-600 dark:focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-600/20 disabled:opacity-60"
              />
            </div>

            <div
              role="group"
              aria-label="Study level"
              className="inline-flex min-h-[44px] p-1 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shrink-0"
            >
              {(['Beginner', 'Exam-ready'] as StudyLevel[]).map((opt) => {
                const active = level === opt;
                return (
                  <button
                    key={opt}
                    type="button"
                    aria-pressed={active}
                    onClick={() => onLevelChange(opt)}
                    disabled={isGenerating}
                    className={`flex-1 md:flex-none px-3.5 py-1.5 rounded-md text-sm font-medium whitespace-nowrap shrink-0 transition-colors focus-visible:outline-2 focus-visible:outline-blue-600 disabled:opacity-60 ${
                      active
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-50 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                    }`}
                  >
                    {opt}
                  </button>
                );
              })}
            </div>

            <button
              type="submit"
              disabled={isGenerating || topicInput.trim().length < 2}
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-blue-600 hover:bg-blue-700 px-5 py-2.5 text-sm font-medium text-white transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 whitespace-nowrap shrink-0 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <span>{isGenerating ? 'Creating lesson...' : 'Create lesson'}</span>
              {!isGenerating && <ArrowRight className="h-4 w-4" aria-hidden="true" />}
            </button>
          </form>

          {!lesson && !isGenerating && (
            <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2 text-xs text-slate-600 dark:text-slate-400">
              <span>Try a topic:</span>
              {SUGGESTED_TOPICS.map((item) => (
                <button
                  key={item.label}
                  type="button"
                  onClick={() => {
                    onTopicInputChange(item.label);
                    onLevelChange(item.level);
                    onGenerate(item.label, item.level);
                  }}
                  className="font-medium text-blue-700 hover:text-blue-800 dark:text-blue-400 dark:hover:text-blue-300 underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-blue-600 rounded whitespace-nowrap"
                >
                  {item.label}
                </button>
              ))}
            </div>
          )}
        </div>
      </section>

      {generateError && !isGenerating && (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
        >
          <div className="flex items-start gap-3">
            <AlertCircle className="h-5 w-5 text-rose-700 dark:text-rose-400 shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <h2 className="text-sm font-semibold text-rose-900 dark:text-rose-100">
                Could not generate your lesson
              </h2>
              <p className="mt-0.5 text-sm text-rose-800 dark:text-rose-200">{generateError}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onGenerate()}
            className="min-h-[40px] rounded-lg border border-rose-300 dark:border-rose-800 bg-white dark:bg-slate-900 px-4 py-2 text-sm font-medium text-rose-800 dark:text-rose-200 hover:bg-rose-100 dark:hover:bg-rose-950/60 transition-colors whitespace-nowrap shrink-0"
          >
            Try again
          </button>
        </div>
      )}

      {isGenerating && (
        <section aria-label="Generating lesson" aria-busy="true" className="space-y-6">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4 animate-pulse">
            <div className="h-4 w-36 rounded bg-slate-200 dark:bg-slate-800" />
            <div className="h-8 w-2/3 rounded bg-slate-200 dark:bg-slate-800" />
            <div className="space-y-2.5 pt-2">
              <div className="h-4 w-full rounded bg-slate-200 dark:bg-slate-800" />
              <div className="h-4 w-11/12 rounded bg-slate-200 dark:bg-slate-800" />
              <div className="h-4 w-4/5 rounded bg-slate-200 dark:bg-slate-800" />
            </div>
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-3 animate-pulse">
              <div className="h-5 w-40 rounded bg-slate-200 dark:bg-slate-800" />
              <div className="h-24 w-full rounded bg-slate-200 dark:bg-slate-800" />
            </div>
            <div className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-3 animate-pulse">
              <div className="h-5 w-32 rounded bg-slate-200 dark:bg-slate-800" />
              <div className="h-4 w-full rounded bg-slate-200 dark:bg-slate-800" />
              <div className="h-4 w-5/6 rounded bg-slate-200 dark:bg-slate-800" />
              <div className="h-4 w-11/12 rounded bg-slate-200 dark:bg-slate-800" />
              <div className="h-4 w-4/6 rounded bg-slate-200 dark:bg-slate-800" />
            </div>
          </div>
        </section>
      )}

      {!lesson && !isGenerating && !generateError && (
        <section className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Step 1</p>
            <h2 className="mt-1.5 text-base font-semibold text-slate-900 dark:text-slate-100">
              Clear explanation and example
            </h2>
            <p className="mt-1.5 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
              Read concise paragraphs tuned to your chosen depth alongside one concrete worked walkthrough.
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Step 2</p>
            <h2 className="mt-1.5 text-base font-semibold text-slate-900 dark:text-slate-100">
              Interactive revision notes
            </h2>
            <p className="mt-1.5 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
              Check off 4 to 6 high-yield takeaways as you review them, copy them, or save them to Google Drive.
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Step 3</p>
            <h2 className="mt-1.5 text-base font-semibold text-slate-900 dark:text-slate-100">
              Quiz and weak-topic feedback
            </h2>
            <p className="mt-1.5 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
              Answer all 5 MCQs to unlock reasons, weak topics to revise, and one-click logging to Google Sheets.
            </p>
          </div>
        </section>
      )}

      {lesson && !isGenerating && (
        <div className="space-y-8">
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-6">
            <div className="space-y-2 min-w-0">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-medium text-slate-600 dark:text-slate-400">
                <span>{lesson.level}</span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">{lesson.notes.length} revision notes</span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">{lesson.quiz.length} quiz questions</span>
                {linkedDriveFile && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-emerald-700 dark:text-emerald-400">Saved in Drive</span>
                  </>
                )}
              </div>
              <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight text-slate-900 dark:text-slate-50">
                {lesson.topic}
              </h2>
              <p className="max-w-2xl text-sm sm:text-base text-slate-600 dark:text-slate-400">
                {lesson.summary}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 no-print shrink-0">
              {linkedDriveFile ? (
                <button
                  type="button"
                  onClick={onUpdateDriveFile}
                  disabled={isSavingDrive}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-sm font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap disabled:opacity-50"
                >
                  <Save className="h-4 w-4" aria-hidden="true" />
                  <span>{isSavingDrive ? 'Saving...' : 'Update in Drive'}</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onSaveToDrive}
                  disabled={isSavingDrive}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-sm font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap disabled:opacity-50"
                >
                  <HardDrive className="h-4 w-4" aria-hidden="true" />
                  <span>{isSavingDrive ? 'Saving...' : 'Save to Drive'}</span>
                </button>
              )}

              <button
                type="button"
                onClick={onExportDocToDrive}
                disabled={isSavingDrive}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-sm font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap disabled:opacity-50"
              >
                <FileText className="h-4 w-4" aria-hidden="true" />
                <span>Export Doc</span>
              </button>

              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-sm font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
              >
                <Printer className="h-4 w-4" aria-hidden="true" />
                <span>Print</span>
              </button>

              <button
                type="button"
                onClick={onResetLesson}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 dark:text-slate-400 dark:hover:text-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
              >
                New topic
              </button>
            </div>
          </div>

          {driveFeedback && (
            <div
              role={driveFeedback.type === 'error' ? 'alert' : 'status'}
              className={`no-print rounded-lg border px-4 py-3 text-sm flex flex-wrap items-center justify-between gap-2 ${
                driveFeedback.type === 'success'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-200'
                  : 'border-rose-200 bg-rose-50 text-rose-900 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200'
              }`}
            >
              <span className="flex items-center gap-2">
                {driveFeedback.type === 'success' ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                ) : (
                  <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                )}
                {driveFeedback.message}
              </span>
              {driveFeedback.link && (
                <a
                  href={driveFeedback.link}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-medium underline underline-offset-4 hover:opacity-80"
                >
                  Open in Drive
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                </a>
              )}
            </div>
          )}

          <nav aria-label="Lesson sections" className="no-print flex items-center gap-5 text-sm font-medium text-slate-600 dark:text-slate-400">
            <a href="#section-explanation" className="hover:text-blue-700 dark:hover:text-blue-400 transition-colors">
              01. Explanation
            </a>
            <a href="#section-notes" className="hover:text-blue-700 dark:hover:text-blue-400 transition-colors">
              02. Revision Notes
            </a>
            <a href="#section-quiz" className="hover:text-blue-700 dark:hover:text-blue-400 transition-colors">
              03. Quiz ({answeredCount}/{quiz.length})
            </a>
          </nav>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            <section
              id="section-explanation"
              aria-labelledby="explanation-heading"
              className="lg:col-span-7 space-y-6"
            >
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-7">
                <div className="flex items-center gap-2 text-slate-900 dark:text-slate-50 mb-4">
                  <BookOpen className="h-4.5 w-4.5 text-blue-600 dark:text-blue-400" aria-hidden="true" />
                  <h3 id="explanation-heading" className="text-lg font-semibold tracking-tight">
                    Explanation
                  </h3>
                </div>
                <div className="space-y-4 text-[15px] leading-[1.7] text-slate-700 dark:text-slate-300 max-w-[68ch]">
                  {explanationParagraphs.map((paragraph, idx) => (
                    <p key={idx}>{paragraph}</p>
                  ))}
                </div>

                <div className="mt-7 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/70 p-5">
                  <p className="text-xs font-medium text-blue-700 dark:text-blue-400">
                    Worked example
                  </p>
                  <h4 className="mt-1 text-base font-semibold text-slate-900 dark:text-slate-100">
                    {lesson.exampleTitle}
                  </h4>
                  <pre className="mt-3 whitespace-pre-wrap break-words font-[family-name:var(--font-mono)] text-[13px] leading-relaxed text-slate-800 dark:text-slate-200">
                    {lesson.example}
                  </pre>
                </div>
              </div>
            </section>

            <section
              id="section-notes"
              aria-labelledby="notes-heading"
              className="lg:col-span-5 lg:sticky lg:top-24"
            >
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
                <div className="flex items-start justify-between gap-3 mb-4">
                  <div>
                    <h3 id="notes-heading" className="text-lg font-semibold tracking-tight text-slate-900 dark:text-slate-50">
                      Revision notes
                    </h3>
                    <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400 tabular-nums">
                      {checkedNotes.length} of {lesson.notes.length} reviewed
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleCopyNotes}
                    className="no-print inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
                  >
                    {copiedNotes ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                        Copied
                      </>
                    ) : (
                      <>
                        <ClipboardCopy className="h-3.5 w-3.5" aria-hidden="true" />
                        Copy notes
                      </>
                    )}
                  </button>
                </div>

                <ul className="divide-y divide-slate-200 dark:divide-slate-800">
                  {lesson.notes.map((note, idx) => {
                    const isChecked = checkedNotes.includes(idx);
                    return (
                      <li key={idx}>
                        <label className="flex items-start gap-3 py-3 cursor-pointer select-none group">
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() => onToggleNote(idx)}
                            className="mt-1 h-4 w-4 rounded border-slate-300 dark:border-slate-600 text-blue-600 focus:ring-blue-600 accent-blue-600 shrink-0"
                          />
                          <span
                            className={`text-sm leading-relaxed transition-colors ${
                              isChecked
                                ? 'line-through text-slate-500 dark:text-slate-500'
                                : 'text-slate-800 dark:text-slate-200 group-hover:text-slate-950 dark:group-hover:text-white'
                            }`}
                          >
                            {note}
                          </span>
                        </label>
                      </li>
                    );
                  })}
                </ul>
              </div>
            </section>
          </div>

          <section
            id="section-quiz"
            aria-labelledby="quiz-heading"
            className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-8"
          >
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-5 mb-6">
              <div>
                <h3 id="quiz-heading" className="text-xl font-semibold tracking-tight text-slate-900 dark:text-slate-50">
                  Quick knowledge check
                </h3>
                <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
                  Select one option for each question. Submit unlocks once all 5 questions are answered.
                </p>
              </div>
              <div className="flex items-center gap-3 shrink-0">
                <span className="text-sm font-medium text-slate-700 dark:text-slate-300 tabular-nums whitespace-nowrap">
                  {answeredCount} / {quiz.length} answered
                </span>
                <div
                  className="w-24 h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden"
                  aria-hidden="true"
                >
                  <div
                    className="h-full bg-blue-600 dark:bg-blue-400 transition-transform duration-200 origin-left"
                    style={{ transform: `scaleX(${quiz.length ? answeredCount / quiz.length : 0})` }}
                  />
                </div>
              </div>
            </div>

            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {quiz.map((q, qIdx) => {
                const picked = picks[qIdx];
                const isCorrect = quizSubmitted && picked === q.answer;
                const isWrong = quizSubmitted && picked !== undefined && picked !== q.answer;

                return (
                  <fieldset
                    key={qIdx}
                    disabled={quizSubmitted}
                    className="py-6 first:pt-0 last:pb-2"
                  >
                    <legend className="w-full text-base font-semibold leading-snug text-slate-900 dark:text-slate-50 mb-1.5">
                      <span className="tabular-nums text-slate-500 dark:text-slate-400 mr-2">
                        {qIdx + 1}.
                      </span>
                      {q.question}
                    </legend>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mb-3.5">
                      Subtopic: {q.subtopic}
                    </p>

                    <div className="grid grid-cols-1 gap-2">
                      {q.options.map((opt, optIdx) => {
                        const selected = picked === optIdx;
                        const isRightOption = quizSubmitted && optIdx === q.answer;
                        const isWrongSelected = quizSubmitted && selected && optIdx !== q.answer;

                        let optionClasses =
                          'border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 text-slate-800 dark:text-slate-200 hover:border-slate-300 dark:hover:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800/70';

                        if (!quizSubmitted && selected) {
                          optionClasses =
                            'border-blue-600 dark:border-blue-400 bg-blue-50/80 dark:bg-blue-950/40 text-slate-900 dark:text-slate-50';
                        } else if (isRightOption) {
                          optionClasses =
                            'border-emerald-600 dark:border-emerald-500 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-950 dark:text-emerald-100';
                        } else if (isWrongSelected) {
                          optionClasses =
                            'border-rose-600 dark:border-rose-500 bg-rose-50 dark:bg-rose-950/40 text-rose-950 dark:text-rose-100';
                        }

                        return (
                          <label
                            key={optIdx}
                            className={`flex items-start gap-3 min-h-[44px] rounded-lg border px-4 py-3 text-sm transition-colors ${
                              quizSubmitted ? 'cursor-default' : 'cursor-pointer'
                            } ${optionClasses}`}
                          >
                            <input
                              type="radio"
                              name={`quiz-q-${qIdx}`}
                              value={optIdx}
                              checked={selected}
                              onChange={() => onPickChange(qIdx, optIdx)}
                              className="mt-0.5 h-4 w-4 accent-blue-600 shrink-0"
                            />
                            <span className="font-[family-name:var(--font-mono)] text-xs font-semibold text-slate-500 dark:text-slate-400 mt-0.5 shrink-0">
                              {OPTION_LETTERS[optIdx]}.
                            </span>
                            <span className="flex-1 leading-relaxed">{opt}</span>
                            {isRightOption && (
                              <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 dark:text-emerald-300 shrink-0 whitespace-nowrap">
                                <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                                Correct
                              </span>
                            )}
                            {isWrongSelected && (
                              <span className="inline-flex items-center gap-1 text-xs font-semibold text-rose-700 dark:text-rose-300 shrink-0 whitespace-nowrap">
                                <XCircle className="h-4 w-4" aria-hidden="true" />
                                Your pick
                              </span>
                            )}
                          </label>
                        );
                      })}
                    </div>

                    {quizSubmitted && (
                      <div
                        className={`mt-3 rounded-lg border px-4 py-3 text-sm leading-relaxed ${
                          isCorrect
                            ? 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/60 dark:bg-emerald-950/30 text-emerald-900 dark:text-emerald-100'
                            : 'border-rose-200 dark:border-rose-900/60 bg-rose-50/60 dark:bg-rose-950/30 text-rose-900 dark:text-rose-100'
                        }`}
                      >
                        <p className="font-semibold">
                          {isCorrect
                            ? 'Correct.'
                            : isWrong
                            ? `Correct answer: ${OPTION_LETTERS[q.answer]}. ${q.options[q.answer]}`
                            : `Answer: ${OPTION_LETTERS[q.answer]}. ${q.options[q.answer]}`}
                        </p>
                        <p className="mt-1 text-slate-700 dark:text-slate-300">{q.reason}</p>
                      </div>
                    )}
                  </fieldset>
                );
              })}
            </div>

            {!quizSubmitted ? (
              <div className="mt-6 pt-5 border-t border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4 no-print">
                <p className="text-sm text-slate-600 dark:text-slate-400">
                  {allAnswered
                    ? 'All questions answered. Ready to check your score.'
                    : `Answer ${quiz.length - answeredCount} more ${
                        quiz.length - answeredCount === 1 ? 'question' : 'questions'
                      } to submit.`}
                </p>
                <button
                  type="button"
                  onClick={handleQuizSubmitClick}
                  disabled={!allAnswered}
                  className="min-h-[44px] rounded-lg bg-blue-600 hover:bg-blue-700 px-6 py-2.5 text-sm font-medium text-white transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 whitespace-nowrap shrink-0 disabled:opacity-45 disabled:cursor-not-allowed"
                >
                  Submit quiz
                </button>
              </div>
            ) : (
              <div
                ref={resultsRef}
                role="status"
                className="mt-6 pt-6 border-t border-slate-200 dark:border-slate-800 space-y-5"
              >
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-5">
                  <div>
                    <p className="text-xs font-medium text-slate-600 dark:text-slate-400">
                      Quiz result · {masteryLabel}
                    </p>
                    <p className="mt-1 text-3xl font-semibold tracking-tight text-slate-900 dark:text-slate-50 tabular-nums">
                      {correctCount} / {quiz.length}
                      <span className="ml-2.5 text-lg font-medium text-slate-500 dark:text-slate-400">
                        ({accuracy}%)
                      </span>
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5 no-print">
                    <button
                      type="button"
                      onClick={onLogScoreToSheets}
                      disabled={isLoggingSheet || hasLoggedCurrentAttempt}
                      className="inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-blue-600 hover:bg-blue-700 px-4 py-2 text-sm font-medium text-white transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 whitespace-nowrap disabled:opacity-55 disabled:cursor-not-allowed"
                    >
                      <Table2 className="h-4 w-4" aria-hidden="true" />
                      <span>
                        {isLoggingSheet
                          ? 'Logging to Sheets...'
                          : hasLoggedCurrentAttempt
                          ? 'Logged to Sheets'
                          : 'Log score to Sheets'}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={onRetakeQuiz}
                      className="inline-flex min-h-[42px] items-center gap-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-4 py-2 text-sm font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
                    >
                      <RotateCcw className="h-4 w-4" aria-hidden="true" />
                      <span>Retake quiz</span>
                    </button>
                  </div>
                </div>

                {sheetFeedback && (
                  <div
                    role={sheetFeedback.type === 'error' ? 'alert' : 'status'}
                    className={`no-print rounded-lg border px-4 py-3 text-sm flex flex-wrap items-center justify-between gap-2 ${
                      sheetFeedback.type === 'success'
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-200'
                        : 'border-rose-200 bg-rose-50 text-rose-900 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200'
                    }`}
                  >
                    <span className="flex items-center gap-2">
                      {sheetFeedback.type === 'success' ? (
                        <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                      ) : (
                        <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                      )}
                      {sheetFeedback.message}
                    </span>
                    {sheetFeedback.link && (
                      <a
                        href={sheetFeedback.link}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 font-medium underline underline-offset-4 hover:opacity-80"
                      >
                        Open Sheet
                        <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                      </a>
                    )}
                  </div>
                )}

                <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-4 sm:p-5">
                  <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {weakSubtopics.length > 0 ? 'Topics to revise next' : 'All subtopics mastered'}
                  </h4>
                  {weakSubtopics.length > 0 ? (
                    <div className="mt-3 flex flex-wrap items-center gap-2.5">
                      {weakSubtopics.map((subtopic) => (
                        <button
                          key={subtopic}
                          type="button"
                          onClick={() => {
                            const nextTopic = `${subtopic} (${lesson.topic})`;
                            onTopicInputChange(nextTopic);
                            onGenerate(nextTopic, level);
                          }}
                          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-1.5 text-sm font-medium text-slate-800 dark:text-slate-200 hover:border-blue-600 dark:hover:border-blue-400 hover:text-blue-700 dark:hover:text-blue-300 transition-colors"
                        >
                          <span>Revise: {subtopic}</span>
                          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      ))}
                    </div>
                  ) : (
                    <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
                      You answered every question correctly. Try switching to Exam-ready level or move on to a new topic.
                    </p>
                  )}
                </div>
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
