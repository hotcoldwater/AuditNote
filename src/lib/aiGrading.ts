import type { AnswerImage, GradingMetadata, RuleScoringResult, ScoringResult } from '../types';
import { deriveResultStatus, isSkippedAnswer, normalizeScoringResult } from './scoring';
import { GUEST_GRADING_NOTICE } from './localStore';
import { requestGrading, requirePhotoResult } from './gradingRequest';

const GRADING_VERSION = '2026-09-06-v2';
const KEYWORD_LIST_SCORE_CAP = 74;
const CRITICAL_WRONG_CONCEPT_SCORE_CAP = 59;
const GENERAL_WRONG_CONCEPTS = ['절대적 확신', '완전한 보증', '모든 오류를 발견', '모든 부정을 발견', '100% 보장'];

interface GradeAnswerInput {
  title: string;
  correctAnswer: string;
  userAnswer: string;
  answerImages?: AnswerImage[];
  requiredKeywords?: string[] | string | null;
  optionalKeywords?: string[] | string | null;
  wrongConcepts?: string[] | string | null;
}

interface GradeApiResponse {
  result?: Partial<ScoringResult>;
  metadata?: Partial<GradingMetadata>;
}

function clampScore(score: number) {
  if (!Number.isFinite(score)) {
    return 0;
  }
  return Math.max(0, Math.min(100, Math.round(score)));
}

function normalizeList(value: string[] | string | null | undefined) {
  if (Array.isArray(value)) {
    return value
      .flatMap((item) => String(item ?? '').split(','))
      .map((item) => item.trim())
      .filter(Boolean);
  }

  if (typeof value === 'string') {
    return value
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean);
  }

  return [];
}

function normalizeText(value: string) {
  return String(value ?? '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function stripBulletPrefix(value: string) {
  return value.replace(/^\s*(?:\d+\)|\d+\.\s*|[①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮㉠㉡㉢㉣㉤㉥㉦㉧]|[-*])\s*/u, '').trim();
}

function normalizeIntroSentence(value: string) {
  return value
    .toLowerCase()
    .replace(/[.!?,:;()[\]{}"'“”‘’]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function isNonSubstantiveSentence(value: string) {
  const normalized = normalizeIntroSentence(value);
  if (!normalized) {
    return true;
  }

  return [
    /^다음과 같은 내용(?:이다|입니다)?$/,
    /^다음과 같다$/,
    /^다음과 같습니다$/,
    /^다음과 같은 사항이 있다$/,
    /^다음 사항이 있다$/,
    /^다음의 내용(?:이다|입니다)?$/,
    /^다음의 사항이 있다$/,
    /^아래와 같다$/,
    /^내용은 다음과 같습니다$/,
    /^그 내용은 다음과 같다$/,
    /^다음 사항을 고려한다$/,
    /^크게 다음과 같다$/,
    /^크게 세 가지가 있다$/,
    /^다음과 같은 항목이 있다$/,
  ].some((pattern) => pattern.test(normalized));
}

function splitIntoUnits(value: string) {
  return String(value ?? '')
    .replace(/\\n/g, '\n')
    .split(/\r?\n+/)
    .map((line) => stripBulletPrefix(line))
    .filter((line) => line && !isNonSubstantiveSentence(line));
}

function splitIntoSentences(value: string) {
  const units = splitIntoUnits(value);
  if (units.length > 1) {
    return units;
  }

  return String(value ?? '')
    .replace(/\\n/g, ' ')
    .split(/(?<=[.!?다요])\s+/)
    .map((sentence) => sentence.trim())
    .filter((sentence) => sentence && !isNonSubstantiveSentence(sentence));
}

function tokenize(value: string) {
  return Array.from(
    new Set(
      String(value ?? '')
        .toLowerCase()
        .replace(/[^0-9a-zA-Z가-힣\s]/g, ' ')
        .split(/\s+/)
        .map((token) => token.trim())
        .filter((token) => token.length >= 2),
    ),
  );
}

function sentenceSimilarity(expected: string, actual: string) {
  const expectedTokens = tokenize(expected);
  const actualTokens = tokenize(actual);

  if (expectedTokens.length === 0 || actualTokens.length === 0) {
    return 0;
  }

  const actualSet = new Set(actualTokens);
  const overlap = expectedTokens.filter((token) => actualSet.has(token)).length;
  const coverage = overlap / expectedTokens.length;
  const density = overlap / Math.max(actualTokens.length, 1);
  const contains = actual.includes(expected) || expected.includes(actual) ? 0.15 : 0;

  return Math.max(0, Math.min(1, coverage * 0.8 + density * 0.2 + contains));
}

function includesKeyword(text: string, keyword: string) {
  const normalizedText = normalizeText(text);
  const normalizedKeyword = normalizeText(keyword);
  if (!normalizedKeyword) {
    return false;
  }
  return normalizedText.includes(normalizedKeyword);
}

function computeSentenceScore(correctAnswer: string, userAnswer: string) {
  const expectedSentences = splitIntoSentences(correctAnswer);
  const userSentences = splitIntoSentences(userAnswer);

  if (expectedSentences.length === 0 || userSentences.length === 0) {
    return 0;
  }

  const unitScore = 100 / expectedSentences.length;
  const matches = expectedSentences.map((expected) =>
    userSentences.reduce((best, candidate) => Math.max(best, sentenceSimilarity(expected, candidate)), 0),
  );

  const baseScore = matches.reduce((total, similarity) => total + unitScore * similarity, 0);
  const perfectish = matches.every((similarity) => similarity >= 0.72);
  const solid = matches.every((similarity) => similarity >= 0.58);
  const bonus = perfectish ? 12 : solid ? 6 : 0;

  return Math.max(0, Math.min(100, Math.round(baseScore + bonus)));
}

function isKeywordListOnly(answer: string, correctAnswer: string) {
  const normalized = String(answer ?? '').trim();
  if (!normalized) {
    return false;
  }

  if (correctAnswer.trim().length <= 24) {
    return false;
  }

  const splitByListMarks = normalized
    .split(/[,\n/]/)
    .map((part) => part.trim())
    .filter(Boolean);

  const hasListShape = splitByListMarks.length >= 3;
  const averageChunkLength =
    splitByListMarks.length > 0 ? splitByListMarks.reduce((sum, item) => sum + item.length, 0) / splitByListMarks.length : 0;
  const predicateCount = (normalized.match(/다\b|이다\b|한다\b|된다\b|있다\b|없다\b|해야\b|한다\b|임\b|음\b/g) ?? []).length;
  const particleCount = (normalized.match(/[이가은는을를의에와과도]/g) ?? []).length;

  return hasListShape && averageChunkLength <= 12 && predicateCount <= 1 && particleCount <= Math.max(2, splitByListMarks.length / 2);
}

function detectCriticalWrongConcepts(userAnswer: string, wrongConcepts?: string[] | string | null) {
  const candidates = [...normalizeList(wrongConcepts), ...GENERAL_WRONG_CONCEPTS];
  const normalizedAnswer = normalizeText(userAnswer);

  return Array.from(
    new Set(
      candidates.filter((concept) => {
        const normalizedConcept = normalizeText(concept);
        if (!normalizedConcept || !normalizedAnswer.includes(normalizedConcept)) {
          return false;
        }

        const negativePhrases = [`${normalizedConcept}이 아니다`, `${normalizedConcept}는 아니다`, `${normalizedConcept}가 아니다`, `${normalizedConcept}을 제공하지 않는다`, `${normalizedConcept}는 제공하지 않는다`];
        return !negativePhrases.some((phrase) => normalizedAnswer.includes(phrase));
      }),
    ),
  );
}

function computeRuleScore(input: GradeAnswerInput): RuleScoringResult {
  const requiredKeywords = normalizeList(input.requiredKeywords);
  const optionalKeywords = normalizeList(input.optionalKeywords);
  const sentenceScore = computeSentenceScore(input.correctAnswer, input.userAnswer);
  const requiredIncluded = requiredKeywords.filter((keyword) => includesKeyword(input.userAnswer, keyword));
  const optionalIncluded = optionalKeywords.filter((keyword) => includesKeyword(input.userAnswer, keyword));
  const missingPoints = requiredKeywords.filter((keyword) => !requiredIncluded.includes(keyword));
  const requiredCoverage = requiredKeywords.length ? requiredIncluded.length / requiredKeywords.length : 1;
  const optionalCoverage = optionalKeywords.length ? optionalIncluded.length / optionalKeywords.length : 0;
  const answerLengthRatio = Math.min(
    1.25,
    (input.userAnswer.trim().length || 0) / Math.max(input.correctAnswer.trim().length, 1),
  );
  const keywordBoost = requiredKeywords.length ? requiredCoverage * 16 + optionalCoverage * 6 : optionalCoverage * 4;
  const lengthAdjustment = answerLengthRatio < 0.18 ? -18 : answerLengthRatio < 0.3 ? -10 : answerLengthRatio > 1.1 ? 3 : 0;
  const isListOnly = isKeywordListOnly(input.userAnswer, input.correctAnswer);
  const wrongConceptHits = detectCriticalWrongConcepts(input.userAnswer, input.wrongConcepts);
  const hasCriticalWrongConcepts = wrongConceptHits.length > 0;

  let score = clampScore(sentenceScore + keywordBoost + lengthAdjustment);
  if (isListOnly) {
    score = Math.min(score, KEYWORD_LIST_SCORE_CAP);
  }
  if (hasCriticalWrongConcepts) {
    score = Math.min(score, CRITICAL_WRONG_CONCEPT_SCORE_CAP);
  }

  return {
    score,
    missingPoints,
    includedRequiredKeywords: requiredIncluded,
    includedOptionalKeywords: optionalIncluded,
    answerLengthRatio,
    similarityScore: sentenceScore,
    isKeywordListOnly: isListOnly,
    hasCriticalWrongConcepts,
    detectedWrongConcepts: wrongConceptHits,
  };
}

/**
 * Coverage-based fallback used when no AI grading is available (guest mode,
 * network failure). Shared with exam grading so both modes degrade the same way.
 */
export function computeCoverageDetails(correctAnswer: string, userAnswer: string) {
  const expectedSentences = splitIntoSentences(correctAnswer);
  const userSentences = splitIntoSentences(userAnswer);
  const similarities = expectedSentences.map((expected) =>
    userSentences.reduce((best, candidate) => Math.max(best, sentenceSimilarity(expected, candidate)), 0),
  );
  const coverage = expectedSentences.length > 0 ? similarities.reduce((sum, value) => sum + value, 0) / expectedSentences.length : 0;
  const missingPoints = expectedSentences
    .filter((_, index) => (similarities[index] ?? 0) < 0.45)
    .slice(0, 4)
    .map((unit) => unit.slice(0, 80));

  return { score: clampScore(coverage * 100), coverage, missingPoints };
}

function buildFeedbackFromRule(ruleScore: RuleScoringResult) {
  const included = [...ruleScore.includedRequiredKeywords, ...ruleScore.includedOptionalKeywords];
  const matched = included.length ? '답안에서 ‘' + included.slice(0, 2).join('’, ‘') + '’ 표현을 확인했어요. ' : '';
  if (ruleScore.isKeywordListOnly) {
    return { reason: '핵심어를 연결해 어떤 상황에서 무엇을 해야 하는지 문장으로 써 보세요.' };
  }
  if (ruleScore.hasCriticalWrongConcepts) {
    return { reason: '모범답안과 의미가 달라지는 표현을 확인해 보세요.' };
  }
  if (ruleScore.score >= 90 && !ruleScore.missingPoints.length) {
    return { reason: matched + '모범답안의 주요 표현을 잘 반영했어요.' };
  }
  if (ruleScore.missingPoints.length) {
    return { reason: matched + '아래 표시한 요건이 답안에 드러나는지 확인해 보세요.' };
  }
  if (!ruleScore.score) {
    return { reason: '모범답안과 일치하는 표현이 적어요. 같은 뜻을 다르게 쓴 경우에는 아래 두 답안을 직접 비교해 보세요.' };
  }
  return { reason: matched + '모범답안과 비교해 빠진 요건이나 조건이 있는지 확인해 보세요.' };
}

function finalizeResult(base: Partial<ScoringResult>, ruleScore: RuleScoringResult, score: number) {
  let finalScore = clampScore(score);

  if (ruleScore.isKeywordListOnly && base.resultStatus !== 'SKIPPED') {
    finalScore = Math.min(finalScore, KEYWORD_LIST_SCORE_CAP);
  }

  if (ruleScore.hasCriticalWrongConcepts) {
    finalScore = Math.min(finalScore, CRITICAL_WRONG_CONCEPT_SCORE_CAP);
  }

  const normalized = normalizeScoringResult({
    score: finalScore,
    reason: base.reason ?? '채점 사유가 제공되지 않았습니다.',
    shouldAddWrongNote: base.shouldAddWrongNote ?? finalScore < 60,
  });

  // Explicit skips already returned from gradeAnswer. Zero overlap can still be a submitted answer.
  if (ruleScore.hasCriticalWrongConcepts || (normalized.score === 0 && base.resultStatus !== 'SKIPPED')) {
    normalized.resultStatus = 'WRONG';
    normalized.shouldAddWrongNote = true;
  }

  if (normalized.score >= 90 && (ruleScore.isKeywordListOnly || ruleScore.hasCriticalWrongConcepts)) {
    normalized.score = Math.min(normalized.score, ruleScore.hasCriticalWrongConcepts ? CRITICAL_WRONG_CONCEPT_SCORE_CAP : KEYWORD_LIST_SCORE_CAP);
    normalized.resultStatus = deriveResultStatus(normalized.score);
  }

  normalized.shouldRecommendReview = normalized.resultStatus === 'REVIEW';
  normalized.shouldAddWrongNote = normalized.resultStatus === 'WRONG' || normalized.resultStatus === 'SKIPPED';

  return normalized;
}

function buildLocalFallbackResult(
  input: GradeAnswerInput,
  fallbackReason = 'unsupported_region_or_api_unavailable',
  fallbackNotice = '현재 AI 채점이 불안정하여 규칙 기반 채점으로 대체되었습니다.',
) {
  const ruleScore = computeRuleScore(input);
  const feedback = buildFeedbackFromRule(ruleScore);
  const result = finalizeResult(
    {
      ...feedback,
      shouldAddWrongNote: ruleScore.score < 60,
    },
    ruleScore,
    ruleScore.score,
  );

  return {
    result,
    metadata: {
      gradingMethod: 'rule-fallback',
      gradingModel: null,
      gradingVersion: GRADING_VERSION,
      fallbackNotice,
      rawGradingResult: {
        gradingVersion: GRADING_VERSION,
        fallbackReason,
        ruleScore,
      },
    } satisfies GradingMetadata,
  };
}

function buildSkippedResult() {
  const result = normalizeScoringResult({
    score: 0,
    reason: '답안이 작성되지 않았습니다.',
    shouldAddWrongNote: true,
  });

  return {
    result,
    metadata: {
      gradingMethod: 'rule',
      gradingModel: null,
      gradingVersion: GRADING_VERSION,
      rawGradingResult: { ...result, gradingVersion: GRADING_VERSION },
    } satisfies GradingMetadata,
  };
}

export async function gradeAnswer(input: GradeAnswerInput): Promise<{
  result: ScoringResult;
  metadata: GradingMetadata;
}> {
  if (isSkippedAnswer(input.userAnswer) && (!input.answerImages || input.answerImages.length === 0)) {
    return buildSkippedResult();
  }

  const reply = await requestGrading<GradeApiResponse>('grade', input);
  if (!reply.ok) {
    requirePhotoResult(input, undefined, undefined, reply.reason === 'guest_mode' ? '사진 답안은 로그인 후 채점할 수 있습니다.' : reply.notice);
    return buildLocalFallbackResult(input, reply.reason, reply.reason === 'guest_mode' ? GUEST_GRADING_NOTICE : reply.notice);
  }

  const data = reply.data;
  const resultPayload = data?.result;
  requirePhotoResult(input, data?.metadata?.gradingMethod, resultPayload?.score);
  if (!resultPayload || typeof resultPayload.score !== 'number' || !Number.isFinite(resultPayload.score) ||
      !['EXCELLENT', 'CORRECT', 'REVIEW', 'WRONG', 'SKIPPED'].includes(String(resultPayload.resultStatus))) {
    requirePhotoResult(input);
    return buildLocalFallbackResult(input, 'invalid_ai_payload');
  }

  // The server has already combined the scores. Avoid comparing a photo to empty text.
  const ruleScore = input.userAnswer.trim() ? computeRuleScore(input) : null;
  const result = ruleScore
    ? finalizeResult(resultPayload, ruleScore, resultPayload.score)
    : normalizeScoringResult({
        score: resultPayload.score,
        reason: resultPayload.reason ?? '',
        shouldAddWrongNote: resultPayload.shouldAddWrongNote ?? false,
      });

  return {
    result,
    metadata: {
      gradingMethod: data.metadata?.gradingMethod ?? 'ai',
      gradingModel: data.metadata?.gradingModel ?? null,
      gradingVersion: data.metadata?.gradingVersion ?? GRADING_VERSION,
      fallbackNotice: data.metadata?.fallbackNotice ?? null,
      quota: data.metadata?.quota ?? null,
      rawGradingResult: data.metadata?.rawGradingResult ?? { gradingVersion: GRADING_VERSION, ruleScore, aiResult: resultPayload },
    },
  };
}
