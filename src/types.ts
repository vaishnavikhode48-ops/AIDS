export type StudyLevel = 'Beginner' | 'Exam-ready';

export type ThemeMode = 'light' | 'dark';

export type AppView = 'study' | 'library' | 'progress';

export interface QuizQuestion {
  question: string;
  options: [string, string, string, string];
  answer: number;
  reason: string;
  subtopic: string;
}

export interface Lesson {
  topic: string;
  level: StudyLevel;
  summary: string;
  explanation: string;
  exampleTitle: string;
  example: string;
  notes: string[];
  quiz: QuizQuestion[];
  createdAt: string;
}

export interface SavedLessonPayload {
  version: number;
  lesson: Lesson;
  checkedNotes?: number[];
  lastScore?: {
    correct: number;
    total: number;
    weakSubtopics: string[];
    submittedAt: string;
  };
}

export interface DriveStudyFile {
  id: string;
  name: string;
  mimeType: string;
  modifiedTime?: string;
  webViewLink?: string;
  topic?: string;
  level?: string;
  lastScore?: string;
}

export interface SheetQuizRow {
  rowNumber: number;
  date: string;
  topic: string;
  level: string;
  score: number;
  total: number;
  percentage: number;
  weakSubtopics: string[];
  notesSummary: string;
}

export interface SheetMetadata {
  spreadsheetId: string;
  title: string;
  sheetName: string;
  sheetId: number;
  spreadsheetUrl: string;
}

export interface ConfirmDialogState {
  open: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  destructive?: boolean;
  details?: string[];
  onConfirm: () => Promise<void> | void;
}
