import { onRequestPost } from '../../../functions/api/grade-exam-summary.ts';
import { buildCorsHeaders } from '../../../functions/api/_lib/access.ts';

const DEFAULT_ALLOWED_ORIGINS = 'https://auditnote.cc,https://www.auditnote.cc,http://localhost:5173';

Deno.serve(async (request) => {
  const corsHeaders = buildCorsHeaders(request, Deno.env.get('ALLOWED_ORIGINS') ?? DEFAULT_ALLOWED_ORIGINS);

  if (request.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  if (request.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), {
      status: 405,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        ...corsHeaders,
      },
    });
  }

  const response = await onRequestPost({
    request,
    env: {
      OPENAI_API_KEY: Deno.env.get('OPENAI_API_KEY') ?? '',
      OPENAI_MODEL: Deno.env.get('OPENAI_MODEL') ?? '',
      OPENAI_GRADING_MODEL: Deno.env.get('OPENAI_GRADING_MODEL') ?? '',
      SUPABASE_URL: Deno.env.get('SUPABASE_URL') ?? '',
      SUPABASE_ANON_KEY: Deno.env.get('SUPABASE_ANON_KEY') ?? '',
      GRADING_DAILY_LIMIT: Deno.env.get('GRADING_DAILY_LIMIT') ?? '',
    },
  } as never);

  const nextHeaders = new Headers(response.headers);
  Object.entries(corsHeaders).forEach(([key, value]) => nextHeaders.set(key, value));

  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers: nextHeaders,
  });
});
