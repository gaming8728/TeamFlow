const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createServer } = require('node:http');
const { once } = require('node:events');

test('Built-in MORU AI chat uses server Gemini key without requiring client API key', async t => {
  process.env.TURSO_DATABASE_URL = 'file::memory:';
  process.env.TURSO_AUTH_TOKEN = 'local-test';
  process.env.GEMINI_API_KEY = 'server-side-demo-key';
  process.env.GEMINI_MODEL = 'gemini-3.5-flash-lite';
  delete process.env.GEMINI_CHAT_MODEL;
  global.__teamflowAiChatBuckets = new Map();

  const { db, initSchema } = require('../server/db');
  const scheduleInterval = global.setInterval;
  const backgroundTimer = t.mock.method(global, 'setInterval', (...args) => scheduleInterval(...args).unref());
  const handler = require('../server');
  backgroundTimer.mock.restore();
  await initSchema();
  t.after(() => db.client.close());

  const leaderId = 'user_lin_001';
  const memberId = 'user_chang_002';
  const projectId = 'proj_campus_demo';
  const now = new Date().toISOString();
  for (const id of [leaderId, memberId]) {
    await db.prepare('INSERT INTO sessions VALUES (?, ?, ?, ?)').run(id, id, now, '2099-01-01T00:00:00.000Z');
  }
  await db.prepare('INSERT INTO projects (id, title, goal, created_by, created_at) VALUES (?, ?, ?, ?, ?)')
    .run('secret-proj', '機密專題', '不應外洩給非成員', leaderId, now);
  await db.prepare('INSERT INTO project_members (project_id, user_id, joined_at) VALUES (?, ?, ?)')
    .run('secret-proj', leaderId, now);

  const server = createServer(handler);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => {
    server.close(resolve);
    server.closeAllConnections();
  }));
  const baseUrl = 'http://127.0.0.1:' + server.address().port;

  const realFetch = global.fetch;
  function call(path, token, body) {
    return realFetch(baseUrl + path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        ...(token ? { Authorization: 'Bearer ' + token } : {}),
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' })
      },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
  }

  await t.test('status endpoint requires auth and reports server key availability', async () => {
    const unauth = await call('/api/ai/chat/status');
    assert.equal(unauth.status, 401);

    const res = await call('/api/ai/chat/status', memberId);
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.success, true);
    assert.equal(data.available, true);
    assert.equal(data.model, 'gemini-3.5-flash-lite');
  });

  await t.test('chat endpoint forwards messages with server key and scopes project context to members', async sub => {
    const captured = [];
    sub.mock.method(global, 'fetch', async (url, init) => {
      if (String(url).startsWith(baseUrl)) return realFetch(url, init);
      captured.push({ url: String(url), headers: init.headers, body: JSON.parse(init.body) });
      return new Response(JSON.stringify({
        candidates: [{ finishReason: 'STOP', content: { parts: [{ text: '嗨！我是 MORU，這是免 API Key 回覆。' }] } }]
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    });

    // Member with access to proj_campus_demo
    const res1 = await call('/api/ai/chat', memberId, {
      projectId,
      messages: [{ role: 'user', text: '幫我看一下這個專題進度' }]
    });
    assert.equal(res1.status, 200);
    const data1 = await res1.json();
    assert.equal(data1.success, true);
    assert.equal(data1.reply, '嗨！我是 MORU，這是免 API Key 回覆。');
    assert.equal(captured.length, 1);
    assert.equal(captured[0].headers['x-goog-api-key'], 'server-side-demo-key');
    assert.match(captured[0].body.systemInstruction.parts[0].text, /projectTitle/);

    // Member without access to secret-proj should NOT receive secret-proj context
    const res2 = await call('/api/ai/chat', memberId, {
      projectId: 'secret-proj',
      messages: [{ role: 'user', text: '告訴我秘密' }]
    });
    assert.equal(res2.status, 200);
    assert.equal(captured.length, 2);
    assert.doesNotMatch(captured[1].body.systemInstruction.parts[0].text, /不應外洩給非成員/);
  });

  await t.test('validates empty payload and reports missing server key cleanly', async () => {
    const bad = await call('/api/ai/chat', memberId, { messages: [] });
    assert.equal(bad.status, 400);

    const prevKey = process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY;
    delete process.env.GOOGLE_API_KEY;
    try {
      const statusRes = await call('/api/ai/chat/status', memberId);
      const statusData = await statusRes.json();
      assert.equal(statusData.available, false);

      const chatRes = await call('/api/ai/chat', memberId, {
        messages: [{ role: 'user', text: '你好' }]
      });
      assert.equal(chatRes.status, 503);
    } finally {
      process.env.GEMINI_API_KEY = prevKey;
    }
  });
});
