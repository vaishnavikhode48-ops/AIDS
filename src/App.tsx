import { useState, useEffect, useCallback, useRef } from 'react';
import type { User } from 'firebase/auth';
import {
  googleSignIn,
  initAuth,
  logout,
  WorkspaceAuthError,
} from './lib/auth';
import {
  deleteStudyFile,
  exportPrintableDocToDrive,
  loadLessonFromDrive,
  saveLessonToDrive,
  updateLessonInDrive,
} from './lib/googleDrive';
import {
  appendQuizRow,
  clearQuizRows,
  createStudyLogSheet,
  findStudyLogSheet,
  getSpreadsheetMetadata,
} from './lib/googleSheets';
import { Header } from './components/Header';
import { SignInScreen } from './components/SignInScreen';
import { StudyWorkspace } from './components/StudyWorkspace';
import { DriveLibraryView } from './components/DriveLibraryView';
import { ProgressView } from './components/ProgressView';
import { ConfirmDialog } from './components/ConfirmDialog';
import type {
  AppView,
  ConfirmDialogState,
  DriveStudyFile,
  Lesson,
  SavedLessonPayload,
  SheetMetadata,
  StudyLevel,
  ThemeMode,
} from './types';

function getInitialTheme(): ThemeMode {
  try {
    const stored = localStorage.getItem('studymate_theme');
    if (stored === 'dark' || stored === 'light') return stored;
    if (window.matchMedia?.('(prefers-color-scheme: dark)').matches) return 'dark';
  } catch {
    // ignore
  }
  return 'light';
}

export default function App() {
  const [theme, setTheme] = useState<ThemeMode>(getInitialTheme);

  const [isCheckingAuth, setIsCheckingAuth] = useState(true);
  const [needsAuth, setNeedsAuth] = useState(true);
  const [user, setUser] = useState<User | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  const [activeView, setActiveView] = useState<AppView>('study');

  const [topicInput, setTopicInput] = useState('');
  const [level, setLevel] = useState<StudyLevel>('Beginner');
  const [lesson, setLesson] = useState<Lesson | null>(null);
  const [linkedDriveFile, setLinkedDriveFile] = useState<DriveStudyFile | null>(null);
  const [picks, setPicks] = useState<Record<number, number>>({});
  const [checkedNotes, setCheckedNotes] = useState<number[]>([]);
  const [quizSubmitted, setQuizSubmitted] = useState(false);
  const [hasLoggedCurrentAttempt, setHasLoggedCurrentAttempt] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [generateError, setGenerateError] = useState<string | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  const [isSavingDrive, setIsSavingDrive] = useState(false);
  const [driveFeedback, setDriveFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
    link?: string;
  } | null>(null);
  const [libraryRefreshSignal, setLibraryRefreshSignal] = useState(0);

  const [sheetMeta, setSheetMeta] = useState<SheetMetadata | null>(null);
  const [isLoggingSheet, setIsLoggingSheet] = useState(false);
  const [sheetFeedback, setSheetFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
    link?: string;
  } | null>(null);
  const [progressRefreshSignal, setProgressRefreshSignal] = useState(0);

  const [confirmDialog, setConfirmDialog] = useState<ConfirmDialogState | null>(null);
  const [isConfirmBusy, setIsConfirmBusy] = useState(false);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem('studymate_theme', theme);
    } catch {
      // ignore
    }
  }, [theme]);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  useEffect(() => {
    const unsubscribe = initAuth(
      (signedInUser, token) => {
        setUser(signedInUser);
        setAccessToken(token);
        setNeedsAuth(false);
        setIsCheckingAuth(false);
      },
      () => {
        setUser(null);
        setAccessToken(null);
        setNeedsAuth(true);
        setIsCheckingAuth(false);
      },
    );
    return unsubscribe;
  }, []);

  const handleRequireReauth = useCallback((message: string) => {
    setAccessToken(null);
    setNeedsAuth(true);
    setAuthNotice(message);
  }, []);

  const handleSignIn = useCallback(async () => {
    setIsSigningIn(true);
    setAuthNotice(null);
    try {
      const result = await googleSignIn();
      setUser(result.user);
      setAccessToken(result.accessToken);
      setNeedsAuth(false);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('popup-closed-by-user') || msg.includes('cancelled')) {
        setAuthNotice('Sign-in was cancelled before completing. Please try again when ready.');
      } else if (msg.includes('popup-blocked')) {
        setAuthNotice('Your browser blocked the sign-in pop-up. Please allow pop-ups and try again.');
      } else {
        setAuthNotice('Unable to sign in with Google right now. Please try again.');
      }
    } finally {
      setIsSigningIn(false);
    }
  }, []);

  const handleSignOut = useCallback(async () => {
    abortControllerRef.current?.abort();
    await logout();
    setUser(null);
    setAccessToken(null);
    setNeedsAuth(true);
    setSheetMeta(null);
    setLinkedDriveFile(null);
    setDriveFeedback(null);
    setSheetFeedback(null);
  }, []);

  const buildCurrentPayload = useCallback((): SavedLessonPayload | null => {
    if (!lesson) return null;
    const wrong = quizSubmitted ? lesson.quiz.filter((q, idx) => picks[idx] !== q.answer) : [];
    const weakSubtopics = quizSubmitted
      ? [...new Set(wrong.map((q) => q.subtopic.trim()).filter(Boolean))]
      : [];

    return {
      version: 1,
      lesson,
      checkedNotes,
      ...(quizSubmitted
        ? {
            lastScore: {
              correct: lesson.quiz.length - wrong.length,
              total: lesson.quiz.length,
              weakSubtopics,
              submittedAt: new Date().toISOString(),
            },
          }
        : {}),
    };
  }, [lesson, checkedNotes, quizSubmitted, picks]);

  const handleGenerate = useCallback(
    async (overrideTopic?: string, overrideLevel?: StudyLevel) => {
      const targetTopic = (overrideTopic ?? topicInput).trim();
      const targetLevel = overrideLevel ?? level;
      if (targetTopic.length < 2) {
        setGenerateError('Please enter a topic with at least 2 characters.');
        return;
      }

      abortControllerRef.current?.abort();
      const controller = new AbortController();
      abortControllerRef.current = controller;

      setActiveView('study');
      setIsGenerating(true);
      setGenerateError(null);
      setLesson(null);
      setLinkedDriveFile(null);
      setPicks({});
      setCheckedNotes([]);
      setQuizSubmitted(false);
      setHasLoggedCurrentAttempt(false);
      setDriveFeedback(null);
      setSheetFeedback(null);

      try {
        const res = await fetch('/api/study', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ topic: targetTopic, level: targetLevel }),
          signal: controller.signal,
        });
        const data = await res.json().catch(() => null);
        if (!res.ok) {
          throw new Error(data?.error || 'Could not create the lesson. Please try again.');
        }
        setLesson(data as Lesson);
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setGenerateError(
          err instanceof Error
            ? err.message
            : 'We had trouble reaching the server. Check your connection and try again.',
        );
      } finally {
        if (abortControllerRef.current === controller) {
          setIsGenerating(false);
        }
      }
    },
    [topicInput, level],
  );

  const handleToggleNote = useCallback((idx: number) => {
    setCheckedNotes((prev) =>
      prev.includes(idx) ? prev.filter((item) => item !== idx) : [...prev, idx],
    );
  }, []);

  const handlePickChange = useCallback((qIdx: number, optIdx: number) => {
    setPicks((prev) => ({ ...prev, [qIdx]: optIdx }));
  }, []);

  const handleRetakeQuiz = useCallback(() => {
    setPicks({});
    setQuizSubmitted(false);
    setHasLoggedCurrentAttempt(false);
    setSheetFeedback(null);
  }, []);

  const handleResetLesson = useCallback(() => {
    abortControllerRef.current?.abort();
    setLesson(null);
    setLinkedDriveFile(null);
    setTopicInput('');
    setPicks({});
    setCheckedNotes([]);
    setQuizSubmitted(false);
    setHasLoggedCurrentAttempt(false);
    setGenerateError(null);
    setDriveFeedback(null);
    setSheetFeedback(null);
  }, []);

  const handleSaveToDrive = useCallback(async () => {
    if (!accessToken) {
      handleRequireReauth('Please sign in again to save this lesson to Google Drive.');
      return;
    }
    const payload = buildCurrentPayload();
    if (!payload) return;

    setIsSavingDrive(true);
    setDriveFeedback(null);
    try {
      const saved = await saveLessonToDrive(accessToken, payload);
      setLinkedDriveFile(saved);
      setLibraryRefreshSignal((n) => n + 1);
      setDriveFeedback({
        type: 'success',
        message: 'Saved to your StudyMate AI folder in Google Drive.',
        link: saved.webViewLink,
      });
    } catch (err) {
      if (err instanceof WorkspaceAuthError) {
        handleRequireReauth(err.message);
        return;
      }
      setDriveFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Could not save to Google Drive.',
      });
    } finally {
      setIsSavingDrive(false);
    }
  }, [accessToken, buildCurrentPayload, handleRequireReauth]);

  const handleUpdateDriveFile = useCallback(() => {
    if (!linkedDriveFile || !lesson) return;
    setConfirmDialog({
      open: true,
      title: 'Update saved study guide in Google Drive?',
      description:
        'This will overwrite your existing saved lesson file with your latest notes and quiz score.',
      details: [linkedDriveFile.name],
      confirmLabel: 'Update file',
      destructive: false,
      onConfirm: async () => {
        if (!accessToken) {
          handleRequireReauth('Please sign in again to update this file in Google Drive.');
          return;
        }
        const payload = buildCurrentPayload();
        if (!payload) return;
        setIsSavingDrive(true);
        setDriveFeedback(null);
        try {
          const updated = await updateLessonInDrive(accessToken, linkedDriveFile.id, payload);
          setLinkedDriveFile(updated);
          setLibraryRefreshSignal((n) => n + 1);
          setDriveFeedback({
            type: 'success',
            message: 'Updated your saved study guide in Google Drive.',
            link: updated.webViewLink,
          });
        } catch (err) {
          if (err instanceof WorkspaceAuthError) {
            handleRequireReauth(err.message);
            return;
          }
          setDriveFeedback({
            type: 'error',
            message: err instanceof Error ? err.message : 'Could not update the Google Drive file.',
          });
        } finally {
          setIsSavingDrive(false);
        }
      },
    });
  }, [accessToken, buildCurrentPayload, handleRequireReauth, lesson, linkedDriveFile]);

  const handleExportDocToDrive = useCallback(async () => {
    if (!accessToken) {
      handleRequireReauth('Please sign in again to export to Google Drive.');
      return;
    }
    if (!lesson) return;
    setIsSavingDrive(true);
    setDriveFeedback(null);
    try {
      const exported = await exportPrintableDocToDrive(accessToken, lesson);
      setDriveFeedback({
        type: 'success',
        message: 'Exported a readable Google Doc copy to your StudyMate AI folder.',
        link: exported.webViewLink,
      });
    } catch (err) {
      if (err instanceof WorkspaceAuthError) {
        handleRequireReauth(err.message);
        return;
      }
      setDriveFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Could not export the Google Doc.',
      });
    } finally {
      setIsSavingDrive(false);
    }
  }, [accessToken, handleRequireReauth, lesson]);

  const handleOpenDriveFile = useCallback(
    async (file: DriveStudyFile) => {
      if (!accessToken) {
        handleRequireReauth('Please sign in again to open saved study guides.');
        return;
      }
      try {
        const loaded = await loadLessonFromDrive(accessToken, file.id);
        setLesson(loaded.lesson);
        setTopicInput(loaded.lesson.topic);
        setLevel(loaded.lesson.level === 'Exam-ready' ? 'Exam-ready' : 'Beginner');
        setCheckedNotes(Array.isArray(loaded.checkedNotes) ? loaded.checkedNotes : []);
        setLinkedDriveFile(file);
        setPicks({});
        setQuizSubmitted(false);
        setHasLoggedCurrentAttempt(false);
        setGenerateError(null);
        setDriveFeedback({
          type: 'success',
          message: `Opened "${loaded.lesson.topic}" from Google Drive.`,
          link: file.webViewLink,
        });
        setSheetFeedback(null);
        setActiveView('study');
      } catch (err) {
        if (err instanceof WorkspaceAuthError) {
          handleRequireReauth(err.message);
          return;
        }
        setDriveFeedback({
          type: 'error',
          message: err instanceof Error ? err.message : 'Could not open that study guide.',
        });
      }
    },
    [accessToken, handleRequireReauth],
  );

  const handleRequestDeleteDriveFile = useCallback(
    (file: DriveStudyFile, onDeleted: () => void) => {
      const displayName = file.topic || file.name;
      setConfirmDialog({
        open: true,
        title: 'Delete study guide from Google Drive?',
        description:
          'This will permanently remove the selected study guide from your Google Drive. This action cannot be undone.',
        details: [displayName],
        confirmLabel: 'Delete file',
        destructive: true,
        onConfirm: async () => {
          if (!accessToken) {
            handleRequireReauth('Please sign in again to delete files from Google Drive.');
            return;
          }
          try {
            await deleteStudyFile(accessToken, file.id);
            if (linkedDriveFile?.id === file.id) {
              setLinkedDriveFile(null);
            }
            onDeleted();
          } catch (err) {
            if (err instanceof WorkspaceAuthError) {
              handleRequireReauth(err.message);
              return;
            }
            setDriveFeedback({
              type: 'error',
              message: err instanceof Error ? err.message : 'Could not delete the file from Google Drive.',
            });
          }
        },
      });
    },
    [accessToken, handleRequireReauth, linkedDriveFile?.id],
  );

  const handleLogScoreToSheets = useCallback(async () => {
    if (!accessToken) {
      handleRequireReauth('Please sign in again to log your quiz score to Google Sheets.');
      return;
    }
    if (!lesson || !quizSubmitted) return;

    setIsLoggingSheet(true);
    setSheetFeedback(null);
    try {
      let activeMeta = sheetMeta;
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
      if (!activeMeta) {
        activeMeta = await createStudyLogSheet(accessToken);
      }

      setSheetMeta(activeMeta);
      localStorage.setItem('studymate_sheet_id', activeMeta.spreadsheetId);

      const wrong = lesson.quiz.filter((q, idx) => picks[idx] !== q.answer);
      const weakSubtopics = [...new Set(wrong.map((q) => q.subtopic.trim()).filter(Boolean))];
      await appendQuizRow(accessToken, activeMeta, {
        topic: lesson.topic,
        level: lesson.level,
        score: lesson.quiz.length - wrong.length,
        total: lesson.quiz.length,
        weakSubtopics,
        summary: lesson.summary,
      });

      setHasLoggedCurrentAttempt(true);
      setProgressRefreshSignal((n) => n + 1);
      setSheetFeedback({
        type: 'success',
        message: `Logged score to "${activeMeta.title}" (${activeMeta.sheetName}).`,
        link: activeMeta.spreadsheetUrl,
      });
    } catch (err) {
      if (err instanceof WorkspaceAuthError) {
        handleRequireReauth(err.message);
        return;
      }
      setSheetFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Could not log your score to Google Sheets.',
      });
    } finally {
      setIsLoggingSheet(false);
    }
  }, [accessToken, handleRequireReauth, lesson, picks, quizSubmitted, sheetMeta]);

  const handleRequestClearSheetRows = useCallback(
    (meta: SheetMetadata, rowCount: number, onCleared: () => void) => {
      setConfirmDialog({
        open: true,
        title: 'Clear all logged quiz rows?',
        description: `This will remove ${rowCount} logged quiz ${
          rowCount === 1 ? 'row' : 'rows'
        } from "${meta.title}" (${meta.sheetName}) while keeping the header row intact.`,
        details: [`Spreadsheet: ${meta.title}`, `Tab: ${meta.sheetName}`],
        confirmLabel: 'Clear rows',
        destructive: true,
        onConfirm: async () => {
          if (!accessToken) {
            handleRequireReauth('Please sign in again to clear Google Sheets rows.');
            return;
          }
          try {
            await clearQuizRows(accessToken, meta);
            onCleared();
          } catch (err) {
            if (err instanceof WorkspaceAuthError) {
              handleRequireReauth(err.message);
            }
          }
        },
      });
    },
    [accessToken, handleRequireReauth],
  );

  const handleConfirmAction = useCallback(async () => {
    if (!confirmDialog) return;
    setIsConfirmBusy(true);
    try {
      await confirmDialog.onConfirm();
      setConfirmDialog(null);
    } finally {
      setIsConfirmBusy(false);
    }
  }, [confirmDialog]);

  if (isCheckingAuth) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-400">
        <div className="flex flex-col items-center gap-3">
          <div className="h-7 w-7 rounded-full border-2 border-slate-300 dark:border-slate-700 border-t-blue-600 animate-spin" />
          <p className="text-sm font-medium">Loading StudyMate AI...</p>
        </div>
      </div>
    );
  }

  if (needsAuth || !accessToken) {
    return (
      <SignInScreen
        onSignIn={handleSignIn}
        isSigningIn={isSigningIn}
        notice={authNotice}
        theme={theme}
        onToggleTheme={toggleTheme}
      />
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      <Header
        activeView={activeView}
        onChangeView={setActiveView}
        theme={theme}
        onToggleTheme={toggleTheme}
        user={user}
        onSignOut={handleSignOut}
      />

      <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 py-8 sm:py-10">
        {activeView === 'study' && (
          <StudyWorkspace
            topicInput={topicInput}
            onTopicInputChange={setTopicInput}
            level={level}
            onLevelChange={setLevel}
            lesson={lesson}
            linkedDriveFile={linkedDriveFile}
            picks={picks}
            onPickChange={handlePickChange}
            checkedNotes={checkedNotes}
            onToggleNote={handleToggleNote}
            quizSubmitted={quizSubmitted}
            onSubmitQuiz={() => setQuizSubmitted(true)}
            onRetakeQuiz={handleRetakeQuiz}
            onGenerate={handleGenerate}
            isGenerating={isGenerating}
            generateError={generateError}
            onSaveToDrive={handleSaveToDrive}
            onUpdateDriveFile={handleUpdateDriveFile}
            onExportDocToDrive={handleExportDocToDrive}
            isSavingDrive={isSavingDrive}
            driveFeedback={driveFeedback}
            onLogScoreToSheets={handleLogScoreToSheets}
            isLoggingSheet={isLoggingSheet}
            sheetFeedback={sheetFeedback}
            hasLoggedCurrentAttempt={hasLoggedCurrentAttempt}
            onResetLesson={handleResetLesson}
          />
        )}

        {activeView === 'library' && (
          <DriveLibraryView
            accessToken={accessToken}
            refreshSignal={libraryRefreshSignal}
            onOpenFile={handleOpenDriveFile}
            onRequestDelete={handleRequestDeleteDriveFile}
            onRequireReauth={handleRequireReauth}
            onGoToStudy={() => setActiveView('study')}
          />
        )}

        {activeView === 'progress' && (
          <ProgressView
            accessToken={accessToken}
            sheetMeta={sheetMeta}
            onSheetMetaChange={setSheetMeta}
            refreshSignal={progressRefreshSignal}
            onRequestClearRows={handleRequestClearSheetRows}
            onRequireReauth={handleRequireReauth}
            onStudyTopic={(topic, targetLevel) => {
              setTopicInput(topic);
              setLevel(targetLevel);
              handleGenerate(topic, targetLevel);
            }}
          />
        )}
      </main>

      <footer className="no-print border-t border-slate-200 dark:border-slate-800 py-5 mt-8">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
          <span>StudyMate AI</span>
          <span>Connected to your Google Drive &amp; Google Sheets</span>
        </div>
      </footer>

      <ConfirmDialog
        dialog={confirmDialog}
        busy={isConfirmBusy}
        onCancel={() => setConfirmDialog(null)}
        onConfirm={handleConfirmAction}
      />
    </div>
  );
}
