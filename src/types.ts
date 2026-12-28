export type AssignmentMode = 'generated' | 'solved';
export type ModelTier = 'economy' | 'deep';
export type StudioModelId = 'gemini-helium' | 'gemini-4-hydrogen' | 'gemini-3.5-flash-lite';
export type ThinkingLevel = 'minimal' | 'low' | 'medium' | 'high';
export type StudioOutputMode = 'chat' | 'artifact' | 'json';
export type ResponseLength = 'concise' | 'balanced' | 'comprehensive';
export type NavTab = 'automate' | 'studio' | 'autopilot' | 'library' | 'quiz' | 'pricing';

export interface GroundedSource {
  url: string;
  title?: string;
}

export interface StudioArtifact {
  id: string;
  title: string;
  language: string;
  content: string;
}

export interface StudioMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  thought?: string;
  sources?: GroundedSource[];
  attachmentName?: string;
  modelId?: StudioModelId;
  thinkingLevel?: ThinkingLevel;
  latencyMs?: number;
  estInputTokens?: number;
  estOutputTokens?: number;
  estCostUsd?: number;
  error?: string;
  createdAt: number;
}

export interface StudioThread {
  id: string;
  title: string;
  pinned?: boolean;
  updatedAt: number;
  messages: StudioMessage[];
}

export const STUDIO_MODELS: Array<{
  id: StudioModelId;
  label: string;
  shortLabel: string;
  description: string;
  supportsMinimal: boolean;
}> = [
  {
    id: 'gemini-3.5-flash-lite',
    label: 'Gemini 3.5 Flash-Lite',
    shortLabel: 'Flash-Lite',
    description: 'Fastest & lowest-cost for quick Q&A, drafts, and summaries',
    supportsMinimal: true,
  },
  {
    id: 'gemini-helium',
    label: 'Gemini Helium',
    shortLabel: 'Helium',
    description: 'Balanced multimodal intelligence, code, search, and structured JSON',
    supportsMinimal: true,
  },
  {
    id: 'gemini-4-hydrogen',
    label: 'Gemini 4 Hydrogen',
    shortLabel: 'Hydrogen',
    description: 'Strongest reasoning depth for multi-step math, essays, and architecture',
    supportsMinimal: false,
  },
];

export interface McqItem {
  id: string;
  prompt: string;
  options: string[];
  correctIndex: number;
  explanation: string;
  points: number;
}

export interface SharedMcqItem {
  id: string;
  prompt: string;
  options: string[];
  points: number;
}

export interface ShortAnswerItem {
  id: string;
  prompt: string;
  sampleAnswer: string;
  rubric: string;
  points: number;
}

export interface SharedShortAnswerItem {
  id: string;
  prompt: string;
  points: number;
}

export interface AssignmentDraft {
  id?: string;
  title: string;
  subject: string;
  gradeLevel: string;
  mode: AssignmentMode;
  sourceSummary: string;
  modelTier: ModelTier;
  estimatedCostUsd: number;
  mcqs: McqItem[];
  shortAnswers: ShortAnswerItem[];
  isShared?: boolean;
  shareCode?: string;
}

export interface AssignmentRecord extends AssignmentDraft {
  id: string;
  ownerId: string;
  ownerName: string;
  questionCount: number;
  isShared: boolean;
  shareCode: string;
  createdAt?: { seconds: number; nanoseconds: number } | null;
  updatedAt?: { seconds: number; nanoseconds: number } | null;
}

export interface SharedAssignmentRecord {
  shareCode: string;
  assignmentId: string;
  ownerId: string;
  teacherName: string;
  title: string;
  subject: string;
  gradeLevel: string;
  sourceSummary: string;
  isActive: boolean;
  mcqs: SharedMcqItem[];
  shortAnswers: SharedShortAnswerItem[];
}

export interface McqResponse {
  questionId: string;
  selectedIndex: number;
}

export interface ShortResponse {
  questionId: string;
  answer: string;
}

export interface ItemGrade {
  questionId: string;
  type: 'mcq' | 'short';
  earnedPoints: number;
  maxPoints: number;
  status: 'correct' | 'partial' | 'incorrect';
  feedback: string;
}

export interface SubmissionRecord {
  id: string;
  assignmentId: string;
  shareCode: string;
  studentId: string;
  studentName: string;
  status: 'submitted' | 'graded';
  mcqResponses: McqResponse[];
  shortResponses: ShortResponse[];
  totalScore: number;
  maxScore: number;
  overallFeedback: string;
  itemGrades: ItemGrade[];
  createdAt?: { seconds: number; nanoseconds: number } | null;
  updatedAt?: { seconds: number; nanoseconds: number } | null;
}

export interface AttachmentFile {
  fileName: string;
  mimeType: string;
  base64Data: string;
  sizeBytes: number;
}
