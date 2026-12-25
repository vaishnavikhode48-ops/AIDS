import { useState, useEffect, useMemo, useCallback } from 'react';
import {
  AlertCircle,
  ArrowRight,
  ExternalLink,
  Link2,
  Plus,
  RefreshCw,
  Search,
  Table2,
  Trash2,
} from 'lucide-react';
import {
  createStudyLogSheet,
  extractSpreadsheetId,
  findStudyLogSheet,
  getSpreadsheetMetadata,
  readQuizRows,
} from '../lib/googleSheets';
import { WorkspaceAuthError } from '../lib/auth';
import type { SheetMetadata, SheetQuizRow, StudyLevel } from '../types';

interface ProgressViewProps {
  accessToken: string;
  sheetMeta: SheetMetadata | null;
  onSheetMetaChange: (meta: SheetMetadata | null) => void;
  refreshSignal: number;
  onRequestClearRows: (meta: SheetMetadata, rowCount: number, onCleared: () => void) => void;
  onRequireReauth: (message: string) => void;
  onStudyTopic: (topic: string, level: StudyLevel) => void;
}

export function ProgressView({
  accessToken,
  sheetMeta,
  onSheetMetaChange,
  refreshSignal,
  onRequestClearRows,
  onRequireReauth,
  onStudyTopic,
}: ProgressViewProps) {
  const [rows, setRows] = useState<SheetQuizRow[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isCreating, setIsCreating] = useState(false);
  const [isLinking, setIsLinking] = useState(false);
  const [showLinkInput, setShowLinkInput] = useState(false);
  const [linkValue, setLinkValue] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [levelFilter, setLevelFilter] = useState<'All' | StudyLevel>('All');

  const loadSheetData = useCallback(
    async (explicitMeta?: SheetMetadata | null) => {
      setIsLoading(true);
      setError(null);
      try {
        let activeMeta = explicitMeta ?? sheetMeta;
        if (!activeMeta) {
          const savedId = localStorage.getItem('studymate_sheet_id');
          if (savedId) {
            try {
              activeMeta = await getSpreadsheetMetadata(accessToken, savedId);
            } catch (err) {
              if (err instanceof WorkspaceAuthError) throw err;
              localStorage.removeItem('studymate_sheet_id');
              activeMeta = null;
            }
          }
        }
        if (!activeMeta) {
          activeMeta = await findStudyLogSheet(accessToken);
        }
        if (activeMeta) {
          onSheetMetaChange(activeMeta);
          localStorage.setItem('studymate_sheet_id', activeMeta.spreadsheetId);
          const loadedRows = await readQuizRows(accessToken, activeMeta);
          setRows(loadedRows);
        } else {
          setRows([]);
        }
      } catch (err) {
        if (err instanceof WorkspaceAuthError) {
          onRequireReauth(err.message);
          return;
        }
        setError(err instanceof Error ? err.message : 'Could not load quiz progress from Google Sheets.');
      } finally {
        setIsLoading(false);
      }
    },
    [accessToken, sheetMeta, onSheetMetaChange, onRequireReauth],
  );

  useEffect(() => {
    loadSheetData();
  }, [refreshSignal]); // eslint-disable-line react-hooks/exhaustive-deps

  async function handleCreateSheet() {
    setIsCreating(true);
    setError(null);
    try {
      const created = await createStudyLogSheet(accessToken);
      onSheetMetaChange(created);
      localStorage.setItem('studymate_sheet_id', created.spreadsheetId);
      setRows([]);
      setShowLinkInput(false);
    } catch (err) {
      if (err instanceof WorkspaceAuthError) {
        onRequireReauth(err.message);
        return;
      }
      setError(err instanceof Error ? err.message : 'Could not create the Quiz Log spreadsheet.');
    } finally {
      setIsCreating(false);
    }
  }

  async function handleLinkSheet(e: React.FormEvent) {
    e.preventDefault();
    const id = extractSpreadsheetId(linkValue);
    if (!id) {
      setError('Paste a valid Google Sheets URL or spreadsheet ID.');
      return;
    }
    setIsLinking(true);
    setError(null);
    try {
      const meta = await getSpreadsheetMetadata(accessToken, id);
      onSheetMetaChange(meta);
      localStorage.setItem('studymate_sheet_id', meta.spreadsheetId);
      const loadedRows = await readQuizRows(accessToken, meta);
      setRows(loadedRows);
      setShowLinkInput(false);
      setLinkValue('');
    } catch (err) {
      if (err instanceof WorkspaceAuthError) {
        onRequireReauth(err.message);
        return;
      }
      setError(err instanceof Error ? err.message : 'Could not link that Google Sheet.');
    } finally {
      setIsLinking(false);
    }
  }

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((row) => {
      if (levelFilter !== 'All' && row.level !== levelFilter) return false;
      if (!q) return true;
      return (
        row.topic.toLowerCase().includes(q) ||
        row.weakSubtopics.some((s) => s.toLowerCase().includes(q))
      );
    });
  }, [rows, search, levelFilter]);

  const stats = useMemo(() => {
    if (rows.length === 0) {
      return { total: 0, average: 0, best: 0, weakList: [] as Array<{ label: string; count: number }> };
    }
    const sum = rows.reduce((acc, r) => acc + r.percentage, 0);
    const best = Math.max(...rows.map((r) => r.percentage));
    const counts = new Map<string, number>();
    for (const r of rows) {
      for (const s of r.weakSubtopics) {
        counts.set(s, (counts.get(s) ?? 0) + 1);
      }
    }
    const weakList = [...counts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([label, count]) => ({ label, count }));
    return {
      total: rows.length,
      average: Math.round(sum / rows.length),
      best,
      weakList,
    };
  }, [rows]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-5">
        <div>
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-slate-900 dark:text-slate-50">
            Quiz progress
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            {sheetMeta
              ? `Synced with ${sheetMeta.title} · Tab: ${sheetMeta.sheetName}`
              : 'Connect a Google Sheet to log quiz scores and track weak topics over time.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {sheetMeta && (
            <>
              <a
                href={sheetMeta.spreadsheetUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-sm font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
              >
                <ExternalLink className="h-4 w-4" aria-hidden="true" />
                <span>Open Sheet</span>
              </a>
              <button
                type="button"
                onClick={() => setShowLinkInput((prev) => !prev)}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-sm font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
              >
                <Link2 className="h-4 w-4" aria-hidden="true" />
                <span>Change Sheet</span>
              </button>
              <button
                type="button"
                onClick={() => loadSheetData(sheetMeta)}
                disabled={isLoading}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-sm font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap disabled:opacity-50"
              >
                <RefreshCw className={`h-4 w-4 ${isLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
                <span>Refresh</span>
              </button>
            </>
          )}
        </div>
      </div>

      {showLinkInput && (
        <form
          onSubmit={handleLinkSheet}
          className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-col sm:flex-row gap-3"
        >
          <label htmlFor="sheet-link-input" className="sr-only">
            Google Sheets URL or spreadsheet ID
          </label>
          <input
            id="sheet-link-input"
            type="text"
            value={linkValue}
            onChange={(e) => setLinkValue(e.target.value)}
            placeholder="Paste Google Sheets URL or spreadsheet ID"
            className="flex-1 min-h-[42px] rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3.5 py-2 text-sm text-slate-900 dark:text-slate-100 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
          />
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="submit"
              disabled={isLinking || !linkValue.trim()}
              className="min-h-[42px] rounded-lg bg-blue-600 hover:bg-blue-700 px-4 py-2 text-sm font-medium text-white transition-colors whitespace-nowrap disabled:opacity-50"
            >
              {isLinking ? 'Linking...' : 'Link Sheet'}
            </button>
            <button
              type="button"
              onClick={() => {
                setShowLinkInput(false);
                setLinkValue('');
              }}
              className="min-h-[42px] rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <span className="flex items-start gap-2.5 text-sm text-rose-800 dark:text-rose-200">
            <AlertCircle className="h-5 w-5 shrink-0 mt-0.5" aria-hidden="true" />
            {error}
          </span>
          <button
            type="button"
            onClick={() => loadSheetData()}
            className="min-h-[38px] rounded-lg border border-rose-300 dark:border-rose-800 bg-white dark:bg-slate-900 px-3.5 py-1.5 text-sm font-medium text-rose-800 dark:text-rose-200 hover:bg-rose-100 dark:hover:bg-rose-950/60 transition-colors whitespace-nowrap shrink-0"
          >
            Retry
          </button>
        </div>
      )}

      {isLoading && (
        <div className="space-y-6 animate-pulse">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 h-24" />
            ))}
          </div>
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 h-56" />
        </div>
      )}

      {!isLoading && !sheetMeta && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center">
          <Table2 className="h-8 w-8 text-slate-400 mx-auto" aria-hidden="true" />
          <h2 className="mt-3 text-lg font-semibold text-slate-900 dark:text-slate-100">
            Set up your Google Sheets quiz log
          </h2>
          <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400 max-w-md mx-auto">
            Create a new StudyMate AI Quiz Log spreadsheet automatically in your Google Drive, or link an existing spreadsheet.
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={handleCreateSheet}
              disabled={isCreating}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-blue-600 hover:bg-blue-700 px-5 py-2 text-sm font-medium text-white transition-colors disabled:opacity-50"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>{isCreating ? 'Creating Sheet...' : 'Create Quiz Log Sheet'}</span>
            </button>
            <button
              type="button"
              onClick={() => setShowLinkInput(true)}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-5 py-2 text-sm font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              <Link2 className="h-4 w-4" aria-hidden="true" />
              <span>Link existing Sheet</span>
            </button>
          </div>
        </div>
      )}

      {!isLoading && sheetMeta && (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
              <p className="text-xs font-medium text-slate-600 dark:text-slate-400">Quizzes logged</p>
              <p className="mt-2 text-3xl font-semibold tracking-tight text-slate-900 dark:text-slate-50 tabular-nums">
                {stats.total}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
              <p className="text-xs font-medium text-slate-600 dark:text-slate-400">Average accuracy</p>
              <p className="mt-2 text-3xl font-semibold tracking-tight text-slate-900 dark:text-slate-50 tabular-nums">
                {stats.total > 0 ? `${stats.average}%` : '—'}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
              <p className="text-xs font-medium text-slate-600 dark:text-slate-400">Best score</p>
              <p className="mt-2 text-3xl font-semibold tracking-tight text-slate-900 dark:text-slate-50 tabular-nums">
                {stats.total > 0 ? `${stats.best}%` : '—'}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
              <p className="text-xs font-medium text-slate-600 dark:text-slate-400">Weak topics tracked</p>
              <p className="mt-2 text-3xl font-semibold tracking-tight text-slate-900 dark:text-slate-50 tabular-nums">
                {stats.weakList.length}
              </p>
            </div>
          </div>

          {stats.weakList.length > 0 && (
            <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6">
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-50">
                Most missed subtopics
              </h2>
              <p className="mt-0.5 text-sm text-slate-600 dark:text-slate-400">
                Pick any subtopic below to start a focused revision lesson.
              </p>
              <div className="mt-4 flex flex-wrap gap-2.5">
                {stats.weakList.map((item) => (
                  <button
                    key={item.label}
                    type="button"
                    onClick={() => onStudyTopic(item.label, 'Beginner')}
                    className="inline-flex min-h-[38px] items-center gap-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3.5 py-1.5 text-sm font-medium text-slate-800 dark:text-slate-200 hover:border-blue-600 dark:hover:border-blue-400 hover:text-blue-700 dark:hover:text-blue-300 transition-colors"
                  >
                    <span>{item.label}</span>
                    <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                      ({item.count}×)
                    </span>
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                ))}
              </div>
            </section>
          )}

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3 flex-1">
              <div className="relative flex-1 min-w-[200px] max-w-sm">
                <Search
                  className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <label htmlFor="progress-search" className="sr-only">
                  Search logged quizzes
                </label>
                <input
                  id="progress-search"
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Filter by topic or subtopic..."
                  className="w-full min-h-[40px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 pl-10 pr-4 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-500 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                />
              </div>

              <div
                role="group"
                aria-label="Filter by level"
                className="inline-flex min-h-[40px] p-1 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
              >
                {(['All', 'Beginner', 'Exam-ready'] as const).map((opt) => (
                  <button
                    key={opt}
                    type="button"
                    aria-pressed={levelFilter === opt}
                    onClick={() => setLevelFilter(opt)}
                    className={`px-3 py-1 rounded-md text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                      levelFilter === opt
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-50 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                    }`}
                  >
                    {opt}
                  </button>
                ))}
              </div>
            </div>

            {rows.length > 0 && (
              <button
                type="button"
                onClick={() =>
                  onRequestClearRows(sheetMeta, rows.length, () => {
                    setRows([]);
                  })
                }
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-sm font-medium text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors whitespace-nowrap shrink-0"
              >
                <Trash2 className="h-4 w-4" aria-hidden="true" />
                <span>Clear log</span>
              </button>
            )}
          </div>

          {filteredRows.length === 0 ? (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center">
              <Table2 className="h-8 w-8 text-slate-400 mx-auto" aria-hidden="true" />
              <h2 className="mt-3 text-base font-semibold text-slate-900 dark:text-slate-100">
                {rows.length === 0 ? 'No quiz attempts logged yet' : 'No matching quiz attempts'}
              </h2>
              <p className="mt-1 text-sm text-slate-600 dark:text-slate-400 max-w-sm mx-auto">
                {rows.length === 0
                  ? 'Complete a 5-question quiz in Study and select Log score to Sheets to record your first attempt here.'
                  : 'Adjust your search or level filter to view other logged quizzes.'}
              </p>
            </div>
          ) : (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 text-xs font-medium text-slate-600 dark:text-slate-400">
                      <th className="py-3.5 px-4 whitespace-nowrap">Date</th>
                      <th className="py-3.5 px-4">Topic</th>
                      <th className="py-3.5 px-4 whitespace-nowrap">Level</th>
                      <th className="py-3.5 px-4 text-right whitespace-nowrap">Score</th>
                      <th className="py-3.5 px-4 text-right whitespace-nowrap">Accuracy</th>
                      <th className="py-3.5 px-4">Weak topics</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {filteredRows.map((row) => (
                      <tr
                        key={`${row.rowNumber}-${row.topic}`}
                        className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30 transition-colors"
                      >
                        <td className="py-3.5 px-4 text-slate-600 dark:text-slate-400 whitespace-nowrap tabular-nums">
                          {row.date || '—'}
                        </td>
                        <td className="py-3.5 px-4 font-medium text-slate-900 dark:text-slate-100">
                          <button
                            type="button"
                            onClick={() =>
                              onStudyTopic(
                                row.topic,
                                row.level === 'Exam-ready' ? 'Exam-ready' : 'Beginner',
                              )
                            }
                            className="text-left hover:text-blue-700 dark:hover:text-blue-400 hover:underline underline-offset-4"
                          >
                            {row.topic}
                          </button>
                        </td>
                        <td className="py-3.5 px-4 text-slate-600 dark:text-slate-400 whitespace-nowrap">
                          {row.level}
                        </td>
                        <td className="py-3.5 px-4 text-right font-[family-name:var(--font-mono)] text-slate-800 dark:text-slate-200 tabular-nums whitespace-nowrap">
                          {row.score}/{row.total}
                        </td>
                        <td className="py-3.5 px-4 text-right font-[family-name:var(--font-mono)] tabular-nums whitespace-nowrap">
                          <span
                            className={
                              row.percentage >= 80
                                ? 'text-emerald-700 dark:text-emerald-400 font-medium'
                                : row.percentage >= 60
                                ? 'text-amber-700 dark:text-amber-400 font-medium'
                                : 'text-rose-700 dark:text-rose-400 font-medium'
                            }
                          >
                            {row.percentage}%
                          </span>
                        </td>
                        <td className="py-3.5 px-4 text-slate-600 dark:text-slate-400">
                          {row.weakSubtopics.length > 0 ? row.weakSubtopics.join(', ') : 'None'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
