import type { AnswerImage, ExamGradingPayload, GradingMetadata, ScoringResult } from '../types';
import { deriveResultStatus, isSkippedAnswer } from './scoring';
import { computeCoverageDetails } from './aiGrading';
import { GUEST_GRADING_NOTICE } from './localStore';
import { requestGrading, requirePhotoResult } from './gradingRequest';

const GRADING_VERSION = '2026-04-26-exam-v1';

interface GradeExamInput {
  questionText: string;
  correctAnswer: string;
  explanationText?: string | null;
  userAnswer: string;
  answerImages?: AnswerImage[];
}

interface GradeExamApiResponse {
  result?: Partial<ScoringResult>;
  details?: Partial<ExamGradingPayload>;
  metadata?: Partial<GradingMetadata>;
}

function clampScore(score: number) {
  if (!Number.isFinite(score)) {
    return 0;
  }
  return Math.max(0, Math.min(100, Math.round(score)));
}

function buildSkippedResponse(correctAnswer: string) {
  const details: ExamGradingPayload = {
    score: 0,
    maxScore: 100,
    grade: 'SKIPPED',
    confidence: 'HIGH',
    summary: '답안이 작성되지 않았습니다.',
    correctPoints: [],
    missingPoints: ['핵심 결론과 필수 논점을 직접 작성해 보아야 채점이 가능합니다.'],
    wrongPoints: [],
    advice: '모범답안을 보기 전에 결론 한 줄과 핵심 논점부터 직접 써 보세요.',
    modelAnswer: correctAnswer,
  };

  return {
    result: {
      score: 0,
      resultStatus: 'SKIPPED' as const,
      reason: details.summary,
      shouldRecommendReview: false,
      shouldAddWrongNote: true,
    },
    details,
    metadata: {
      gradingMethod: 'rule' as const,
      gradingModel: null,
      gradingVersion: GRADING_VERSION,
      rawGradingResult: { gradingVersion: GRADING_VERSION, details },
    } satisfies GradingMetadata,
  };
}

function normalizeDetails(details: Partial<ExamGradingPayload> | undefined, correctAnswer: string): ExamGradingPayload {
  return {
    score: clampScore(typeof details?.score === 'number' ? details.score : 0),
    maxScore: 100,
    grade: typeof details?.grade === 'string' ? details.grade : 'PARTIAL',
    confidence: typeof details?.confidence === 'string' ? details.confidence : 'MEDIUM',
    summary:
      typeof details?.summary === 'string' && details.summary.trim()
        ? details.summary.trim().split(/\r?\n/)[0]
        : '채점 요약이 제공되지 않았습니다.',
    correctPoints: Array.isArray(details?.correctPoints)
      ? details.correctPoints.map((item) => String(item).trim()).filter(Boolean)
      : [],
    missingPoints: Array.isArray(details?.missingPoints)
      ? details.missingPoints.map((item) => String(item).trim()).filter(Boolean)
      : [],
    wrongPoints: Array.isArray(details?.wrongPoints)
      ? details.wrongPoints.map((item) => String(item).trim()).filter(Boolean)
      : [],
    advice:
      typeof details?.advice === 'string' && details.advice.trim()
        ? details.advice.trim()
        : '결론을 먼저 쓰고 필수 논점을 빠뜨리지 않도록 정리해 보세요.',
    modelAnswer: correctAnswer,
  };
}

function normalizeResult(result: Partial<ScoringResult> | undefined, details: ExamGradingPayload): ScoringResult {
  const score = clampScore(typeof result?.score === 'number' ? result.score : details.score);
  // Empty answers have already returned through buildSkippedResponse.
  const resultStatus = score === 0 ? 'WRONG' : deriveResultStatus(score);

  return {
    score,
    resultStatus,
    reason:
      typeof result?.reason === 'string' && result.reason.trim()
        ? result.reason.trim().split(/\r?\n/)[0]
        : details.summary,
    shouldRecommendReview: resultStatus === 'REVIEW',
    shouldAddWrongNote: resultStatus === 'WRONG' || resultStatus === 'SKIPPED',
  };
}

function buildLocalFallback(
  input: Pick<GradeExamInput, 'correctAnswer' | 'userAnswer'>,
  fallbackNotice = '현재 AI 채점이 불안정하여 규칙 기반 채점으로 대체되었습니다.',
  fallbackReason = 'api_unavailable',
) {
  const coverage = computeCoverageDetails(input.correctAnswer, input.userAnswer);
  const details = normalizeDetails(
    {
      score: coverage.score,
      grade: coverage.score >= 75 ? 'PASS' : coverage.score >= 60 ? 'PARTIAL' : 'FAIL',
      confidence: 'LOW',
      summary:
        coverage.score >= 75
          ? '핵심 방향은 맞지만 일부 논점 보강이 필요합니다. (규칙 기반 채점)'
          : coverage.score >= 60
            ? '기본 방향은 있으나 필수 논점 누락으로 점수가 제한되었습니다. (규칙 기반 채점)'
            : '핵심 결론과 필수 논점 반영이 부족해 전반적인 보완이 필요합니다. (규칙 기반 채점)',
      correctPoints: coverage.coverage > 0.3 ? ['모범답안 취지와 맞는 일부 표현이 반영되었습니다.'] : [],
      missingPoints: coverage.missingPoints,
      wrongPoints: [],
      advice: '결론을 먼저 쓰고 필수 논점을 빠뜨리지 않도록 조문과 핵심 문장을 함께 정리해 보세요.',
    },
    input.correctAnswer,
  );
  const result = normalizeResult(undefined, details);
  return {
    result,
    details,
    metadata: {
      gradingMethod: 'rule-fallback' as const,
      gradingModel: null,
      gradingVersion: GRADING_VERSION,
      fallbackNotice,
      rawGradingResult: { gradingVersion: GRADING_VERSION, fallbackReason, details },
    } satisfies GradingMetadata,
  };
}

export async function gradeExamAnswer(input: GradeExamInput): Promise<{
  result: ScoringResult;
  details: ExamGradingPayload;
  metadata: GradingMetadata;
}> {
  if (isSkippedAnswer(input.userAnswer) && (!input.answerImages || input.answerImages.length === 0)) {
    return buildSkippedResponse(input.correctAnswer);
  }

  const reply = await requestGrading<GradeExamApiResponse>('grade-exam', input);
  if (!reply.ok) {
    requirePhotoResult(input, undefined, undefined, reply.reason === 'guest_mode' ? '사진 답안은 로그인 후 채점할 수 있습니다.' : reply.notice);
    return buildLocalFallback(input, reply.reason === 'guest_mode' ? GUEST_GRADING_NOTICE : reply.notice, reply.reason);
  }

  const data = reply.data;
  requirePhotoResult(input, data?.metadata?.gradingMethod, data?.result?.score ?? data?.details?.score);
  if (!data?.details || !Number.isFinite(data.details.score)) {
    requirePhotoResult(input);
    return buildLocalFallback(input, undefined, 'invalid_ai_payload');
  }
  const details = normalizeDetails(data.details, input.correctAnswer);
  const result = normalizeResult(data.result, details);
  return {
    result,
    details,
    metadata: {
      gradingMethod: data.metadata?.gradingMethod ?? 'ai',
      gradingModel: data.metadata?.gradingModel ?? null,
      gradingVersion: data.metadata?.gradingVersion ?? GRADING_VERSION,
      fallbackNotice: data.metadata?.fallbackNotice ?? null,
      quota: data.metadata?.quota ?? null,
      rawGradingResult: data.metadata?.rawGradingResult ?? { gradingVersion: GRADING_VERSION, details },
    },
  };
}
