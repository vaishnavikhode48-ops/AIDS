import { useState, useEffect, useCallback } from 'react';
import {
  AlertCircle,
  ExternalLink,
  FolderOpen,
  RefreshCw,
  Search,
  Trash2,
} from 'lucide-react';
import { listStudyFiles } from '../lib/googleDrive';
import { WorkspaceAuthError } from '../lib/auth';
import type { DriveStudyFile } from '../types';

interface DriveLibraryViewProps {
  accessToken: string;
  refreshSignal: number;
  onOpenFile: (file: DriveStudyFile) => Promise<void>;
  onRequestDelete: (file: DriveStudyFile, onDeleted: () => void) => void;
  onRequireReauth: (message: string) => void;
  onGoToStudy: () => void;
}

function formatDate(iso?: string): string {
  if (!iso) return 'Unknown date';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Unknown date';
  return date.toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

export function DriveLibraryView({
  accessToken,
  refreshSignal,
  onOpenFile,
  onRequestDelete,
  onRequireReauth,
  onGoToStudy,
}: DriveLibraryViewProps) {
  const [files, setFiles] = useState<DriveStudyFile[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [openingId, setOpeningId] = useState<string | null>(null);

  const fetchFiles = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const result = await listStudyFiles(accessToken);
      setFiles(result);
    } catch (err) {
      if (err instanceof WorkspaceAuthError) {
        onRequireReauth(err.message);
        return;
      }
      setError(err instanceof Error ? err.message : 'Could not load your Google Drive library.');
    } finally {
      setIsLoading(false);
    }
  }, [accessToken, onRequireReauth]);

  useEffect(() => {
    fetchFiles();
  }, [fetchFiles, refreshSignal]);

  const filtered = files.filter((f) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      (f.topic ?? '').toLowerCase().includes(q) ||
      f.name.toLowerCase().includes(q) ||
      (f.level ?? '').toLowerCase().includes(q)
    );
  });

  async function handleOpen(file: DriveStudyFile) {
    setOpeningId(file.id);
    try {
      await onOpenFile(file);
    } finally {
      setOpeningId(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-5">
        <div>
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-slate-900 dark:text-slate-50">
            Google Drive library
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Saved study guides stored inside your StudyMate AI Drive folder. Reopen any lesson to continue studying or retake its quiz.
          </p>
        </div>

        <button
          type="button"
          onClick={fetchFiles}
          disabled={isLoading}
          className="inline-flex min-h-[40px] items-center justify-center gap-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-4 py-2 text-sm font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
        >
          <RefreshCw className={`h-4 w-4 ${isLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
          <span>Refresh</span>
        </button>
      </div>

      <div className="relative max-w-md">
        <Search
          className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
          aria-hidden="true"
        />
        <label htmlFor="library-search" className="sr-only">
          Search saved study guides
        </label>
        <input
          id="library-search"
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search saved lessons..."
          className="w-full min-h-[42px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 pl-10 pr-4 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-500 focus:border-blue-600 dark:focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
        />
      </div>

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
            onClick={fetchFiles}
            className="min-h-[38px] rounded-lg border border-rose-300 dark:border-rose-800 bg-white dark:bg-slate-900 px-3.5 py-1.5 text-sm font-medium text-rose-800 dark:text-rose-200 hover:bg-rose-100 dark:hover:bg-rose-950/60 transition-colors whitespace-nowrap shrink-0"
          >
            Retry
          </button>
        </div>
      )}

      {isLoading && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-200 dark:divide-slate-800">
          {[0, 1, 2].map((i) => (
            <div key={i} className="p-5 flex items-center justify-between gap-4 animate-pulse">
              <div className="space-y-2 flex-1">
                <div className="h-4 w-56 rounded bg-slate-200 dark:bg-slate-800" />
                <div className="h-3.5 w-40 rounded bg-slate-200 dark:bg-slate-800" />
              </div>
              <div className="h-9 w-24 rounded bg-slate-200 dark:bg-slate-800" />
            </div>
          ))}
        </div>
      )}

      {!isLoading && !error && filtered.length === 0 && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center">
          <FolderOpen className="h-8 w-8 text-slate-400 mx-auto" aria-hidden="true" />
          <h2 className="mt-3 text-base font-semibold text-slate-900 dark:text-slate-100">
            {files.length === 0 ? 'No saved study guides yet' : 'No matching study guides'}
          </h2>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400 max-w-sm mx-auto">
            {files.length === 0
              ? 'Generate a lesson in Study and select Save to Drive to keep it here for exam revision.'
              : 'Try a different search term or clear your filter.'}
          </p>
          {files.length === 0 ? (
            <button
              type="button"
              onClick={onGoToStudy}
              className="mt-5 min-h-[42px] rounded-lg bg-blue-600 hover:bg-blue-700 px-5 py-2 text-sm font-medium text-white transition-colors"
            >
              Create your first lesson
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setSearch('')}
              className="mt-5 min-h-[40px] rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2 text-sm font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              Clear search
            </button>
          )}
        </div>
      )}

      {!isLoading && !error && filtered.length > 0 && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-200 dark:divide-slate-800">
          {filtered.map((file) => {
            const title = file.topic || file.name.replace(/^StudyMate - /, '').replace(/\.json$/i, '');
            const isOpening = openingId === file.id;
            return (
              <div
                key={file.id}
                className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-slate-50/70 dark:hover:bg-slate-800/30 transition-colors"
              >
                <div className="min-w-0">
                  <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100 truncate">
                    {title}
                  </h2>
                  <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-600 dark:text-slate-400">
                    <span>{file.level || 'Beginner'}</span>
                    {file.lastScore && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">Last score: {file.lastScore}</span>
                      </>
                    )}
                    <span aria-hidden="true">·</span>
                    <span>Updated {formatDate(file.modifiedTime)}</span>
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleOpen(file)}
                    disabled={isOpening}
                    className="min-h-[38px] rounded-lg bg-blue-600 hover:bg-blue-700 px-3.5 py-1.5 text-sm font-medium text-white transition-colors whitespace-nowrap disabled:opacity-60"
                  >
                    {isOpening ? 'Opening...' : 'Open lesson'}
                  </button>

                  {file.webViewLink && (
                    <a
                      href={file.webViewLink}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
                    >
                      <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Drive</span>
                    </a>
                  )}

                  <button
                    type="button"
                    onClick={() =>
                      onRequestDelete(file, () => {
                        setFiles((prev) => prev.filter((item) => item.id !== file.id));
                      })
                    }
                    aria-label={`Delete ${title} from Google Drive`}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-sm font-medium text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors whitespace-nowrap"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Delete</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
