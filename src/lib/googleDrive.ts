import { WorkspaceAuthError } from './auth';
import type { DriveStudyFile, Lesson, SavedLessonPayload } from '../types';

const DRIVE_FILES_URL = 'https://www.googleapis.com/drive/v3/files';
const DRIVE_UPLOAD_URL = 'https://www.googleapis.com/upload/drive/v3/files';
const APP_PROPERTY_KEY = 'studymate_app';
const APP_PROPERTY_VALUE = 'studymate-ai';
const FOLDER_PROPERTY_VALUE = 'studymate-ai-folder';

function safeFileName(topic: string, level: string): string {
  const cleaned = topic.replace(/[\\/:*?"<>|]/g, '').replace(/\s+/g, ' ').trim().slice(0, 70);
  return `StudyMate - ${cleaned || 'Lesson'} (${level}).json`;
}

function escapeQueryValue(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

async function handleDriveResponse(res: Response, fallbackMessage: string): Promise<Response> {
  if (res.status === 401) {
    throw new WorkspaceAuthError('Your Google session expired. Please sign in again to access Drive.');
  }
  if (!res.ok) {
    let detail = fallbackMessage;
    try {
      const json = await res.json();
      if (json?.error?.message) {
        detail = String(json.error.message);
      }
    } catch {
      // keep fallback message
    }
    throw new Error(detail);
  }
  return res;
}

function buildMultipartBody(
  metadata: Record<string, unknown>,
  content: string,
  contentType: string,
): { body: string; boundary: string } {
  const boundary = `studymate_${Date.now()}_${Math.random().toString(16).slice(2)}`;
  const body = [
    `--${boundary}`,
    'Content-Type: application/json; charset=UTF-8',
    '',
    JSON.stringify(metadata),
    `--${boundary}`,
    `Content-Type: ${contentType}; charset=UTF-8`,
    '',
    content,
    `--${boundary}--`,
  ].join('\r\n');

  return { body, boundary };
}

export async function getOrCreateStudyFolder(accessToken: string): Promise<string> {
  const q = encodeURIComponent(
    `mimeType='application/vnd.google-apps.folder' and trashed=false and appProperties has { key='${APP_PROPERTY_KEY}' and value='${FOLDER_PROPERTY_VALUE}' }`,
  );
  const searchRes = await fetch(`${DRIVE_FILES_URL}?q=${q}&fields=files(id,name)&pageSize=1`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  await handleDriveResponse(searchRes, 'Could not search Google Drive folders.');
  const searchData = (await searchRes.json()) as { files?: Array<{ id: string }> };
  if (searchData.files && searchData.files.length > 0) {
    return searchData.files[0].id;
  }

  const createRes = await fetch(`${DRIVE_FILES_URL}?fields=id`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      name: 'StudyMate AI',
      mimeType: 'application/vnd.google-apps.folder',
      appProperties: {
        [APP_PROPERTY_KEY]: FOLDER_PROPERTY_VALUE,
      },
    }),
  });
  await handleDriveResponse(createRes, 'Could not create StudyMate AI folder in Google Drive.');
  const created = (await createRes.json()) as { id: string };
  return created.id;
}

export async function listStudyFiles(accessToken: string, queryText = ''): Promise<DriveStudyFile[]> {
  let q = `mimeType='application/json' and trashed=false and appProperties has { key='${APP_PROPERTY_KEY}' and value='${APP_PROPERTY_VALUE}' }`;
  const trimmed = queryText.trim();
  if (trimmed) {
    q += ` and name contains '${escapeQueryValue(trimmed)}'`;
  }

  const params = new URLSearchParams({
    q,
    orderBy: 'modifiedTime desc',
    pageSize: '50',
    fields: 'files(id,name,mimeType,modifiedTime,webViewLink,appProperties)',
  });

  const res = await fetch(`${DRIVE_FILES_URL}?${params.toString()}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  await handleDriveResponse(res, 'Could not load your saved study guides from Google Drive.');
  const data = (await res.json()) as {
    files?: Array<{
      id: string;
      name: string;
      mimeType: string;
      modifiedTime?: string;
      webViewLink?: string;
      appProperties?: Record<string, string>;
    }>;
  };

  return (data.files ?? []).map((f) => ({
    id: f.id,
    name: f.name,
    mimeType: f.mimeType,
    modifiedTime: f.modifiedTime,
    webViewLink: f.webViewLink,
    topic: f.appProperties?.topic,
    level: f.appProperties?.level,
    lastScore: f.appProperties?.lastScore,
  }));
}

export async function saveLessonToDrive(
  accessToken: string,
  payload: SavedLessonPayload,
): Promise<DriveStudyFile> {
  const folderId = await getOrCreateStudyFolder(accessToken);
  const { lesson, lastScore } = payload;
  const metadata = {
    name: safeFileName(lesson.topic, lesson.level),
    mimeType: 'application/json',
    parents: [folderId],
    appProperties: {
      [APP_PROPERTY_KEY]: APP_PROPERTY_VALUE,
      topic: lesson.topic.slice(0, 100),
      level: lesson.level,
      ...(lastScore ? { lastScore: `${lastScore.correct}/${lastScore.total}` } : {}),
    },
  };

  const { body, boundary } = buildMultipartBody(
    metadata,
    JSON.stringify(payload, null, 2),
    'application/json',
  );

  const res = await fetch(
    `${DRIVE_UPLOAD_URL}?uploadType=multipart&fields=id,name,mimeType,modifiedTime,webViewLink,appProperties`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body,
    },
  );
  await handleDriveResponse(res, 'Could not save this lesson to Google Drive.');
  const file = (await res.json()) as {
    id: string;
    name: string;
    mimeType: string;
    modifiedTime?: string;
    webViewLink?: string;
    appProperties?: Record<string, string>;
  };

  return {
    id: file.id,
    name: file.name,
    mimeType: file.mimeType,
    modifiedTime: file.modifiedTime,
    webViewLink: file.webViewLink,
    topic: file.appProperties?.topic,
    level: file.appProperties?.level,
    lastScore: file.appProperties?.lastScore,
  };
}

export async function updateLessonInDrive(
  accessToken: string,
  fileId: string,
  payload: SavedLessonPayload,
): Promise<DriveStudyFile> {
  const { lesson, lastScore } = payload;
  const metadata = {
    name: safeFileName(lesson.topic, lesson.level),
    mimeType: 'application/json',
    appProperties: {
      [APP_PROPERTY_KEY]: APP_PROPERTY_VALUE,
      topic: lesson.topic.slice(0, 100),
      level: lesson.level,
      ...(lastScore ? { lastScore: `${lastScore.correct}/${lastScore.total}` } : {}),
    },
  };

  const { body, boundary } = buildMultipartBody(
    metadata,
    JSON.stringify(payload, null, 2),
    'application/json',
  );

  const res = await fetch(
    `${DRIVE_UPLOAD_URL}/${encodeURIComponent(fileId)}?uploadType=multipart&fields=id,name,mimeType,modifiedTime,webViewLink,appProperties`,
    {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body,
    },
  );
  await handleDriveResponse(res, 'Could not update the study guide in Google Drive.');
  const file = (await res.json()) as {
    id: string;
    name: string;
    mimeType: string;
    modifiedTime?: string;
    webViewLink?: string;
    appProperties?: Record<string, string>;
  };

  return {
    id: file.id,
    name: file.name,
    mimeType: file.mimeType,
    modifiedTime: file.modifiedTime,
    webViewLink: file.webViewLink,
    topic: file.appProperties?.topic,
    level: file.appProperties?.level,
    lastScore: file.appProperties?.lastScore,
  };
}

export async function exportPrintableDocToDrive(
  accessToken: string,
  lesson: Lesson,
): Promise<DriveStudyFile> {
  const folderId = await getOrCreateStudyFolder(accessToken);
  const lines = [
    `# ${lesson.topic} (${lesson.level})`,
    '',
    lesson.summary,
    '',
    '## Explanation',
    lesson.explanation,
    '',
    `## Example: ${lesson.exampleTitle}`,
    lesson.example,
    '',
    '## Revision Notes',
    ...lesson.notes.map((n, i) => `${i + 1}. ${n}`),
    '',
    '## Practice Quiz',
    ...lesson.quiz.flatMap((q, i) => [
      `${i + 1}. ${q.question}`,
      ...q.options.map((opt, j) => `   ${String.fromCharCode(65 + j)}) ${opt}`),
      `   Answer: ${String.fromCharCode(65 + q.answer)}) ${q.options[q.answer]}`,
      `   Reason: ${q.reason}`,
      '',
    ]),
  ];

  const cleaned = lesson.topic.replace(/[\\/:*?"<>|]/g, '').replace(/\s+/g, ' ').trim().slice(0, 70);
  const metadata = {
    name: `StudyMate Notes - ${cleaned || 'Lesson'} (${lesson.level})`,
    mimeType: 'application/vnd.google-apps.document',
    parents: [folderId],
    appProperties: {
      [APP_PROPERTY_KEY]: 'studymate-ai-doc',
      topic: lesson.topic.slice(0, 100),
      level: lesson.level,
    },
  };

  const { body, boundary } = buildMultipartBody(metadata, lines.join('\n'), 'text/plain');

  const res = await fetch(
    `${DRIVE_UPLOAD_URL}?uploadType=multipart&fields=id,name,mimeType,modifiedTime,webViewLink`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body,
    },
  );
  await handleDriveResponse(res, 'Could not export the study guide to Google Drive.');
  const file = (await res.json()) as {
    id: string;
    name: string;
    mimeType: string;
    modifiedTime?: string;
    webViewLink?: string;
  };
  return file;
}

export async function loadLessonFromDrive(
  accessToken: string,
  fileId: string,
): Promise<SavedLessonPayload> {
  const res = await fetch(`${DRIVE_FILES_URL}/${encodeURIComponent(fileId)}?alt=media`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  await handleDriveResponse(res, 'Could not load that study guide from Google Drive.');
  const parsed = (await res.json()) as SavedLessonPayload;
  if (!parsed?.lesson?.topic || !Array.isArray(parsed.lesson.quiz) || !Array.isArray(parsed.lesson.notes)) {
    throw new Error('This file does not appear to be a valid StudyMate AI lesson.');
  }
  return parsed;
}

export async function deleteStudyFile(accessToken: string, fileId: string): Promise<void> {
  const res = await fetch(`${DRIVE_FILES_URL}/${encodeURIComponent(fileId)}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (res.status === 404) {
    return;
  }
  await handleDriveResponse(res, 'Could not delete the study guide from Google Drive.');
}
