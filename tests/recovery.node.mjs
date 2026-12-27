// Node 22.18+ can load our TypeScript handlers directly. No network or secrets required.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveGradingModel } from '../functions/api/_lib/access.ts';
import { onRequestPost as standard } from '../functions/api/grade.ts';
import { onRequestPost as exam } from '../functions/api/grade-exam.ts';
import { onRequestPost as summary } from '../functions/api/grade-exam-summary.ts';

const env = {
  SUPABASE_URL: 'https://example.invalid',
  SUPABASE_ANON_KEY: 'test-public',
  OPENAI_API_KEY: 'test-only',
};
const input = {
  title: '감사증거', questionText: '감사증거의 요건은?',
  correctAnswer: '충분하고 적합한 감사증거를 입수한다.',
  userAnswer: '충분하고 적합한 감사증거를 입수한다.',
  year: '2026', score: 95, questionResults: [{ index: 1, details: { summary: '우수' } }],
};
const photo = { userAnswer: '', answerImages: [{ dataUrl: 'data:image/jpeg;base64,AAAA' }] };

async function send(handler, changes = {}, settings = {}, auth = 'Bearer test-user') {
  const request = new Request('https://example.invalid/', {
    method: 'POST',
    headers: { Authorization: auth, 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...input, ...changes }),
  });
  const response = await handler({ request, env: { ...env, ...settings } });
  return { status: response.status, body: await response.json() };
}

function mockServices(t, { denied, authDown, providerDown, anonymous = false } = {}) {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    const path = new URL(url).pathname;
    calls.push(path);
    if (path === '/auth/v1/user') {
      if (authDown) return new Response('', { status: 503 });
      return Response.json({ id: 'example', is_anonymous: anonymous });
    }
    if (path === '/rest/v1/rpc/consume_grading_quota') {
      const { p_limit } = JSON.parse(options.body);
      return Response.json({ allowed: !denied, limit: p_limit, used: 1 });
    }
    if (path !== '/v1/responses') throw new Error('unexpected request');
    if (providerDown) return new Response('private provider detail', { status: 500 });
    const grade = {
      score: 95, resultStatus: 'EXCELLENT', reason: '우수', summary: '우수', advice: '복습',
      correctPoints: [], missingPoints: [], wrongPoints: [],
    };
    return Response.json({ model: 'mock', output_text: JSON.stringify(grade) });
  });
  return calls;
}

for (const [name, handler] of Object.entries({ standard, exam, summary })) {
  test(name + ' requires a registered account before accessing quota or AI', async (t) => {
    const calls = mockServices(t, { anonymous: true });
    for (const auth of ['', 'Bearer test-public', 'Bearer sb_publishable_example']) {
      assert.equal((await send(handler, {}, {}, auth)).status, 401);
    }
    assert.deepEqual(calls, []);
    const { status, body } = await send(handler);
    assert.equal(status, 401);
    assert.equal(body.code, 'AUTH_REQUIRED');
    assert.deepEqual(calls, ['/auth/v1/user']);
  });
  test(name + ' missing key consumes no quota', async (t) => {
    const calls = mockServices(t);
    const { status, body } = await send(handler, {}, { OPENAI_API_KEY: '  ' });
    assert.equal(status, 503);
    assert.equal(body.code, 'SERVER_MISCONFIGURED');
    assert.deepEqual(calls, []);
  });
  test(name + ' quota denial stops before OpenAI', async (t) => {
    const calls = mockServices(t, { denied: true });
    const { status, body } = await send(handler);
    assert.equal(status, 429);
    assert.equal(body.code, 'QUOTA_EXCEEDED');
    assert.match(body.error, /50회/);
    assert.deepEqual(calls, ['/auth/v1/user', '/rest/v1/rpc/consume_grading_quota']);
  });
  test(name + ' accepts a valid response', async (t) => {
    const calls = mockServices(t);
    const { status, body } = await send(handler, handler === summary ? {} : photo);
    assert.equal(status, 200);
    assert.equal(body.metadata.gradingMethod, 'ai');
    assert.equal(body.metadata.gradingModel, 'mock');
    if (handler === summary) assert.equal(body.summary, '우수');
    else {
      assert.equal(body.result.score, 95);
    }
    assert.deepEqual(calls, ['/auth/v1/user', '/rest/v1/rpc/consume_grading_quota', '/v1/responses']);
  });
}

test('auth outage stops before quota', async (t) => {
  const calls = mockServices(t, { authDown: true });
  const { status, body } = await send(standard);
  assert.equal(status, 503);
  assert.equal(body.code, 'AUTH_UNAVAILABLE');
  assert.deepEqual(calls, ['/auth/v1/user']);
});
for (const [name, handler] of Object.entries({ standard, exam })) {
  test(name + ' refuses excess attachments before quota', async (t) => {
    const calls = mockServices(t);
    const { status, body } = await send(handler, { answerImages: Array(4).fill(photo.answerImages[0]) });
    assert.equal(status, 413);
    assert.equal(body.code, 'INVALID_IMAGES');
    assert.deepEqual(calls, []);
  });
  test(name + ' provider failure falls back only for text, without leaking raw errors', async (t) => {
    mockServices(t, { providerDown: true });
    const text = await send(handler);
    assert.equal(text.status, 200);
    assert.equal(text.body.metadata.gradingMethod, 'rule-fallback');
    assert.doesNotMatch(JSON.stringify(text.body), /private provider detail/);
    const image = await send(handler, photo);
    assert.equal(image.status, 502);
    assert.equal(image.body.code, 'IMAGE_GRADING_FAILED');
    assert.equal(image.body.result, undefined);
  });
}

test('all grading routes default to Luna even when retired model names remain configured', () => {
  const old = { OPENAI_MODEL: 'gpt-5-nano-2025-08-07', OPENAI_GRADING_MODEL: 'gpt-5-mini' };
  assert.equal(resolveGradingModel(old, 'grade'), 'gpt-6-luna');
  assert.equal(resolveGradingModel(old, 'grade-exam'), 'gpt-6-luna');
  assert.equal(resolveGradingModel(old, 'grade-exam-summary'), 'gpt-6-luna');
  assert.equal(resolveGradingModel({}, 'grade'), 'gpt-6-luna');
  assert.equal(resolveGradingModel({}, 'grade-exam'), 'gpt-6-luna');
  assert.equal(resolveGradingModel({}, 'grade-exam-summary'), 'gpt-6-luna');
  for (const kind of ['grade', 'grade-exam', 'grade-exam-summary']) {
    assert.equal(resolveGradingModel({ OPENAI_MODEL: '  ', OPENAI_GRADING_MODEL: 'gpt-5-mini-2025-08-07' }, kind), 'gpt-6-luna');
    assert.equal(resolveGradingModel({ OPENAI_MODEL: 'gpt-6-luna', OPENAI_GRADING_MODEL: 'gpt-6-luna' }, kind), 'gpt-6-luna');
  }
});

test('endpoint-specific model overrides take precedence', () => {
  const custom = { OPENAI_MODEL: 'standard-fixture', OPENAI_GRADING_MODEL: 'exam-fixture' };
  assert.equal(resolveGradingModel(custom, 'grade'), 'standard-fixture');
  assert.equal(resolveGradingModel(custom, 'grade-exam'), 'exam-fixture');
  assert.equal(resolveGradingModel(custom, 'grade-exam-summary'), 'exam-fixture');
});

test('oversized exam summaries do not consume quota', async (t) => {
  const calls = mockServices(t);
  const huge = [{ index: 1, details: { summary: 'x'.repeat(40000) } }];
  for (const questionResults of [huge, Array(151).fill({ index: 1 })]) {
    const { status } = await send(summary, { questionResults });
    assert.equal(status, 413);
  }
  assert.deepEqual(calls, []);
});
