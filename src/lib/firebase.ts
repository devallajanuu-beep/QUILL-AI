import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getFirestore,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import type {
  AssignmentDraft,
  AssignmentRecord,
  ItemGrade,
  McqItem,
  McqResponse,
  SharedAssignmentRecord,
  ShortAnswerItem,
  ShortResponse,
  SubmissionRecord,
} from '../types';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const message = error instanceof Error ? error.message : String(error);
  const errInfo: FirestoreErrorInfo = {
    error: message,
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

export async function signInWithGoogle(): Promise<User> {
  const result = await signInWithPopup(auth, googleProvider);
  return result.user;
}

export async function signOutUser(): Promise<void> {
  await signOut(auth);
}

function makeDocId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

export function generateShareCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 6; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

function clampString(val: string | undefined | null, maxLen: number): string {
  return String(val ?? '').trim().slice(0, maxLen);
}

function sanitizeMcqsForStore(mcqs: McqItem[]): McqItem[] {
  return mcqs.slice(0, 20).map((q, idx) => {
    const opts = q.options.slice(0, 4).map((o) => clampString(o, 300) || 'Option');
    while (opts.length < 4) opts.push(`Option ${String.fromCharCode(65 + opts.length)}`);
    return {
      id: clampString(q.id || `mcq-${idx + 1}`, 32).replace(/[^a-zA-Z0-9_-]/g, ''),
      prompt: clampString(q.prompt || `Question ${idx + 1}`, 1000),
      options: opts,
      correctIndex: Math.max(0, Math.min(3, Math.round(Number(q.correctIndex) || 0))),
      explanation: clampString(q.explanation, 1200),
      points: Math.max(1, Math.min(20, Math.round(Number(q.points) || 2))),
    };
  });
}

function sanitizeShortsForStore(shorts: ShortAnswerItem[]): ShortAnswerItem[] {
  return shorts.slice(0, 15).map((q, idx) => ({
    id: clampString(q.id || `sa-${idx + 1}`, 32).replace(/[^a-zA-Z0-9_-]/g, ''),
    prompt: clampString(q.prompt || `Short answer ${idx + 1}`, 1000),
    sampleAnswer: clampString(q.sampleAnswer, 1500),
    rubric: clampString(q.rubric, 1000),
    points: Math.max(1, Math.min(50, Math.round(Number(q.points) || 5))),
  }));
}

function stripMcqs(mcqs: McqItem[]) {
  return mcqs.map((q) => ({
    id: q.id,
    prompt: q.prompt,
    options: q.options,
    points: q.points,
  }));
}

function stripShorts(shorts: ShortAnswerItem[]) {
  return shorts.map((q) => ({
    id: q.id,
    prompt: q.prompt,
    points: q.points,
  }));
}

export async function saveAssignment(
  draft: AssignmentDraft,
  user: User,
  shareImmediately = false
): Promise<{ assignmentId: string; shareCode: string }> {
  const assignmentId = draft.id || makeDocId('asg');
  const shareCode = shareImmediately
    ? draft.shareCode && /^[A-Z0-9]{6}$/.test(draft.shareCode)
      ? draft.shareCode
      : generateShareCode()
    : draft.shareCode || '';

  const mcqs = sanitizeMcqsForStore(draft.mcqs);
  const shortAnswers = sanitizeShortsForStore(draft.shortAnswers);
  const questionCount = Math.max(1, mcqs.length + shortAnswers.length);
  const ownerName = clampString(user.displayName || user.email?.split('@')[0] || 'Educator', 100);

  const assignmentRef = doc(db, 'assignments', assignmentId);
  const payload = {
    ownerId: user.uid,
    ownerName,
    title: clampString(draft.title || 'Untitled Assignment', 160),
    subject: clampString(draft.subject || 'General Studies', 80),
    gradeLevel: clampString(draft.gradeLevel || 'High School', 60),
    mode: draft.mode === 'solved' ? 'solved' : 'generated',
    sourceSummary: clampString(draft.sourceSummary, 1500),
    modelTier: draft.modelTier === 'deep' ? 'deep' : 'economy',
    estimatedCostUsd: Math.max(0, Math.min(10, Number(draft.estimatedCostUsd) || 0.0005)),
    questionCount,
    isShared: shareImmediately,
    shareCode: shareImmediately ? shareCode : '',
    mcqs,
    shortAnswers,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    if (shareImmediately) {
      const batch = writeBatch(db);
      const sharedRef = doc(db, 'sharedAssignments', shareCode);
      batch.set(assignmentRef, payload);
      batch.set(sharedRef, {
        assignmentId,
        ownerId: user.uid,
        teacherName: ownerName,
        title: payload.title,
        subject: payload.subject,
        gradeLevel: payload.gradeLevel,
        sourceSummary: payload.sourceSummary,
        isActive: true,
        mcqs: stripMcqs(mcqs),
        shortAnswers: stripShorts(shortAnswers),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
    } else {
      await setDoc(assignmentRef, payload);
    }
    return { assignmentId, shareCode: shareImmediately ? shareCode : '' };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `assignments/${assignmentId}`);
  }
}

export async function updateAssignmentContent(
  record: AssignmentRecord,
  updates: {
    title: string;
    subject: string;
    gradeLevel: string;
    sourceSummary: string;
    mcqs: McqItem[];
    shortAnswers: ShortAnswerItem[];
  }
): Promise<void> {
  const mcqs = sanitizeMcqsForStore(updates.mcqs);
  const shortAnswers = sanitizeShortsForStore(updates.shortAnswers);
  const questionCount = Math.max(1, mcqs.length + shortAnswers.length);
  const path = `assignments/${record.id}`;
  try {
    if (record.isShared && record.shareCode) {
      const batch = writeBatch(db);
      batch.update(doc(db, 'assignments', record.id), {
        title: clampString(updates.title, 160),
        subject: clampString(updates.subject, 80),
        gradeLevel: clampString(updates.gradeLevel, 60),
        sourceSummary: clampString(updates.sourceSummary, 1500),
        mcqs,
        shortAnswers,
        questionCount,
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'sharedAssignments', record.shareCode), {
        title: clampString(updates.title, 160),
        subject: clampString(updates.subject, 80),
        gradeLevel: clampString(updates.gradeLevel, 60),
        sourceSummary: clampString(updates.sourceSummary, 1500),
        mcqs: stripMcqs(mcqs),
        shortAnswers: stripShorts(shortAnswers),
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
    } else {
      await updateDoc(doc(db, 'assignments', record.id), {
        title: clampString(updates.title, 160),
        subject: clampString(updates.subject, 80),
        gradeLevel: clampString(updates.gradeLevel, 60),
        sourceSummary: clampString(updates.sourceSummary, 1500),
        mcqs,
        shortAnswers,
        questionCount,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function toggleShareAssignment(
  record: AssignmentRecord,
  user: User,
  enable: boolean
): Promise<string> {
  const path = `assignments/${record.id}`;
  try {
    if (enable) {
      const code =
        record.shareCode && /^[A-Z0-9]{6}$/.test(record.shareCode)
          ? record.shareCode
          : generateShareCode();
      const batch = writeBatch(db);
      const sharedRef = doc(db, 'sharedAssignments', code);
      batch.update(doc(db, 'assignments', record.id), {
        isShared: true,
        shareCode: code,
        updatedAt: serverTimestamp(),
      });
      batch.set(sharedRef, {
        assignmentId: record.id,
        ownerId: user.uid,
        teacherName: clampString(user.displayName || record.ownerName || 'Educator', 100),
        title: clampString(record.title, 160),
        subject: clampString(record.subject, 80),
        gradeLevel: clampString(record.gradeLevel, 60),
        sourceSummary: clampString(record.sourceSummary, 1500),
        isActive: true,
        mcqs: stripMcqs(sanitizeMcqsForStore(record.mcqs)),
        shortAnswers: stripShorts(sanitizeShortsForStore(record.shortAnswers)),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
      return code;
    } else {
      const batch = writeBatch(db);
      batch.update(doc(db, 'assignments', record.id), {
        isShared: false,
        shareCode: '',
        updatedAt: serverTimestamp(),
      });
      if (record.shareCode && /^[A-Z0-9]{6}$/.test(record.shareCode)) {
        batch.delete(doc(db, 'sharedAssignments', record.shareCode));
      }
      await batch.commit();
      return '';
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteAssignmentRecord(record: AssignmentRecord): Promise<void> {
  const path = `assignments/${record.id}`;
  try {
    if (record.isShared && record.shareCode && /^[A-Z0-9]{6}$/.test(record.shareCode)) {
      const batch = writeBatch(db);
      batch.delete(doc(db, 'sharedAssignments', record.shareCode));
      batch.delete(doc(db, 'assignments', record.id));
      await batch.commit();
    } else {
      await deleteDoc(doc(db, 'assignments', record.id));
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function listMyAssignments(uid: string): Promise<AssignmentRecord[]> {
  const path = 'assignments';
  try {
    const q = query(collection(db, path), where('ownerId', '==', uid), limit(50));
    const snap = await getDocs(q);
    const items = snap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<AssignmentRecord, 'id'>),
    }));
    items.sort((a, b) => (b.createdAt?.seconds ?? 0) - (a.createdAt?.seconds ?? 0));
    return items;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchSharedAssignmentByCode(
  codeRaw: string
): Promise<SharedAssignmentRecord | null> {
  const code = codeRaw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!/^[A-Z0-9]{6}$/.test(code)) {
    throw new Error('Enter a valid 6-character share code (letters and numbers).');
  }
  const path = `sharedAssignments/${code}`;
  try {
    const snap = await getDoc(doc(db, 'sharedAssignments', code));
    if (!snap.exists()) return null;
    const data = snap.data() as Omit<SharedAssignmentRecord, 'shareCode'>;
    return { shareCode: code, ...data };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function createSubmission(params: {
  assignmentId: string;
  shareCode: string;
  user: User;
  studentName: string;
  mcqResponses: McqResponse[];
  shortResponses: ShortResponse[];
  isSelfPractice: boolean;
  gradeResult?: {
    totalScore: number;
    maxScore: number;
    overallFeedback: string;
    itemGrades: ItemGrade[];
  };
}): Promise<string> {
  const submissionId = makeDocId('sub');
  const path = `assignments/${params.assignmentId}/submissions/${submissionId}`;
  try {
    const cleanShareCode = params.isSelfPractice
      ? ''
      : params.shareCode.trim().toUpperCase();

    const graded = Boolean(params.isSelfPractice && params.gradeResult);
    await setDoc(doc(db, 'assignments', params.assignmentId, 'submissions', submissionId), {
      assignmentId: params.assignmentId,
      shareCode: cleanShareCode,
      studentId: params.user.uid,
      studentName: clampString(
        params.studentName || params.user.displayName || params.user.email?.split('@')[0] || 'Student',
        100
      ),
      status: graded ? 'graded' : 'submitted',
      mcqResponses: params.mcqResponses.slice(0, 20),
      shortResponses: params.shortResponses.slice(0, 15).map((r) => ({
        questionId: r.questionId,
        answer: clampString(r.answer, 1500),
      })),
      totalScore: graded ? params.gradeResult!.totalScore : 0,
      maxScore: graded ? params.gradeResult!.maxScore : 0,
      overallFeedback: graded ? clampString(params.gradeResult!.overallFeedback, 2000) : '',
      itemGrades: graded ? params.gradeResult!.itemGrades.slice(0, 35) : [],
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return submissionId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function listSubmissionsForAssignment(
  assignmentId: string
): Promise<SubmissionRecord[]> {
  const path = `assignments/${assignmentId}/submissions`;
  try {
    const q = query(collection(db, 'assignments', assignmentId, 'submissions'), limit(50));
    const snap = await getDocs(q);
    const items = snap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<SubmissionRecord, 'id'>),
    }));
    items.sort((a, b) => (b.createdAt?.seconds ?? 0) - (a.createdAt?.seconds ?? 0));
    return items;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveGradedSubmission(
  assignmentId: string,
  submissionId: string,
  grade: {
    totalScore: number;
    maxScore: number;
    overallFeedback: string;
    itemGrades: ItemGrade[];
  }
): Promise<void> {
  const path = `assignments/${assignmentId}/submissions/${submissionId}`;
  try {
    await updateDoc(doc(db, 'assignments', assignmentId, 'submissions', submissionId), {
      status: 'graded',
      totalScore: Math.max(0, Math.min(1000, grade.totalScore)),
      maxScore: Math.max(0, Math.min(1000, grade.maxScore)),
      overallFeedback: clampString(grade.overallFeedback, 2000),
      itemGrades: grade.itemGrades.slice(0, 35),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}
