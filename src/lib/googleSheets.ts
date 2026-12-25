import { WorkspaceAuthError } from './auth';
import { getOrCreateStudyFolder } from './googleDrive';
import type { SheetMetadata, SheetQuizRow } from '../types';

const SHEETS_BASE_URL = 'https://sheets.googleapis.com/v4/spreadsheets';
const DRIVE_FILES_URL = 'https://www.googleapis.com/drive/v3/files';
const LOG_APP_KEY = 'studymate_app';
const LOG_APP_VALUE = 'studymate-ai-log';
const HEADER_ROW = ['Date', 'Topic', 'Level', 'Score', 'Total', 'Accuracy (%)', 'Weak Topics', 'Summary'];

async function handleSheetsResponse(res: Response, fallbackMessage: string): Promise<Response> {
  if (res.status === 401) {
    throw new WorkspaceAuthError('Your Google session expired. Please sign in again to access Sheets.');
  }
  if (!res.ok) {
    let detail = fallbackMessage;
    try {
      const json = await res.json();
      if (json?.error?.message) {
        detail = String(json.error.message);
      }
    } catch {
      // keep fallback
    }
    throw new Error(detail);
  }
  return res;
}

export function extractSpreadsheetId(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  const urlMatch = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  if (urlMatch) return urlMatch[1];
  if (/^[a-zA-Z0-9-_]{20,}$/.test(trimmed)) return trimmed;
  return null;
}

function quoteSheetName(sheetName: string): string {
  return `'${sheetName.replace(/'/g, "''")}'`;
}

export async function getSpreadsheetMetadata(
  accessToken: string,
  spreadsheetId: string,
): Promise<SheetMetadata> {
  const params = new URLSearchParams({
    fields: 'spreadsheetId,spreadsheetUrl,properties.title,sheets.properties(sheetId,title)',
  });
  const res = await fetch(`${SHEETS_BASE_URL}/${encodeURIComponent(spreadsheetId)}?${params.toString()}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  await handleSheetsResponse(res, 'Could not read spreadsheet details. Check the link and permissions.');
  const data = (await res.json()) as {
    spreadsheetId: string;
    spreadsheetUrl?: string;
    properties?: { title?: string };
    sheets?: Array<{ properties?: { sheetId?: number; title?: string } }>;
  };

  const firstSheet = data.sheets?.[0]?.properties;
  if (!firstSheet?.title) {
    throw new Error('This spreadsheet does not contain any readable sheet tabs.');
  }

  return {
    spreadsheetId: data.spreadsheetId,
    title: data.properties?.title || 'StudyMate AI Quiz Log',
    sheetName: firstSheet.title,
    sheetId: firstSheet.sheetId ?? 0,
    spreadsheetUrl:
      data.spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${data.spreadsheetId}/edit`,
  };
}

export async function findStudyLogSheet(accessToken: string): Promise<SheetMetadata | null> {
  const q = encodeURIComponent(
    `mimeType='application/vnd.google-apps.spreadsheet' and trashed=false and appProperties has { key='${LOG_APP_KEY}' and value='${LOG_APP_VALUE}' }`,
  );
  const res = await fetch(`${DRIVE_FILES_URL}?q=${q}&fields=files(id,name)&orderBy=modifiedTime desc&pageSize=1`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  await handleSheetsResponse(res, 'Could not search for your StudyMate quiz log sheet.');
  const data = (await res.json()) as { files?: Array<{ id: string }> };
  if (!data.files || data.files.length === 0) {
    return null;
  }
  return getSpreadsheetMetadata(accessToken, data.files[0].id);
}

export async function createStudyLogSheet(accessToken: string): Promise<SheetMetadata> {
  const createRes = await fetch(SHEETS_BASE_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      properties: { title: 'StudyMate AI Quiz Log' },
      sheets: [
        {
          properties: {
            title: 'Quiz Log',
            gridProperties: { frozenRowCount: 1 },
          },
        },
      ],
    }),
  });
  await handleSheetsResponse(createRes, 'Could not create your Quiz Log spreadsheet.');
  const created = (await createRes.json()) as {
    spreadsheetId: string;
    spreadsheetUrl?: string;
    properties?: { title?: string };
    sheets?: Array<{ properties?: { sheetId?: number; title?: string } }>;
  };

  const sheetName = created.sheets?.[0]?.properties?.title || 'Quiz Log';
  const sheetId = created.sheets?.[0]?.properties?.sheetId ?? 0;

  const headerRange = `${quoteSheetName(sheetName)}!A1:H1`;
  const headerRes = await fetch(
    `${SHEETS_BASE_URL}/${encodeURIComponent(created.spreadsheetId)}/values/${encodeURIComponent(headerRange)}?valueInputOption=RAW`,
    {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ values: [HEADER_ROW] }),
    },
  );
  await handleSheetsResponse(headerRes, 'Could not initialize headers in the new Quiz Log spreadsheet.');

  await fetch(`${SHEETS_BASE_URL}/${encodeURIComponent(created.spreadsheetId)}:batchUpdate`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      requests: [
        {
          repeatCell: {
            range: {
              sheetId,
              startRowIndex: 0,
              endRowIndex: 1,
              startColumnIndex: 0,
              endColumnIndex: 8,
            },
            cell: {
              userEnteredFormat: {
                backgroundColor: { red: 0.94, green: 0.96, blue: 0.98 },
                textFormat: { bold: true },
              },
            },
            fields: 'userEnteredFormat(backgroundColor,textFormat)',
          },
        },
      ],
    }),
  }).catch(() => undefined);

  try {
    const folderId = await getOrCreateStudyFolder(accessToken);
    await fetch(
      `${DRIVE_FILES_URL}/${encodeURIComponent(created.spreadsheetId)}?addParents=${encodeURIComponent(folderId)}&fields=id`,
      {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          appProperties: {
            [LOG_APP_KEY]: LOG_APP_VALUE,
          },
        }),
      },
    );
  } catch {
    // Non-fatal
  }

  return {
    spreadsheetId: created.spreadsheetId,
    title: created.properties?.title || 'StudyMate AI Quiz Log',
    sheetName,
    sheetId,
    spreadsheetUrl:
      created.spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${created.spreadsheetId}/edit`,
  };
}

export async function ensureHeaderRow(accessToken: string, meta: SheetMetadata): Promise<void> {
  const checkRange = `${quoteSheetName(meta.sheetName)}!A1:H1`;
  const res = await fetch(
    `${SHEETS_BASE_URL}/${encodeURIComponent(meta.spreadsheetId)}/values/${encodeURIComponent(checkRange)}`,
    { headers: { Authorization: `Bearer ${accessToken}` } },
  );
  await handleSheetsResponse(res, 'Could not inspect the linked spreadsheet headers.');
  const data = (await res.json()) as { values?: string[][] };
  if (!data.values || data.values.length === 0 || data.values[0].length === 0) {
    const writeRes = await fetch(
      `${SHEETS_BASE_URL}/${encodeURIComponent(meta.spreadsheetId)}/values/${encodeURIComponent(checkRange)}?valueInputOption=RAW`,
      {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ values: [HEADER_ROW] }),
      },
    );
    await handleSheetsResponse(writeRes, 'Could not write header row to the spreadsheet.');
  }
}

export async function readQuizRows(accessToken: string, meta: SheetMetadata): Promise<SheetQuizRow[]> {
  const range = `${quoteSheetName(meta.sheetName)}!A2:H1000`;
  const res = await fetch(
    `${SHEETS_BASE_URL}/${encodeURIComponent(meta.spreadsheetId)}/values/${encodeURIComponent(range)}`,
    { headers: { Authorization: `Bearer ${accessToken}` } },
  );
  await handleSheetsResponse(res, 'Could not read quiz history from Google Sheets.');
  const data = (await res.json()) as { values?: string[][] };
  const rows = data.values ?? [];

  return rows
    .map((cells, idx) => {
      const date = (cells[0] ?? '').toString().trim();
      const topic = (cells[1] ?? '').toString().trim();
      const level = (cells[2] ?? 'Beginner').toString().trim();
      const score = Number(cells[3]);
      const total = Number(cells[4]);
      const rawPct = Number(String(cells[5] ?? '').replace('%', ''));
      const validTotal = Number.isFinite(total) && total > 0 ? total : 5;
      const validScore = Number.isFinite(score) && score >= 0 ? score : 0;
      const percentage = Number.isFinite(rawPct) && cells[5] !== undefined && cells[5] !== ''
        ? Math.round(rawPct)
        : Math.round((validScore / validTotal) * 100);
      const weakRaw = (cells[6] ?? '').toString().trim();
      const weakSubtopics =
        weakRaw && weakRaw.toLowerCase() !== 'none'
          ? weakRaw
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean)
          : [];
      const notesSummary = (cells[7] ?? '').toString().trim();

      return {
        rowNumber: idx + 2,
        date,
        topic,
        level,
        score: validScore,
        total: validTotal,
        percentage: Math.max(0, Math.min(100, percentage)),
        weakSubtopics,
        notesSummary,
      };
    })
    .filter((row) => row.topic.length > 0)
    .reverse();
}

export async function appendQuizRow(
  accessToken: string,
  meta: SheetMetadata,
  entry: {
    topic: string;
    level: string;
    score: number;
    total: number;
    weakSubtopics: string[];
    summary: string;
  },
): Promise<void> {
  await ensureHeaderRow(accessToken, meta);
  const percentage = entry.total > 0 ? Math.round((entry.score / entry.total) * 100) : 0;
  const dateLabel = new Date().toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
  const row = [
    dateLabel,
    entry.topic,
    entry.level,
    entry.score,
    entry.total,
    percentage,
    entry.weakSubtopics.length > 0 ? entry.weakSubtopics.join(', ') : 'None',
    entry.summary.slice(0, 200),
  ];

  const range = `${quoteSheetName(meta.sheetName)}!A:H`;
  const res = await fetch(
    `${SHEETS_BASE_URL}/${encodeURIComponent(meta.spreadsheetId)}/values/${encodeURIComponent(range)}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ values: [row] }),
    },
  );
  await handleSheetsResponse(res, 'Could not append your quiz score to Google Sheets.');
}

export async function clearQuizRows(accessToken: string, meta: SheetMetadata): Promise<void> {
  const range = `${quoteSheetName(meta.sheetName)}!A2:H1000`;
  const res = await fetch(
    `${SHEETS_BASE_URL}/${encodeURIComponent(meta.spreadsheetId)}/values/${encodeURIComponent(range)}:clear`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({}),
    },
  );
  await handleSheetsResponse(res, 'Could not clear rows in the linked Google Sheet.');
}
