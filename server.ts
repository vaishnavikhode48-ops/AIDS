import dotenv from 'dotenv';
dotenv.config();

import express, { type Request, type Response } from 'express';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

const LESSON_SCHEMA = {
  type: 'object',
  properties: {
    summary: {
      type: 'string',
      description: 'A single crisp sentence summarizing what the student will master.',
    },
    explanation: {
      type: 'string',
      description: 'A clear, well-structured explanation in 2 to 4 short paragraphs tailored to the chosen level. Use double newlines between paragraphs. Do not repeat the worked example inside this field.',
    },
    exampleTitle: {
      type: 'string',
      description: 'A short descriptive title for the single concrete worked example.',
    },
    example: {
      type: 'string',
      description: 'Exactly one concrete, step-by-step worked example illustrating the concept clearly. Use short lines or steps separated by newlines.',
    },
    notes: {
      type: 'array',
      description: '4 to 6 short, high-yield revision notes suitable for quick exam recall.',
      items: {
        type: 'string',
      },
    },
    quiz: {
      type: 'array',
      description: 'Exactly 5 multiple-choice questions testing understanding of the topic.',
      items: {
        type: 'object',
        properties: {
          question: {
            type: 'string',
            description: 'Clear question stem without numbering prefix.',
          },
          options: {
            type: 'array',
            description: 'Exactly 4 distinct, plausible answer options without letter prefixes like A), B), C), D).',
            items: {
              type: 'string',
            },
          },
          answer: {
            type: 'integer',
            description: '0-based index (0, 1, 2, or 3) of the single correct option.',
          },
          reason: {
            type: 'string',
            description: 'Concise 1-2 sentence explanation of why the correct option is right.',
          },
          subtopic: {
            type: 'string',
            description: 'Short 2-4 word subtopic label this question assesses, used for identifying weak areas.',
          },
        },
        required: ['question', 'options', 'answer', 'reason', 'subtopic'],
      },
    },
  },
  required: ['summary', 'explanation', 'exampleTitle', 'example', 'notes', 'quiz'],
};

interface RawQuizItem {
  question?: unknown;
  options?: unknown;
  answer?: unknown;
  reason?: unknown;
  subtopic?: unknown;
}

interface RawLessonPayload {
  summary?: unknown;
  explanation?: unknown;
  exampleTitle?: unknown;
  example?: unknown;
  notes?: unknown;
  quiz?: unknown;
}

function cleanOptionText(value: string): string {
  return value.replace(/^\s*(?:[A-Da-d][).:\-]\s+)/, '').trim();
}

function cleanQuestionText(value: string): string {
  return value.replace(/^\s*\d+[).:\-]\s+/, '').trim();
}

function extractJsonObject(text: string): Record<string, unknown> {
  const trimmed = text.trim();
  const fencedMatch = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  const candidate = fencedMatch ? fencedMatch[1].trim() : trimmed;

  try {
    return JSON.parse(candidate) as Record<string, unknown>;
  } catch {
    const start = candidate.indexOf('{');
    const end = candidate.lastIndexOf('}');
    if (start !== -1 && end > start) {
      return JSON.parse(candidate.slice(start, end + 1)) as Record<string, unknown>;
    }
    throw new Error('Response was not valid JSON.');
  }
}

function validateAndNormalizeLesson(raw: RawLessonPayload, topic: string, level: 'Beginner' | 'Exam-ready') {
  const summary = typeof raw.summary === 'string' && raw.summary.trim()
    ? raw.summary.trim()
    : `Core principles and key exam takeaways for ${topic}.`;

  const explanation = typeof raw.explanation === 'string' ? raw.explanation.trim() : '';
  if (!explanation) {
    throw new Error('Lesson explanation was missing from the response.');
  }

  const exampleTitle = typeof raw.exampleTitle === 'string' && raw.exampleTitle.trim()
    ? raw.exampleTitle.trim()
    : 'Worked Example';

  const example = typeof raw.example === 'string' && raw.example.trim()
    ? raw.example.trim()
    : '';
  if (!example) {
    throw new Error('Worked example was missing from the response.');
  }

  const notes = Array.isArray(raw.notes)
    ? raw.notes
        .map((n) => (typeof n === 'string' ? n.trim() : ''))
        .filter((n) => n.length > 0)
        .slice(0, 6)
    : [];

  if (notes.length < 4) {
    throw new Error('Lesson did not include enough revision notes.');
  }

  if (!Array.isArray(raw.quiz) || raw.quiz.length < 5) {
    throw new Error('Lesson did not include 5 quiz questions.');
  }

  const quiz = (raw.quiz as RawQuizItem[]).slice(0, 5).map((item, idx) => {
    const question = typeof item?.question === 'string' ? cleanQuestionText(item.question) : '';
    const rawOptions = Array.isArray(item?.options)
      ? item.options.map((o) => (typeof o === 'string' ? cleanOptionText(o) : '')).filter(Boolean)
      : [];

    if (!question || rawOptions.length < 4) {
      throw new Error(`Quiz question ${idx + 1} was incomplete.`);
    }

    const options: [string, string, string, string] = [
      rawOptions[0],
      rawOptions[1],
      rawOptions[2],
      rawOptions[3],
    ];

    const numericAnswer = Number(item.answer);
    if (!Number.isInteger(numericAnswer) || numericAnswer < 0 || numericAnswer > 3) {
      throw new Error(`Quiz question ${idx + 1} had an invalid answer index.`);
    }

    const reason = typeof item.reason === 'string' && item.reason.trim()
      ? item.reason.trim()
      : `Option ${numericAnswer + 1} is the correct choice based on the core concept.`;

    const subtopic = typeof item.subtopic === 'string' && item.subtopic.trim()
      ? item.subtopic.trim().slice(0, 60)
      : topic.slice(0, 60);

    return {
      question,
      options,
      answer: numericAnswer,
      reason,
      subtopic,
    };
  });

  return {
    topic,
    level,
    summary,
    explanation,
    exampleTitle,
    example,
    notes,
    quiz,
    createdAt: new Date().toISOString(),
  };
}

async function generateLessonWithRetry(topic: string, level: 'Beginner' | 'Exam-ready') {
  const systemInstruction =
    'You are StudyMate AI, an expert college tutor. Produce crisp, accurate, engaging study lessons tailored to university students. ' +
    'Follow the JSON schema strictly. Never use markdown headers or code fences inside string fields unless showing short formulas or code steps inside the worked example. ' +
    'Every MCQ must have exactly 4 distinct options and exactly 1 unambiguously correct answer. ' +
    'Vary the correct answer position across indices 0, 1, 2, and 3 so the quiz is balanced.';

  const levelGuidance =
    level === 'Exam-ready'
      ? 'Depth: Exam-ready. Emphasize formal definitions, edge cases, complexity/quantitative trade-offs, common exam traps, and analytical MCQs.'
      : 'Depth: Beginner. Build strong intuition with plain language, clear mental models, minimal jargon, and approachable conceptual MCQs.';

  const prompt = [
    `Create a complete study lesson on the college topic: "${topic}".`,
    levelGuidance,
    'Requirements:',
    '- summary: 1 concise sentence explaining what the student will learn.',
    '- explanation: 2 to 4 clear, well-paced paragraphs separated by blank lines. Do not put the worked example here.',
    '- exampleTitle: short title for the worked example.',
    '- example: exactly one concrete, step-by-step worked example.',
    '- notes: 4 to 6 short, high-yield revision notes (one crisp takeaway per note).',
    '- quiz: exactly 5 MCQs with 4 distinct options each (no "A)" prefixes), 0-based "answer" index (0-3), concise "reason", and a short 2-4 word "subtopic" label.',
  ].join('\n');

  let lastError: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input: prompt,
        system_instruction: systemInstruction,
        generation_config: {
          thinking_level: attempt === 0 ? 'low' : 'medium',
        },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: LESSON_SCHEMA,
        },
        store: false,
      });

      const rawText = interaction.output_text?.trim();
      if (!rawText) {
        throw new Error('The tutor returned an empty response.');
      }

      const parsed = extractJsonObject(rawText) as RawLessonPayload;
      return validateAndNormalizeLesson(parsed, topic, level);
    } catch (err) {
      lastError = err;
      const msg = err instanceof Error ? err.message : String(err);
      const isAuthOrConfig =
        msg.includes('API_KEY_INVALID') ||
        msg.includes('PERMISSION_DENIED') ||
        msg.includes('403') ||
        msg.includes('401');
      if (isAuthOrConfig) {
        throw err;
      }
      if (attempt === 0) {
        await new Promise((resolve) => setTimeout(resolve, 600));
      }
    }
  }
  throw lastError;
}

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '128kb' }));

app.get('/api/health', (_req: Request, res: Response) => {
  res.json({ status: 'ok' });
});

app.post('/api/study', async (req: Request, res: Response) => {
  if (!process.env.GEMINI_API_KEY) {
    res.status(503).json({
      error: 'The AI lesson service is not configured yet. Check your Settings > Secrets panel for the API key.',
    });
    return;
  }

  const rawTopic = typeof req.body?.topic === 'string' ? req.body.topic.trim() : '';
  const topic = rawTopic.replace(/\s+/g, ' ').slice(0, 160);

  if (topic.length < 2) {
    res.status(400).json({
      error: 'Please enter a topic with at least 2 characters (for example, "Binary search" or "Mitosis").',
    });
    return;
  }

  const level: 'Beginner' | 'Exam-ready' =
    req.body?.level === 'Exam-ready' ? 'Exam-ready' : 'Beginner';

  try {
    const lesson = await generateLessonWithRetry(topic, level);
    res.json(lesson);
  } catch (err) {
    console.error('Study lesson generation error:', err);
    const message = err instanceof Error ? err.message : '';

    if (message.includes('RESOURCE_EXHAUSTED') || message.includes('429')) {
      res.status(429).json({
        error: 'The lesson generator is temporarily busy due to rate limits. Please wait a moment and try again.',
      });
      return;
    }

    if (message.includes('API_KEY_INVALID') || message.includes('PERMISSION_DENIED') || message.includes('403')) {
      res.status(502).json({
        error: 'Unable to authenticate with the lesson service. Please verify the API key in Settings > Secrets.',
      });
      return;
    }

    res.status(502).json({
      error: 'We could not create a complete lesson for that topic right now. Please try again or rephrase your topic.',
    });
  }
});

async function startServer() {
  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('*', (_req: Request, res: Response) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`StudyMate AI server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
