// Shared access control for AI grading endpoints.
// Used by Cloudflare Pages Functions (functions/api/*) and re-exported through
// Supabase Edge Function wrappers (supabase/functions/*). Keep this file free of
// Node-only or Deno-only APIs: only fetch/Request/Response.

export interface AccessEnv {
  OPENAI_API_KEY?: string;
  OPENAI_MODEL?: string;
  OPENAI_GRADING_MODEL?: string;
  SUPABASE_URL?: string;
  SUPABASE_ANON_KEY?: string;
  GRADING_DAILY_LIMIT?: string;
}

// Retain the live endpoint overrides so a later change can be made independently.
// A stale setting is resolved locally, never by retrying a paid request.
const DEFAULT_GRADING_MODEL = 'gpt-6-luna';
const RETIRED_MODELS = new Set([
  'gpt-5-nano', 'gpt-5-nano-2025-08-07', 'gpt-5-mini', 'gpt-5-mini-2025-08-07',
]);

export function resolveGradingModel(env: AccessEnv, kind: 'grade' | 'grade-exam' | 'grade-exam-summary') {
  const standard = env.OPENAI_MODEL?.trim();
  const exam = env.OPENAI_GRADING_MODEL?.trim();
  const configured = kind === 'grade' ? standard || exam : exam || standard;
  return !configured || RETIRED_MODELS.has(configured) ? DEFAULT_GRADING_MODEL : configured;
}

export interface AccessDenied {
  ok: false;
  status: number;
  error: string;
  code: string;
}

export interface AccessGranted {
  ok: true;
  userId: string;
  used: number;
  limit: number;
}

export type AccessResult = AccessGranted | AccessDenied;

export const DEFAULT_DAILY_LIMIT = 50;
export const MAX_ANSWER_IMAGES = 3;
export const MAX_IMAGE_DATA_URL_CHARS = 1_500_000; // ~1.1MB binary per image
export const MAX_BODY_BYTES = 4_000_000;
export const MAX_TEXT_CHARS = 20_000;

export function jsonResponse(data: unknown, status = 200, extraHeaders: Record<string, string> = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...extraHeaders,
    },
  });
}

function readBearerToken(request: Request) {
  const header = request.headers.get('authorization') ?? request.headers.get('Authorization') ?? '';
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : '';
}

function parseLimit(value: string | undefined, fallback: number) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : fallback;
}

/**
 * Rejects oversized requests before the body is parsed.
 */
export function checkRequestSize(request: Request): AccessDenied | null {
  const length = Number(request.headers.get('content-length') ?? '0');
  if (Number.isFinite(length) && length > MAX_BODY_BYTES) {
    return { ok: false, status: 413, error: '요청 크기가 너무 큽니다. 이미지는 3장, 각 1MB 이하로 첨부해 주세요.', code: 'BODY_TOO_LARGE' };
  }
  return null;
}

/**
 * Callers check that all attachments survived normalization before consuming quota.
 */
export function normalizeAnswerImages(value: unknown) {
  if (!Array.isArray(value)) {
    return [] as Array<{ dataUrl: string; name: string }>;
  }

  return value
    .map((item) => ({
      dataUrl: typeof item?.dataUrl === 'string' ? item.dataUrl.trim() : '',
      name: typeof item?.name === 'string' ? item.name.trim() : 'answer-image',
    }))
    .filter((item) => item.dataUrl.startsWith('data:image/') && item.dataUrl.length <= MAX_IMAGE_DATA_URL_CHARS)
    .slice(0, MAX_ANSWER_IMAGES);
}

export function clampText(value: unknown) {
  return typeof value === 'string' ? value.trim().slice(0, MAX_TEXT_CHARS) : '';
}

/** Check the signed-in account with Supabase Auth before consuming quota. */
export async function requireGradingAccess(request: Request, env: AccessEnv, kind: string): Promise<AccessResult> {
  const supabaseUrl = env.SUPABASE_URL?.trim().replace(/\/+$/, '');
  const anonKey = env.SUPABASE_ANON_KEY?.trim();

  // Check all required settings before the quota RPC, including for exam summaries.
  if (!supabaseUrl || !anonKey || !env.OPENAI_API_KEY?.trim()) {
    return { ok: false, status: 503, error: '채점 서버 설정이 완료되지 않았습니다.', code: 'SERVER_MISCONFIGURED' };
  }

  const token = readBearerToken(request);
  if (!token || token === anonKey || token.startsWith('sb_publishable_')) {
    return { ok: false, status: 401, error: 'AI 채점은 로그인 후 이용할 수 있습니다.', code: 'AUTH_REQUIRED' };
  }

  let userId = '';
  try {
    const userResponse = await fetch(`${supabaseUrl}/auth/v1/user`, {
      headers: { apikey: anonKey, Authorization: `Bearer ${token}` },
    });
    if (userResponse.status >= 500 || userResponse.status === 429) {
      return { ok: false, status: 503, error: '인증 서버가 응답하지 않습니다.', code: 'AUTH_UNAVAILABLE' };
    }
    if (!userResponse.ok) {
      return { ok: false, status: 401, error: '로그인 세션이 만료되었습니다. 다시 로그인해 주세요.', code: 'AUTH_INVALID' };
    }
    const user = (await userResponse.json()) as { id?: string; is_anonymous?: boolean };
    userId = typeof user?.id === 'string' ? user.id : '';
    if (user?.is_anonymous !== false) {
      return { ok: false, status: 401, error: 'AI 채점은 회원 계정으로 로그인한 후 이용할 수 있습니다.', code: 'AUTH_REQUIRED' };
    }
  } catch {
    return { ok: false, status: 503, error: '인증 서버에 연결하지 못했습니다.', code: 'AUTH_UNAVAILABLE' };
  }

  if (!userId) {
    return { ok: false, status: 401, error: '로그인 세션을 확인하지 못했습니다.', code: 'AUTH_INVALID' };
  }

  const limit = parseLimit(env.GRADING_DAILY_LIMIT, DEFAULT_DAILY_LIMIT);

  try {
    const quotaResponse = await fetch(`${supabaseUrl}/rest/v1/rpc/consume_grading_quota`, {
      method: 'POST',
      headers: {
        apikey: anonKey,
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ p_kind: kind, p_limit: limit }),
    });

    if (!quotaResponse.ok) {
      return { ok: false, status: 503, error: '채점 한도를 확인하지 못했습니다.', code: 'QUOTA_UNAVAILABLE' };
    }

    const quota = (await quotaResponse.json()) as { allowed?: boolean; used?: number; limit?: number };
    const used = Number(quota?.used ?? 0);
    const effectiveLimit = Number(quota?.limit ?? limit);
    if (!quota?.allowed) {
      return {
        ok: false,
        status: 429,
        error: `오늘의 AI 채점 한도(${effectiveLimit}회)를 모두 사용했습니다. 내일 다시 시도하거나 규칙 기반 채점을 이용해 주세요.`,
        code: 'QUOTA_EXCEEDED',
      };
    }
    return { ok: true, userId, used, limit: effectiveLimit };
  } catch {
    return { ok: false, status: 503, error: '채점 한도 서버에 연결하지 못했습니다.', code: 'QUOTA_UNAVAILABLE' };
  }
}

/**
 * Builds CORS headers for the Supabase Edge wrappers. Origins are read from
 * ALLOWED_ORIGINS (comma separated); the request origin is echoed back only
 * when it is on the list.
 */
export function buildCorsHeaders(request: Request, allowedOrigins: string) {
  const origin = request.headers.get('origin') ?? '';
  const allowed = allowedOrigins
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
  const allowOrigin = allowed.includes(origin) ? origin : allowed[0] ?? '';

  return {
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  };
}
