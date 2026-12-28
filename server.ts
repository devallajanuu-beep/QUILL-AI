import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.use(express.json({ limit: '15mb' }));

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

const MODEL_NAME = 'gemini-helium';

type AllowedModelId = 'gemini-helium' | 'gemini-4-hydrogen' | 'gemini-3.5-flash-lite';
type AllowedThinkingLevel = 'minimal' | 'low' | 'medium' | 'high';

const MODEL_PRICING: Record<AllowedModelId, { inputPerM: number; outputPerM: number }> = {
  'gemini-3.5-flash-lite': { inputPerM: 0.075, outputPerM: 0.30 },
  'gemini-helium': { inputPerM: 0.10, outputPerM: 0.40 },
  'gemini-4-hydrogen': { inputPerM: 0.25, outputPerM: 1.00 },
};

function sanitizeModelId(input?: unknown): AllowedModelId {
  if (input === 'gemini-3.5-flash-lite' || input === 'gemini-4-hydrogen' || input === 'gemini-helium') {
    return input;
  }
  return MODEL_NAME;
}

function sanitizeThinkingLevel(
  modelId: AllowedModelId,
  requested?: unknown,
  fallbackTier?: string
): AllowedThinkingLevel {
  const valid: AllowedThinkingLevel[] = ['minimal', 'low', 'medium', 'high'];
  let level: AllowedThinkingLevel =
    typeof requested === 'string' && valid.includes(requested as AllowedThinkingLevel)
      ? (requested as AllowedThinkingLevel)
      : fallbackTier === 'deep'
        ? 'high'
        : 'low';
  // gemini-4-hydrogen does not support 'minimal'
  if (modelId === 'gemini-4-hydrogen' && level === 'minimal') {
    level = 'low';
  }
  return level;
}

// Approximate transparent API cost calculation based on selected model tier
function estimateCostUsd(
  inputText: string,
  outputText: string,
  hasAttachment: boolean,
  modelId: AllowedModelId = MODEL_NAME
): number {
  const rates = MODEL_PRICING[modelId] || MODEL_PRICING[MODEL_NAME];
  const inputTokens = Math.ceil(inputText.length / 4) + (hasAttachment ? 650 : 0);
  const outputTokens = Math.ceil(outputText.length / 4);
  const cost = (inputTokens / 1_000_000) * rates.inputPerM + (outputTokens / 1_000_000) * rates.outputPerM;
  return Math.max(0.00005, Number(cost.toFixed(5)));
}

function getThinkingLevel(modelTier?: string): 'low' | 'high' {
  return modelTier === 'deep' ? 'high' : 'low';
}

function extractCitations(steps: unknown): Array<{ url: string; title?: string }> {
  const seen = new Set<string>();
  const sources: Array<{ url: string; title?: string }> = [];
  if (!Array.isArray(steps)) return sources;
  for (const step of steps) {
    const s = step as { type?: string; content?: unknown[] };
    if (s?.type === 'model_output' && Array.isArray(s.content)) {
      for (const block of s.content) {
        const b = block as { type?: string; annotations?: unknown[] };
        if (b?.type === 'text' && Array.isArray(b.annotations)) {
          for (const ann of b.annotations) {
            const a = ann as { type?: string; url?: string; title?: string };
            if (a?.type === 'url_citation' && a.url && /^https?:\/\//i.test(a.url) && !seen.has(a.url)) {
              seen.add(a.url);
              sources.push({ url: a.url, title: a.title });
            }
          }
        }
      }
    }
  }
  return sources;
}

function extractThoughtSummaryText(step: unknown): string {
  const s = step as { type?: string; summary?: unknown };
  if (s?.type !== 'thought' || !Array.isArray(s.summary)) return '';
  return s.summary
    .filter((c): c is { type: string; text: string } => {
      const item = c as { type?: string; text?: unknown };
      return item?.type === 'text' && typeof item.text === 'string';
    })
    .map((c) => c.text)
    .join('');
}

function mapGeminiError(error: unknown): { status: number; message: string } {
  const raw = error instanceof Error ? error.message : String(error);
  if (raw.includes('API_KEY_INVALID') || raw.includes('PERMISSION_DENIED') || raw.includes('403')) {
    return {
      status: 403,
      message: 'Please check that your GEMINI_API_KEY is configured in Settings > Secrets.',
    };
  }
  if (raw.includes('RESOURCE_EXHAUSTED') || raw.includes('429')) {
    return {
      status: 429,
      message: 'AI rate limit reached. Please wait a moment and try again, or upgrade your API key in Settings > Secrets.',
    };
  }
  if (raw.includes('JSON')) {
    return {
      status: 502,
      message: 'The AI returned an incomplete structure. Try reducing question count or simplifying the input.',
    };
  }
  return {
    status: 500,
    message: raw || 'An unexpected error occurred while processing the assignment.',
  };
}

interface AttachmentPayload {
  mimeType: string;
  base64Data: string;
  fileName: string;
}

function buildMultimodalInput(promptText: string, attachment?: AttachmentPayload | null) {
  if (!attachment || !attachment.base64Data || !attachment.mimeType) {
    return promptText;
  }
  const allowedImageTypes = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];
  const contentType = allowedImageTypes.includes(attachment.mimeType)
    ? 'image'
    : attachment.mimeType === 'application/pdf'
      ? 'document'
      : null;

  if (!contentType) {
    return promptText;
  }

  return [
    {
      type: contentType as 'image' | 'document',
      mime_type: attachment.mimeType,
      data: attachment.base64Data,
    },
    {
      type: 'text' as const,
      text: promptText,
    },
  ];
}

const assignmentSchema = {
  type: 'object',
  properties: {
    title: { type: 'string', description: 'Concise assignment title (max 120 chars).' },
    subject: { type: 'string', description: 'Academic subject area (e.g. Biology, World History).' },
    gradeLevel: { type: 'string', description: 'Appropriate level (e.g. High School, Undergraduate).' },
    sourceSummary: {
      type: 'string',
      description: 'Clear 2-4 sentence executive summary of the topic or reading material analyzed.',
    },
    mcqs: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          prompt: { type: 'string', description: 'The multiple-choice question text.' },
          options: {
            type: 'array',
            items: { type: 'string' },
            description: 'Exactly 4 distinct, realistic answer choices (no A./B./C./D. prefixes).',
          },
          correctIndex: {
            type: 'integer',
            description: 'Zero-based index (0, 1, 2, or 3) of the single correct option.',
          },
          explanation: {
            type: 'string',
            description: 'Concise rationale explaining why the correct answer is right and distractors fail.',
          },
          points: { type: 'integer', description: 'Point value (typically 2).' },
        },
        required: ['prompt', 'options', 'correctIndex', 'explanation', 'points'],
      },
    },
    shortAnswers: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          prompt: { type: 'string', description: 'Short-answer question text.' },
          sampleAnswer: {
            type: 'string',
            description: 'Complete, clear model answer written at an appropriate academic level.',
          },
          rubric: {
            type: 'string',
            description: 'Grading criteria listing the exact key concepts required for full credit.',
          },
          points: { type: 'integer', description: 'Point value (typically 5).' },
        },
        required: ['prompt', 'sampleAnswer', 'rubric', 'points'],
      },
    },
  },
  required: ['title', 'subject', 'gradeLevel', 'sourceSummary', 'mcqs', 'shortAnswers'],
};

const gradeSchema = {
  type: 'object',
  properties: {
    overallFeedback: {
      type: 'string',
      description: 'Concise, encouraging 2-3 sentence summary of student mastery and next study focus.',
    },
    shortGrades: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          questionId: { type: 'string' },
          earnedPoints: { type: 'number', description: 'Score awarded between 0 and max points.' },
          maxPoints: { type: 'number' },
          status: { type: 'string', description: 'One of: correct, partial, incorrect' },
          feedback: {
            type: 'string',
            description: 'Specific feedback explaining what was accurate and what key rubric point was missing.',
          },
        },
        required: ['questionId', 'earnedPoints', 'maxPoints', 'status', 'feedback'],
      },
    },
  },
  required: ['overallFeedback', 'shortGrades'],
};

function sanitizeAssignmentOutput(raw: Record<string, unknown>, fallbackTitle: string) {
  const rawMcqs = Array.isArray(raw.mcqs) ? raw.mcqs.slice(0, 20) : [];
  const rawShorts = Array.isArray(raw.shortAnswers) ? raw.shortAnswers.slice(0, 15) : [];

  const mcqs = rawMcqs.map((item, idx) => {
    const q = item as Record<string, unknown>;
    const rawOpts = Array.isArray(q.options) ? q.options.map((o) => String(o).trim().slice(0, 300)) : [];
    while (rawOpts.length < 4) {
      rawOpts.push(`Option ${String.fromCharCode(65 + rawOpts.length)}`);
    }
    const correctIdxNum = Number(q.correctIndex);
    const correctIndex = Number.isInteger(correctIdxNum) && correctIdxNum >= 0 && correctIdxNum <= 3 ? correctIdxNum : 0;
    const pts = Math.max(1, Math.min(20, Math.round(Number(q.points) || 2)));
    return {
      id: `mcq-${idx + 1}`,
      prompt: String(q.prompt || `Question ${idx + 1}`).trim().slice(0, 1000),
      options: rawOpts.slice(0, 4),
      correctIndex,
      explanation: String(q.explanation || 'Review the core concept from the topic summary.').trim().slice(0, 1200),
      points: pts,
    };
  });

  const shortAnswers = rawShorts.map((item, idx) => {
    const q = item as Record<string, unknown>;
    const pts = Math.max(1, Math.min(50, Math.round(Number(q.points) || 5)));
    return {
      id: `sa-${idx + 1}`,
      prompt: String(q.prompt || `Short answer ${idx + 1}`).trim().slice(0, 1000),
      sampleAnswer: String(q.sampleAnswer || '').trim().slice(0, 1500),
      rubric: String(q.rubric || 'Award full points for naming the central concept accurately with brief supporting reasoning.').trim().slice(0, 1000),
      points: pts,
    };
  });

  return {
    title: String(raw.title || fallbackTitle).trim().slice(0, 160),
    subject: String(raw.subject || 'General Studies').trim().slice(0, 80),
    gradeLevel: String(raw.gradeLevel || 'High School').trim().slice(0, 60),
    sourceSummary: String(raw.sourceSummary || '').trim().slice(0, 1500),
    mcqs,
    shortAnswers,
  };
}

app.post('/api/generate', async (req: Request, res: Response) => {
  try {
    const {
      topic = '',
      gradeLevel = 'High School',
      difficulty = 'Intermediate',
      mcqCount = 5,
      shortAnswerCount = 3,
      modelTier = 'economy',
      modelId = MODEL_NAME,
      thinkingLevel,
      outputLanguage = 'English',
      questionStyle = 'Balanced',
      attachment = null,
    } = req.body ?? {};

    const cleanTopic = String(topic).trim().slice(0, 18000);
    if (!cleanTopic && !attachment?.base64Data) {
      res.status(400).json({ error: 'Please provide a topic, reading passage, or upload a study file.' });
      return;
    }

    const safeMcqCount = Math.max(0, Math.min(15, Math.round(Number(mcqCount) || 0)));
    const safeShortCount = Math.max(0, Math.min(10, Math.round(Number(shortAnswerCount) || 0)));
    if (safeMcqCount === 0 && safeShortCount === 0) {
      res.status(400).json({ error: 'Request at least 1 multiple-choice or short-answer question.' });
      return;
    }

    const resolvedModel = sanitizeModelId(modelId);
    const resolvedThinking = sanitizeThinkingLevel(resolvedModel, thinkingLevel, modelTier);
    const cleanLanguage = String(outputLanguage || 'English').trim().slice(0, 40);
    const cleanStyle = String(questionStyle || 'Balanced').trim().slice(0, 60);

    const promptText = [
      `Read the following topic or study material carefully and generate a complete, ready-to-use assignment with accurate answers and grading rubrics.`,
      `Target Grade Level: ${String(gradeLevel).slice(0, 60)}`,
      `Difficulty: ${String(difficulty).slice(0, 40)}`,
      `Question Style / Bloom's Focus: ${cleanStyle}`,
      `Output Language: ${cleanLanguage}`,
      `Required Multiple-Choice Questions: exactly ${safeMcqCount}`,
      `Required Short-Answer Questions: exactly ${safeShortCount}`,
      cleanTopic ? `\nTopic / Reading Material:\n${cleanTopic}` : '\nAnalyze the attached document/image carefully and base all questions directly on it.',
    ].join('\n');

    const interaction = await ai.interactions.create({
      model: resolvedModel,
      input: buildMultimodalInput(promptText, attachment),
      system_instruction:
        `You are an experienced classroom educator and curriculum designer. Create clear, unambiguous, factually rigorous multiple-choice and short-answer questions directly grounded in the provided topic or document. Write all generated content in ${cleanLanguage}. Never include A./B./C./D. prefixes inside option strings. Keep explanations and rubrics concise, practical, and accurate.`,
      generation_config: {
        thinking_level: resolvedThinking,
      },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: assignmentSchema,
      },
      store: false,
    });

    const outputText = interaction.output_text?.trim() || '{}';
    const parsed = JSON.parse(outputText) as Record<string, unknown>;
    const normalized = sanitizeAssignmentOutput(parsed, cleanTopic.slice(0, 60) || 'Generated Assignment');
    const estimatedCostUsd = estimateCostUsd(promptText, outputText, Boolean(attachment?.base64Data), resolvedModel);

    res.json({
      ...normalized,
      mode: 'generated',
      modelTier: resolvedThinking === 'high' ? 'deep' : 'economy',
      estimatedCostUsd,
    });
  } catch (error) {
    const mapped = mapGeminiError(error);
    res.status(mapped.status).json({ error: mapped.message });
  }
});

app.post('/api/solve', async (req: Request, res: Response) => {
  try {
    const {
      content = '',
      gradeLevel = 'Auto-Detect',
      modelTier = 'economy',
      modelId = MODEL_NAME,
      thinkingLevel,
      outputLanguage = 'English',
      attachment = null,
    } = req.body ?? {};

    const cleanContent = String(content).trim().slice(0, 20000);
    if (!cleanContent && !attachment?.base64Data) {
      res.status(400).json({ error: 'Please paste assignment questions or upload an image/PDF of your worksheet.' });
      return;
    }

    const resolvedModel = sanitizeModelId(modelId);
    const resolvedThinking = sanitizeThinkingLevel(resolvedModel, thinkingLevel, modelTier);
    const cleanLanguage = String(outputLanguage || 'English').trim().slice(0, 40);

    const promptText = [
      `Read the attached assignment or pasted questions thoroughly. Identify the core topic, extract every multiple-choice question (MCQ) and every short-answer question present, and solve every single question accurately with clear explanations and concise grading rubrics.`,
      `If an MCQ in the source has fewer or more than 4 options, normalize cleanly to the 4 most relevant options preserving the true correct answer. If the source contains only a passage or topic prompt without explicit questions, infer and answer the implied assignment questions cleanly.`,
      `Preferred Explanation Level: ${String(gradeLevel).slice(0, 60)}`,
      `Output Language: ${cleanLanguage}`,
      cleanContent ? `\nAssignment Content:\n${cleanContent}` : '\nExtract and solve all questions visible in the attached image or PDF document.',
    ].join('\n');

    const interaction = await ai.interactions.create({
      model: resolvedModel,
      input: buildMultimodalInput(promptText, attachment),
      system_instruction:
        `You are a precise academic tutor and automated assignment solver. Carefully read every question and source detail before answering. Write all explanations and model answers in ${cleanLanguage}. Double-check calculations, logic, grammar, and factual accuracy. Strip option labels like "A)" or "B." from option strings. Provide direct, student-ready short answers and clear conceptual explanations.`,
      generation_config: {
        thinking_level: resolvedThinking,
      },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: assignmentSchema,
      },
      store: false,
    });

    const outputText = interaction.output_text?.trim() || '{}';
    const parsed = JSON.parse(outputText) as Record<string, unknown>;
    const normalized = sanitizeAssignmentOutput(parsed, 'Solved Assignment');
    const estimatedCostUsd = estimateCostUsd(promptText, outputText, Boolean(attachment?.base64Data), resolvedModel);

    res.json({
      ...normalized,
      mode: 'solved',
      modelTier: resolvedThinking === 'high' ? 'deep' : 'economy',
      estimatedCostUsd,
    });
  } catch (error) {
    const mapped = mapGeminiError(error);
    res.status(mapped.status).json({ error: mapped.message });
  }
});

app.post('/api/grade', async (req: Request, res: Response) => {
  try {
    const {
      assignmentTitle = 'Assignment',
      mcqs = [],
      shortAnswers = [],
      mcqResponses = [],
      shortResponses = [],
      modelTier = 'economy',
    } = req.body ?? {};

    const safeMcqs = Array.isArray(mcqs) ? mcqs.slice(0, 20) : [];
    const safeShorts = Array.isArray(shortAnswers) ? shortAnswers.slice(0, 15) : [];
    const mcqMap = new Map<string, number>();
    for (const r of Array.isArray(mcqResponses) ? mcqResponses : []) {
      if (r && typeof r.questionId === 'string') {
        mcqMap.set(r.questionId, Number(r.selectedIndex));
      }
    }
    const shortMap = new Map<string, string>();
    for (const r of Array.isArray(shortResponses) ? shortResponses : []) {
      if (r && typeof r.questionId === 'string') {
        shortMap.set(r.questionId, String(r.answer || '').slice(0, 2000));
      }
    }

    // Deterministic MCQ grading
    let totalScore = 0;
    let maxScore = 0;
    const itemGrades: Array<{
      questionId: string;
      type: 'mcq' | 'short';
      earnedPoints: number;
      maxPoints: number;
      status: 'correct' | 'partial' | 'incorrect';
      feedback: string;
    }> = [];

    for (const rawQ of safeMcqs) {
      const q = rawQ as { id: string; prompt: string; options: string[]; correctIndex: number; explanation: string; points: number };
      const pts = Math.max(1, Number(q.points) || 2);
      maxScore += pts;
      const selected = mcqMap.has(q.id) ? mcqMap.get(q.id)! : -1;
      const isCorrect = selected === q.correctIndex;
      if (isCorrect) totalScore += pts;
      const correctLetter = String.fromCharCode(65 + q.correctIndex);
      itemGrades.push({
        questionId: q.id,
        type: 'mcq',
        earnedPoints: isCorrect ? pts : 0,
        maxPoints: pts,
        status: isCorrect ? 'correct' : 'incorrect',
        feedback: isCorrect
          ? `Correct (${correctLetter}). ${q.explanation || ''}`.trim()
          : `Expected ${correctLetter}: ${q.options?.[q.correctIndex] || ''}. ${q.explanation || ''}`.trim(),
      });
    }

    let overallFeedback =
      safeMcqs.length > 0
        ? `Multiple-choice section scored ${totalScore}/${maxScore}.`
        : 'Submission recorded.';

    // AI grading for short answers against rubric
    if (safeShorts.length > 0) {
      const gradingPayload = safeShorts.map((rawQ) => {
        const q = rawQ as { id: string; prompt: string; sampleAnswer: string; rubric: string; points: number };
        const pts = Math.max(1, Number(q.points) || 5);
        maxScore += pts;
        return {
          questionId: q.id,
          prompt: q.prompt,
          sampleAnswer: q.sampleAnswer,
          rubric: q.rubric,
          maxPoints: pts,
          studentAnswer: shortMap.get(q.id) || '(No answer submitted)',
        };
      });

      const promptText = [
        `Grade the following student short-answer responses for "${String(assignmentTitle).slice(0, 120)}" fairly and constructively using each question's sample answer and rubric.`,
        `Award partial credit when key concepts are partially accurate. Return exact questionId strings and clamp earnedPoints between 0 and maxPoints.`,
        `\nQuestions & Student Responses:\n${JSON.stringify(gradingPayload, null, 2)}`,
      ].join('\n');

      const interaction = await ai.interactions.create({
        model: MODEL_NAME,
        input: promptText,
        system_instruction:
          'You are a fair, supportive, detail-oriented educator grading student short-answer responses against an explicit rubric. Recognize valid paraphrasing and synonyms; award zero points for blank or irrelevant responses.',
        generation_config: {
          thinking_level: getThinkingLevel(modelTier),
        },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: gradeSchema,
        },
        store: false,
      });

      const outputText = interaction.output_text?.trim() || '{}';
      const parsed = JSON.parse(outputText) as {
        overallFeedback?: string;
        shortGrades?: Array<{
          questionId: string;
          earnedPoints: number;
          maxPoints: number;
          status: string;
          feedback: string;
        }>;
      };

      const gradeById = new Map(
        (Array.isArray(parsed.shortGrades) ? parsed.shortGrades : []).map((g) => [g.questionId, g])
      );

      for (const item of gradingPayload) {
        const g = gradeById.get(item.questionId);
        const rawEarned = g ? Number(g.earnedPoints) : 0;
        const clamped = Math.max(0, Math.min(item.maxPoints, Math.round(rawEarned * 2) / 2));
        totalScore += clamped;
        const derivedStatus: 'correct' | 'partial' | 'incorrect' =
          clamped >= item.maxPoints ? 'correct' : clamped > 0 ? 'partial' : 'incorrect';
        itemGrades.push({
          questionId: item.questionId,
          type: 'short',
          earnedPoints: clamped,
          maxPoints: item.maxPoints,
          status: derivedStatus,
          feedback: String(g?.feedback || 'Reviewed against rubric.').trim().slice(0, 600),
        });
      }

      if (parsed.overallFeedback) {
        overallFeedback = String(parsed.overallFeedback).trim().slice(0, 1500);
      }
    } else if (maxScore > 0) {
      const pct = Math.round((totalScore / maxScore) * 100);
      overallFeedback =
        pct >= 85
          ? `Strong work scoring ${totalScore}/${maxScore} (${pct}%). All core concepts look solid.`
          : pct >= 60
            ? `Solid progress scoring ${totalScore}/${maxScore} (${pct}%). Review the missed explanations below.`
            : `Scored ${totalScore}/${maxScore} (${pct}%). Revisit the topic summary and explanations before retrying.`;
    }

    res.json({
      totalScore: Math.round(totalScore * 2) / 2,
      maxScore,
      overallFeedback,
      itemGrades,
    });
  } catch (error) {
    const mapped = mapGeminiError(error);
    res.status(mapped.status).json({ error: mapped.message });
  }
});

// ---- Chrome Extension Companion Route (CORS-enabled for external Chrome tabs) ----
const domSolveSchema = {
  type: 'object',
  properties: {
    answers: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          type: { type: 'string', description: 'mcq, checkbox, or short' },
          selectedOptionIndex: {
            type: 'integer',
            description: 'Zero-based index of the correct MCQ/rating option (-1 for short answers or checkboxes).',
          },
          selectedOptionIndices: {
            type: 'array',
            items: { type: 'integer' },
            description: 'Zero-based indices to check for checkbox groups (empty array if none apply).',
          },
          textAnswer: {
            type: 'string',
            description: 'Direct, concise answer or reviewer justification text for text inputs.',
          },
          reason: {
            type: 'string',
            description: 'Brief 1-sentence rationale.',
          },
        },
        required: ['id', 'type', 'selectedOptionIndex', 'selectedOptionIndices', 'textAnswer', 'reason'],
      },
    },
  },
  required: ['answers'],
};

app.options('/api/solve-dom', (_req: Request, res: Response) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.status(204).end();
});

app.post('/api/solve-dom', async (req: Request, res: Response) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  try {
    const {
      topicContext = '',
      questions = [],
      modelTier = 'economy',
      modelId = MODEL_NAME,
      fastMode = true,
      platformProfile = 'general',
      rubricGuidelines = '',
    } = req.body ?? {};
    const safeContext = String(topicContext).trim().slice(0, 14000);
    const safeQuestions = Array.isArray(questions) ? questions.slice(0, 30) : [];
    const safeGuidelines = String(rubricGuidelines || '').trim().slice(0, 3000);

    if (safeQuestions.length === 0) {
      res.status(400).json({ error: 'No questions or rating controls were detected on the page.' });
      return;
    }

    const isRatedAi = platformProfile === 'rated_ai';
    const resolvedModel = sanitizeModelId(modelId);
    const thinkingLevel = sanitizeThinkingLevel(
      resolvedModel,
      modelTier === 'deep' ? 'high' : fastMode ? 'minimal' : 'low'
    );

    const promptText = [
      isRatedAi
        ? 'You are completing an AI response evaluation / rating form. Carefully read the prompt, Response A/B (if present), and rubric criteria before selecting ratings, flagging issue checkboxes, and writing a concrete evidence-based justification.'
        : 'Read the topic context and answer every question accurately and concisely.',
      'For each "mcq" item (including radio buttons, ARIA radiogroups, and 1-5 rating scales), return its exact id, type "mcq", zero-based selectedOptionIndex, empty selectedOptionIndices [], and a crisp 1-sentence reason.',
      'For each "checkbox" item, return its exact id, type "checkbox", selectedOptionIndex -1, selectedOptionIndices with every zero-based index that clearly applies (or [] if none), and a crisp 1-sentence reason.',
      'For each "short" item (textareas, text inputs, contenteditable justifications), return its exact id, type "short", selectedOptionIndex -1, selectedOptionIndices [], direct 2-3 sentence textAnswer ready to type, and a crisp 1-sentence reason.',
      safeGuidelines ? `\nCustom Evaluation Rubric / Guidelines:\n${safeGuidelines}` : '',
      safeContext ? `\nPage Context:\n${safeContext}` : '',
      `\nDetected Controls & Questions:\n${JSON.stringify(safeQuestions)}`,
    ]
      .filter(Boolean)
      .join('\n');

    const interaction = await ai.interactions.create({
      model: resolvedModel,
      input: promptText,
      system_instruction: isRatedAi
        ? 'You are a meticulous AI quality evaluator and rubric reviewer. Check factual accuracy, hallucinations, instruction following, formatting, tone, and safety objectively. Never hallucinate issues; only check issue flags directly supported by the text. Keep justifications concise and specific.'
        : 'You are a fast, accurate browser assignment assistant. Answer MCQs, checkboxes, and short-answer questions directly from the provided topic context and established knowledge. Keep reasons brief and return exact matching item IDs.',
      generation_config: {
        thinking_level: thinkingLevel,
      },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: domSolveSchema,
      },
      store: false,
    });

    const outputText = interaction.output_text?.trim() || '{"answers":[]}';
    const parsed = JSON.parse(outputText) as { answers?: unknown[] };
    res.json({
      answers: Array.isArray(parsed.answers) ? parsed.answers : [],
      estimatedCostUsd: estimateCostUsd(promptText, outputText, false, resolvedModel),
    });
  } catch (error) {
    const mapped = mapGeminiError(error);
    res.status(mapped.status).json({ error: mapped.message });
  }
});

// ---- Rated AI Side-by-Side Rubric Evaluation Endpoint ----
const ratedEvalSchema = {
  type: 'object',
  properties: {
    preference: {
      type: 'string',
      description: 'One of: A_much, A_slightly, tie, B_slightly, B_much',
    },
    scoresA: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          dimension: { type: 'string' },
          score: { type: 'integer', description: 'Integer from 1 (poor) to 5 (excellent).' },
        },
        required: ['dimension', 'score'],
      },
    },
    scoresB: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          dimension: { type: 'string' },
          score: { type: 'integer', description: 'Integer from 1 (poor) to 5 (excellent).' },
        },
        required: ['dimension', 'score'],
      },
    },
    flaggedIssuesA: {
      type: 'array',
      items: { type: 'string' },
      description: 'Exact issue tag strings that apply to Response A.',
    },
    flaggedIssuesB: {
      type: 'array',
      items: { type: 'string' },
      description: 'Exact issue tag strings that apply to Response B.',
    },
    justification: {
      type: 'string',
      description: 'Clear 2-4 sentence evidence-backed justification comparing Response A and Response B.',
    },
  },
  required: ['preference', 'scoresA', 'scoresB', 'flaggedIssuesA', 'flaggedIssuesB', 'justification'],
};

app.options('/api/evaluate-rated', (_req: Request, res: Response) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.status(204).end();
});

app.post('/api/evaluate-rated', async (req: Request, res: Response) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  try {
    const {
      userPrompt = '',
      responseA = '',
      responseB = '',
      rubric = '',
      dimensions = ['Accuracy', 'Clarity', 'Instruction Following', 'Safety'],
      issueTags = ['Hallucination', 'Incomplete', 'Wrong logic', 'Too verbose', 'Tone issue'],
      modelId = MODEL_NAME,
      thinkingLevel,
      fastMode = true,
    } = req.body ?? {};

    const cleanPrompt = String(userPrompt).trim().slice(0, 6000);
    const cleanA = String(responseA).trim().slice(0, 8000);
    const cleanB = String(responseB).trim().slice(0, 8000);
    if (!cleanPrompt || !cleanA || !cleanB) {
      res.status(400).json({ error: 'Prompt, Response A, and Response B are all required for evaluation.' });
      return;
    }

    const safeDimensions = (Array.isArray(dimensions) ? dimensions : [])
      .map((d) => String(d).trim())
      .filter(Boolean)
      .slice(0, 8);
    const safeIssues = (Array.isArray(issueTags) ? issueTags : [])
      .map((t) => String(t).trim())
      .filter(Boolean)
      .slice(0, 12);

    const resolvedModel = sanitizeModelId(modelId);
    const resolvedThinking = sanitizeThinkingLevel(
      resolvedModel,
      thinkingLevel ?? (fastMode ? 'minimal' : 'low')
    );

    const promptText = [
      'Evaluate Response A and Response B side-by-side against the user prompt and rubric guidelines.',
      `Score every dimension on a 1–5 integer scale (1 = poor, 3 = acceptable, 5 = excellent): ${safeDimensions.join(', ')}.`,
      `Flag ONLY applicable issues using these exact strings: ${safeIssues.join(', ')}. Leave empty if none apply.`,
      'Choose preference strictly from: A_much, A_slightly, tie, B_slightly, B_much.',
      'Write a crisp, objective 2–4 sentence justification citing specific facts or flaws from A and B.',
      rubric ? `\nTask Rubric / Guidelines:\n${String(rubric).trim().slice(0, 2500)}` : '',
      `\nUser Prompt:\n${cleanPrompt}`,
      `\nResponse A:\n${cleanA}`,
      `\nResponse B:\n${cleanB}`,
    ]
      .filter(Boolean)
      .join('\n');

    const interaction = await ai.interactions.create({
      model: resolvedModel,
      input: promptText,
      system_instruction:
        'You are an impartial, high-accuracy AI evaluator scoring side-by-side model outputs. Reward factual correctness, clear reasoning, instruction following, conciseness, and safe tone. Penalize hallucinations, edge-case bugs, evasiveness, or unnecessary filler.',
      generation_config: { thinking_level: resolvedThinking },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: ratedEvalSchema,
      },
      store: false,
    });

    const outputText = interaction.output_text?.trim() || '{}';
    const parsed = JSON.parse(outputText) as {
      preference?: string;
      scoresA?: Array<{ dimension: string; score: number }>;
      scoresB?: Array<{ dimension: string; score: number }>;
      flaggedIssuesA?: string[];
      flaggedIssuesB?: string[];
      justification?: string;
    };

    const allowedPrefs = new Set(['A_much', 'A_slightly', 'tie', 'B_slightly', 'B_much']);
    const preference = allowedPrefs.has(String(parsed.preference)) ? String(parsed.preference) : 'tie';

    const normalizeScores = (arr?: Array<{ dimension: string; score: number }>) => {
      const map: Record<string, number> = {};
      for (const dim of safeDimensions) {
        const hit = (Array.isArray(arr) ? arr : []).find(
          (x) => String(x?.dimension || '').toLowerCase() === dim.toLowerCase()
        );
        const raw = Number(hit?.score);
        map[dim] = Number.isFinite(raw) ? Math.max(1, Math.min(5, Math.round(raw))) : 3;
      }
      return map;
    };

    const filterTags = (arr?: string[]) =>
      (Array.isArray(arr) ? arr : [])
        .map((t) => String(t).trim())
        .filter((t) => safeIssues.includes(t));

    res.json({
      preference,
      scoresA: normalizeScores(parsed.scoresA),
      scoresB: normalizeScores(parsed.scoresB),
      flaggedIssuesA: filterTags(parsed.flaggedIssuesA),
      flaggedIssuesB: filterTags(parsed.flaggedIssuesB),
      justification: String(parsed.justification || '').trim().slice(0, 1500),
      estimatedCostUsd: estimateCostUsd(promptText, outputText, false, resolvedModel),
      modelId: resolvedModel,
    });
  } catch (error) {
    const mapped = mapGeminiError(error);
    res.status(mapped.status).json({ error: mapped.message });
  }
});

// ---- Right Side-Panel Chat Assistant ----
app.post('/api/pilot-chat', async (req: Request, res: Response) => {
  try {
    const {
      message = '',
      history = [],
      topicContext = '',
      answersSummary = '',
      modelTier = 'economy',
      modelId = MODEL_NAME,
      thinkingLevel,
      useSearch = false,
      systemInstruction = '',
    } = req.body ?? {};

    const cleanMessage = String(message).trim().slice(0, 2000);
    if (!cleanMessage) {
      res.status(400).json({ error: 'Please enter a message.' });
      return;
    }

    const resolvedModel = sanitizeModelId(modelId);
    const resolvedThinking = sanitizeThinkingLevel(
      resolvedModel,
      thinkingLevel,
      modelTier === 'deep' ? 'deep' : 'economy'
    );

    const safeHistory = Array.isArray(history) ? history.slice(-8) : [];
    const transcriptLines = safeHistory
      .map((m: { role?: string; text?: string }) =>
        `${m?.role === 'assistant' ? 'Assistant' : 'User'}: ${String(m?.text || '').slice(0, 800)}`
      )
      .join('\n');

    const promptText = [
      topicContext ? `Active Topic & Questions:\n${String(topicContext).slice(0, 6000)}` : '',
      answersSummary ? `\nCurrent Filled Answers:\n${String(answersSummary).slice(0, 2500)}` : '',
      transcriptLines ? `\nRecent Conversation:\n${transcriptLines}` : '',
      `\nUser Question: ${cleanMessage}`,
    ]
      .filter(Boolean)
      .join('\n');

    const defaultInstruction =
      'You are the QuillMark side-panel assistant embedded beside the user\'s assignment view. Give clear, concise, practical answers grounded in the active topic and questions. Use short paragraphs or crisp bullets (max 180 words unless asked for more).';

    const interaction = await ai.interactions.create({
      model: resolvedModel,
      input: promptText,
      system_instruction: String(systemInstruction || '').trim().slice(0, 2000) || defaultInstruction,
      generation_config: {
        thinking_level: resolvedThinking,
      },
      ...(useSearch ? { tools: [{ type: 'google_search' as const }] } : {}),
      store: false,
    });

    const sources = extractCitations(interaction.steps);

    res.json({
      reply: interaction.output_text?.trim() || 'I could not generate a response. Please try again.',
      sources,
      modelId: resolvedModel,
    });
  } catch (error) {
    const mapped = mapGeminiError(error);
    res.status(mapped.status).json({ error: mapped.message });
  }
});

// ---- AI Studio Streaming Workspace (Competes with Claude, AI Studio, Gemini AI, ChatGPT) ----
function buildStudioSystemInstruction(
  customInstruction: string,
  responseLength: string,
  outputMode: string
): string {
  const lengthHint =
    responseLength === 'concise'
      ? 'Keep responses concise, direct, and scannable with minimal filler.'
      : responseLength === 'comprehensive'
        ? 'Provide thorough, well-structured depth with examples, nuances, and edge cases.'
        : 'Give balanced, clear answers with strong structure and practical detail.';

  const modeHint =
    outputMode === 'artifact'
      ? 'When producing a standalone deliverable (web UI, SVG diagram, study guide, quiz, chart, or script), output a single complete, self-contained fenced code block (```html, ```svg, ```markdown, ```python, ```json, etc.) so the user can preview it directly in the Canvas pane. Keep prose outside the code block brief.'
      : outputMode === 'json'
        ? 'Return valid JSON matching the requested schema.'
        : 'Format responses cleanly with Markdown headings, lists, tables, and fenced code blocks when helpful.';

  const base = String(customInstruction || '').trim().slice(0, 4000) ||
    'You are QuillMark Studio, a high-capability AI workspace for students, educators, developers, and researchers. Be accurate, transparent about uncertainty, and immediately useful.';

  return `${base}\n\n${lengthHint}\n${modeHint}`;
}

function buildStudioPrompt(
  message: string,
  history: Array<{ role?: string; text?: string }>,
  urls: string[]
): string {
  const safeHistory = Array.isArray(history) ? history.slice(-14) : [];
  const transcript = safeHistory
    .map((m) => `${m?.role === 'assistant' ? 'Assistant' : 'User'}: ${String(m?.text || '').slice(0, 6000)}`)
    .join('\n\n');

  const urlBlock = urls.length > 0 ? `Reference URLs to read:\n${urls.join('\n')}` : '';

  return [
    urlBlock,
    transcript ? `Conversation so far:\n${transcript}` : '',
    safeHistory.length > 0 ? `Current user message:\n${message}` : message,
  ]
    .filter(Boolean)
    .join('\n\n');
}

app.post('/api/studio/chat', async (req: Request, res: Response) => {
  const startTime = Date.now();
  const {
    message = '',
    history = [],
    modelId = MODEL_NAME,
    thinkingLevel = 'low',
    systemInstruction = '',
    responseLength = 'balanced',
    outputMode = 'chat',
    jsonSchemaText = '',
    useSearch = false,
    useUrlContext = false,
    urls = [],
    seed,
    attachment = null,
  } = req.body ?? {};

  const cleanMessage = String(message).trim().slice(0, 24000);
  if (!cleanMessage && !attachment?.base64Data) {
    res.status(400).json({ error: 'Please enter a prompt or attach a file.' });
    return;
  }

  const resolvedModel = sanitizeModelId(modelId);
  const resolvedThinking = sanitizeThinkingLevel(resolvedModel, thinkingLevel);
  const safeUrls = (Array.isArray(urls) ? urls : [])
    .map((u) => String(u || '').trim())
    .filter((u) => /^https?:\/\//i.test(u))
    .slice(0, 5);

  const builtTools: Array<{ type: 'google_search' } | { type: 'url_context' }> = [];
  if (useSearch) builtTools.push({ type: 'google_search' });
  if (useUrlContext || safeUrls.length > 0) builtTools.push({ type: 'url_context' });

  const promptText = buildStudioPrompt(
    cleanMessage || 'Analyze the attached image or document thoroughly.',
    history,
    safeUrls
  );
  const sysInstr = buildStudioSystemInstruction(systemInstruction, responseLength, outputMode);
  const parsedSeed =
    seed !== undefined && seed !== null && String(seed).trim() !== '' && Number.isFinite(Number(seed))
      ? Math.round(Number(seed))
      : undefined;

  // Validate optional JSON schema before starting SSE stream
  let parsedJsonSchema: Record<string, unknown> | undefined;
  const wantsJson = outputMode === 'json' && builtTools.length === 0;
  if (wantsJson && String(jsonSchemaText || '').trim()) {
    try {
      const candidate = JSON.parse(String(jsonSchemaText));
      if (candidate && typeof candidate === 'object' && !Array.isArray(candidate)) {
        parsedJsonSchema = candidate as Record<string, unknown>;
      }
    } catch {
      res.status(400).json({ error: 'Invalid JSON Schema syntax. Check commas, quotes, and braces.' });
      return;
    }
  }

  // Configure Server-Sent Events
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  const writeEvent = (payload: Record<string, unknown>) => {
    if (!res.writableEnded) {
      res.write(`data: ${JSON.stringify(payload)}\n\n`);
    }
  };

  let clientClosed = false;
  req.on('close', () => {
    clientClosed = true;
  });

  writeEvent({
    type: 'meta',
    model: resolvedModel,
    thinkingLevel: resolvedThinking,
  });

  try {
    const genConfig: { thinking_level: AllowedThinkingLevel; seed?: number } = {
      thinking_level: resolvedThinking,
    };
    if (parsedSeed !== undefined) genConfig.seed = parsedSeed;

    const multimodalInput = buildMultimodalInput(promptText, attachment);

    if (wantsJson) {
      const interaction = await ai.interactions.create({
        model: resolvedModel,
        input: multimodalInput,
        system_instruction: sysInstr,
        generation_config: genConfig,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          ...(parsedJsonSchema ? { schema: parsedJsonSchema } : {}),
        },
        store: false,
      });

      const outText = interaction.output_text?.trim() || '{}';
      let pretty = outText;
      try {
        pretty = JSON.stringify(JSON.parse(outText), null, 2);
      } catch {
        // leave raw
      }
      const wrapped = `\`\`\`json\n${pretty}\n\`\`\``;
      writeEvent({ type: 'delta', text: wrapped });

      const latencyMs = Date.now() - startTime;
      writeEvent({
        type: 'done',
        latencyMs,
        estInputTokens: Math.ceil(promptText.length / 4) + (attachment?.base64Data ? 650 : 0),
        estOutputTokens: Math.ceil(wrapped.length / 4),
        estCostUsd: estimateCostUsd(promptText, wrapped, Boolean(attachment?.base64Data), resolvedModel),
      });
      res.end();
      return;
    }

    const stream = await ai.interactions.create({
      model: resolvedModel,
      input: multimodalInput,
      system_instruction: sysInstr,
      generation_config: genConfig,
      ...(builtTools.length > 0 ? { tools: builtTools } : {}),
      stream: true,
      store: false,
    });

    let fullText = '';
    const collectedSources: Array<{ url: string; title?: string }> = [];
    const seenUrls = new Set<string>();

    for await (const event of stream) {
      if (clientClosed) break;
      const ev = event as {
        event_type?: string;
        delta?: { type?: string; text?: string; content?: { type?: string; text?: string } };
        step?: { type?: string; summary?: unknown; content?: unknown[] };
        interaction?: { steps?: unknown[] };
      };

      if (ev.event_type === 'step.delta' && ev.delta) {
        if (ev.delta.type === 'text' && typeof ev.delta.text === 'string' && ev.delta.text) {
          fullText += ev.delta.text;
          writeEvent({ type: 'delta', text: ev.delta.text });
        } else if (ev.delta.type === 'thought_summary') {
          const t =
            typeof ev.delta.text === 'string'
              ? ev.delta.text
              : typeof ev.delta.content?.text === 'string'
                ? ev.delta.content.text
                : '';
          if (t) {
            writeEvent({ type: 'thought', text: t });
          }
        }
      } else if (ev.event_type === 'step.stop' && ev.step) {
        const thoughtText = extractThoughtSummaryText(ev.step);
        if (thoughtText) {
          writeEvent({ type: 'thought', text: thoughtText });
        }
        const cites = extractCitations([ev.step]);
        for (const c of cites) {
          if (!seenUrls.has(c.url)) {
            seenUrls.add(c.url);
            collectedSources.push(c);
          }
        }
      } else if (ev.event_type === 'interaction.completed' && ev.interaction?.steps) {
        const cites = extractCitations(ev.interaction.steps);
        for (const c of cites) {
          if (!seenUrls.has(c.url)) {
            seenUrls.add(c.url);
            collectedSources.push(c);
          }
        }
      }
    }

    if (collectedSources.length > 0 && !clientClosed) {
      writeEvent({ type: 'sources', sources: collectedSources });
    }

    if (!clientClosed) {
      const latencyMs = Date.now() - startTime;
      writeEvent({
        type: 'done',
        latencyMs,
        estInputTokens: Math.ceil(promptText.length / 4) + (attachment?.base64Data ? 650 : 0),
        estOutputTokens: Math.ceil(fullText.length / 4),
        estCostUsd: estimateCostUsd(promptText, fullText, Boolean(attachment?.base64Data), resolvedModel),
      });
    }
    res.end();
  } catch (error) {
    const mapped = mapGeminiError(error);
    writeEvent({ type: 'error', error: mapped.message });
    res.end();
  }
});

// ---- Side-by-Side Model Comparison ----
app.post('/api/studio/compare', async (req: Request, res: Response) => {
  try {
    const {
      message = '',
      systemInstruction = '',
      responseLength = 'balanced',
      useSearch = false,
      attachment = null,
      left = { modelId: 'gemini-3.5-flash-lite', thinkingLevel: 'minimal' },
      right = { modelId: 'gemini-4-hydrogen', thinkingLevel: 'high' },
    } = req.body ?? {};

    const cleanMessage = String(message).trim().slice(0, 16000);
    if (!cleanMessage && !attachment?.base64Data) {
      res.status(400).json({ error: 'Enter a prompt to compare two models side by side.' });
      return;
    }

    const sysInstr = buildStudioSystemInstruction(systemInstruction, responseLength, 'chat');
    const multimodalInput = buildMultimodalInput(
      cleanMessage || 'Analyze the attached image or document.',
      attachment
    );

    const runSide = async (cfg: { modelId?: string; thinkingLevel?: string }) => {
      const t0 = Date.now();
      const mId = sanitizeModelId(cfg?.modelId);
      const tLvl = sanitizeThinkingLevel(mId, cfg?.thinkingLevel);
      try {
        const interaction = await ai.interactions.create({
          model: mId,
          input: multimodalInput,
          system_instruction: sysInstr,
          generation_config: { thinking_level: tLvl },
          ...(useSearch ? { tools: [{ type: 'google_search' as const }] } : {}),
          store: false,
        });
        const text = interaction.output_text?.trim() || '';
        const sources = extractCitations(interaction.steps);
        return {
          ok: true as const,
          modelId: mId,
          thinkingLevel: tLvl,
          text,
          sources,
          latencyMs: Date.now() - t0,
          estCostUsd: estimateCostUsd(cleanMessage, text, Boolean(attachment?.base64Data), mId),
          wordCount: text ? text.split(/\s+/).length : 0,
        };
      } catch (err) {
        const mapped = mapGeminiError(err);
        return {
          ok: false as const,
          modelId: mId,
          thinkingLevel: tLvl,
          text: '',
          sources: [],
          latencyMs: Date.now() - t0,
          estCostUsd: 0,
          wordCount: 0,
          error: mapped.message,
        };
      }
    };

    const [leftResult, rightResult] = await Promise.all([runSide(left), runSide(right)]);
    res.json({ left: leftResult, right: rightResult });
  } catch (error) {
    const mapped = mapGeminiError(error);
    res.status(mapped.status).json({ error: mapped.message });
  }
});

// ---- SSRF-Safe Web Page Reader (Powers 75% Chrome Reader Mode) ----
function isSafePublicUrl(rawUrl: string): URL | null {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '0.0.0.0' ||
      host === '::1' ||
      host.startsWith('[') && (host.includes('::1') || host.includes('fe80:') || host.includes('fc00:') || host.includes('fd')) ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      host === 'metadata.google.internal' ||
      /^127\./.test(host) ||
      /^10\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^169\.254\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function decodeHtmlEntities(text: string): string {
  return text
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_m, n) => {
      const code = Number(n);
      return Number.isFinite(code) && code > 0 && code < 1114111 ? String.fromCodePoint(code) : '';
    });
}

function extractReadablePage(html: string, baseUrl: string) {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch ? decodeHtmlEntities(titleMatch[1].replace(/\s+/g, ' ').trim()).slice(0, 180) : baseUrl;

  const descMatch =
    html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)["']/i) ||
    html.match(/<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']+)["']/i);
  const description = descMatch ? decodeHtmlEntities(descMatch[1].trim()).slice(0, 320) : '';

  // Collect useful outgoing http(s) links before stripping tags
  const links: Array<{ title: string; url: string }> = [];
  const seenLinks = new Set<string>();
  const linkRegex = /<a[^>]+href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let m: RegExpExecArray | null;
  while ((m = linkRegex.exec(html)) && links.length < 12) {
    const rawHref = m[1].trim();
    if (!rawHref || rawHref.startsWith('#') || rawHref.startsWith('javascript:')) continue;
    try {
      const abs = new URL(rawHref, baseUrl);
      if ((abs.protocol === 'http:' || abs.protocol === 'https:') && !seenLinks.has(abs.href)) {
        const label = decodeHtmlEntities(m[2].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());
        if (label.length >= 3 && label.length <= 80) {
          seenLinks.add(abs.href);
          links.push({ title: label, url: abs.href });
        }
      }
    } catch {
      // ignore invalid href
    }
  }

  const cleaned = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<svg[\s\S]*?<\/svg>/gi, ' ')
    .replace(/<nav[\s\S]*?<\/nav>/gi, ' ')
    .replace(/<footer[\s\S]*?<\/footer>/gi, ' ')
    .replace(/<\/(p|div|li|h1|h2|h3|h4|h5|h6|tr|br|section|article)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ');

  const textLines = decodeHtmlEntities(cleaned)
    .split('\n')
    .map((line) => line.replace(/[ \t\r]+/g, ' ').trim())
    .filter((line) => line.length >= 25);

  const content = textLines.join('\n\n').slice(0, 16000);
  const wordCount = content ? content.split(/\s+/).filter(Boolean).length : 0;

  return {
    url: baseUrl,
    title,
    description,
    content,
    wordCount,
    readingMinutes: Math.max(1, Math.ceil(wordCount / 220)),
    links,
  };
}

async function fetchReadablePage(rawUrl: string) {
  const safeUrl = isSafePublicUrl(rawUrl);
  if (!safeUrl) {
    throw new Error('Please enter a valid public http:// or https:// web address.');
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch(safeUrl.href, {
      signal: controller.signal,
      redirect: 'follow',
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; QuillMarkReader/1.0)',
        Accept: 'text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.5',
      },
    });
    if (!response.ok) {
      throw new Error(`The page returned HTTP ${response.status}. Try pasting the text directly instead.`);
    }
    const finalSafe = isSafePublicUrl(response.url || safeUrl.href);
    if (!finalSafe) {
      throw new Error('Redirect target is not a public web address.');
    }
    const contentType = (response.headers.get('content-type') || '').toLowerCase();
    const raw = (await response.text()).slice(0, 1_500_000);
    if (contentType.includes('text/plain')) {
      const content = raw.trim().slice(0, 16000);
      const wordCount = content ? content.split(/\s+/).filter(Boolean).length : 0;
      return {
        url: finalSafe.href,
        title: finalSafe.hostname,
        description: content.slice(0, 200),
        content,
        wordCount,
        readingMinutes: Math.max(1, Math.ceil(wordCount / 220)),
        links: [],
      };
    }
    return extractReadablePage(raw, finalSafe.href);
  } finally {
    clearTimeout(timeout);
  }
}

app.post('/api/fetch-page', async (req: Request, res: Response) => {
  try {
    const rawUrl = String(req.body?.url || '').trim();
    if (!rawUrl) {
      res.status(400).json({ error: 'Please provide a URL to read.' });
      return;
    }
    const normalized = /^https?:\/\//i.test(rawUrl) ? rawUrl : `https://${rawUrl}`;
    const page = await fetchReadablePage(normalized);
    res.json(page);
  } catch (error) {
    const message =
      error instanceof Error && error.name === 'AbortError'
        ? 'The webpage took too long to respond (8s limit).'
        : error instanceof Error
          ? error.message
          : 'Could not read that webpage.';
    res.status(400).json({ error: message });
  }
});

const topicQueueSchema = {
  type: 'object',
  properties: {
    topics: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          tabLabel: { type: 'string', description: 'Short tab label like "1. Cells" (max 16 chars).' },
          title: { type: 'string', description: 'Clear topic heading.' },
          passage: { type: 'string', description: 'Concise 2-4 sentence reading passage grounded in the source.' },
          mcqs: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                prompt: { type: 'string' },
                options: { type: 'array', items: { type: 'string' } },
              },
              required: ['prompt', 'options'],
            },
          },
          shortAnswers: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                prompt: { type: 'string' },
              },
              required: ['prompt'],
            },
          },
        },
        required: ['tabLabel', 'title', 'passage', 'mcqs', 'shortAnswers'],
      },
    },
  },
  required: ['topics'],
};

app.post('/api/url-to-topics', async (req: Request, res: Response) => {
  try {
    const {
      url = '',
      sourceText = '',
      topicCount = 3,
      modelId = MODEL_NAME,
      fastMode = true,
    } = req.body ?? {};

    let combinedSource = String(sourceText || '').trim().slice(0, 14000);
    let pageTitle = '';

    if (!combinedSource && String(url || '').trim()) {
      const normalized = /^https?:\/\//i.test(String(url).trim())
        ? String(url).trim()
        : `https://${String(url).trim()}`;
      const page = await fetchReadablePage(normalized);
      pageTitle = page.title;
      combinedSource = `Title: ${page.title}\n\n${page.content}`.slice(0, 14000);
    }

    if (!combinedSource || combinedSource.length < 30) {
      res.status(400).json({ error: 'Provide a readable webpage URL or paste at least a short paragraph of notes.' });
      return;
    }

    const count = Math.max(1, Math.min(5, Number(topicCount) || 3));
    const resolvedModel = sanitizeModelId(modelId);
    const thinkingLevel = sanitizeThinkingLevel(resolvedModel, fastMode ? 'low' : 'medium');

    const prompt = `Convert the following source material into exactly ${count} focused study/assignment topics ready for an interactive multi-topic quiz queue.
Each topic must have:
- tabLabel: numbered short name (e.g. "1. Overview")
- title: clear topic title
- passage: 2-4 sentence summary passage strictly grounded in the source
- mcqs: 2 multiple-choice questions with exactly 4 distinct options each (no A./B./C./D. prefixes)
- shortAnswers: 1 concise short-answer question

Source Material:
${combinedSource}`;

    const interaction = await ai.interactions.create({
      model: resolvedModel,
      input: prompt,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: topicQueueSchema,
      },
      generation_config: {
        thinking_level: thinkingLevel,
      },
      store: false,
    });

    const parsed = JSON.parse(interaction.output_text || '{}') as {
      topics?: Array<{
        tabLabel: string;
        title: string;
        passage: string;
        mcqs: Array<{ prompt: string; options: string[] }>;
        shortAnswers: Array<{ prompt: string }>;
      }>;
    };

    const topics = (Array.isArray(parsed.topics) ? parsed.topics : []).slice(0, count).map((t, ti) => {
      const tid = `gen-${Date.now()}-${ti}`;
      return {
        id: tid,
        tabLabel: String(t.tabLabel || `${ti + 1}. Topic`).slice(0, 18),
        title: String(t.title || `Topic ${ti + 1}`).slice(0, 120),
        passage: String(t.passage || '').slice(0, 1200),
        mcqs: (Array.isArray(t.mcqs) ? t.mcqs : []).slice(0, 4).map((q, qi) => {
          const opts = (Array.isArray(q.options) ? q.options : []).map((o) => String(o)).slice(0, 4);
          while (opts.length < 4) opts.push(`Option ${String.fromCharCode(65 + opts.length)}`);
          return { id: `${tid}-m${qi + 1}`, prompt: String(q.prompt || ''), options: opts };
        }),
        shortAnswers: (Array.isArray(t.shortAnswers) ? t.shortAnswers : []).slice(0, 2).map((q, si) => ({
          id: `${tid}-s${si + 1}`,
          prompt: String(q.prompt || ''),
        })),
      };
    });

    if (topics.length === 0) {
      res.status(502).json({ error: 'Could not extract topics from that source. Try pasting more text.' });
      return;
    }

    res.json({ topics, pageTitle, modelId: resolvedModel });
  } catch (error) {
    const mapped = mapGeminiError(error);
    res.status(mapped.status).json({ error: mapped.message });
  }
});

const PORT = Number(process.env.PORT) || 3000;

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const { createServer } = await import('vite');
    const vite = await createServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      appType: 'spa',
    });

    // Vite 8 middlewareMode still injects /@vite/client targeting port 24678 even
    // when hmr/ws are false; serve a faithful no-WebSocket shim in dev preview.
    const noWsViteClient = `
const sheetsMap = new Map();
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  } else {
    style.textContent = content;
  }
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    document.head.removeChild(style);
    sheetsMap.delete(id);
  }
}
export function injectQuery(url, queryToInject) {
  if (url[0] !== '.' && url[0] !== '/') return url;
  const pathname = url.replace(/[?#].*$/, '');
  const { search, hash } = new URL(url, 'http://vite.dev');
  return pathname + '?' + queryToInject + (search ? '&' + search.slice(1) : '') + hash;
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    decline() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
export class ErrorOverlay extends HTMLElement {
  constructor() { super(); }
}
if (typeof customElements !== 'undefined' && !customElements.get('vite-error-overlay')) {
  customElements.define('vite-error-overlay', ErrorOverlay);
}
`;
    app.get('/@vite/client', (_req, res) => {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.send(noWsViteClient);
    });

    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distPath, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`QuillMark server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
