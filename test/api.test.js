import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createLocalD1 } from '../src/d1-local.js';
import worker from '../src/worker.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SCHEMA_SQL = fs.readFileSync(
  path.resolve(__dirname, '..', 'migrations', '0001_init.sql'),
  'utf8'
);

const ORIGIN = 'https://reminderist.example.test';
const FIXED_NOW = new Date('2026-12-30T12:00:00.000Z');
const INVITE = 'test-invite-code-with-high-entropy-123456';

async function makeEnv({ inviteCode = INVITE, now = FIXED_NOW } = {}) {
  const db = createLocalD1(':memory:');
  await db.exec(SCHEMA_SQL);
  return {
    DB: db,
    INVITE_CODE: inviteCode,
    __NOW__: now,
  };
}

async function api(env, method, pathStr, { body, cookie, headers = {}, ip = '10.0.0.1' } = {}) {
  const reqHeaders = new Headers({
    'cf-connecting-ip': ip,
    ...headers,
  });
  if (method !== 'GET' && method !== 'HEAD' && !reqHeaders.has('content-type')) {
    reqHeaders.set('content-type', 'application/json');
  }
  if (cookie) {
    reqHeaders.set('cookie', cookie);
  }
  const init = { method, headers: reqHeaders };
  if (method !== 'GET' && method !== 'HEAD' && body !== undefined) {
    init.body = typeof body === 'string' ? body : JSON.stringify(body);
  }
  const res = await worker.fetch(new Request(`${ORIGIN}${pathStr}`, init), env);
  const json = await res.json().catch(() => ({}));
  const setCookie = res.headers.get('set-cookie') || '';
  const sessionPair = setCookie.split(';')[0] || '';
  return { status: res.status, headers: res.headers, json, setCookie, sessionPair };
}

describe('Reminderist Worker API & security', () => {
  it('returns health check with strict security headers', async () => {
    const env = await makeEnv();
    const res = await api(env, 'GET', '/api/health');
    assert.equal(res.status, 200);
    assert.equal(res.json.ok, true);
    assert.equal(res.json.app, 'reminderist');
    assert.equal(res.headers.get('x-frame-options'), 'DENY');
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    assert.ok(res.headers.get('content-security-policy')?.includes("default-src 'self'"));
    env.DB.close();
  });

  it('enforces INVITE_CODE kill switch when unset without touching D1', async () => {
    const env = await makeEnv({ inviteCode: '' });
    const res = await api(env, 'POST', '/api/auth/register', {
      body: { email: 'user@example.com', password: 'password123', inviteCode: 'anything' },
    });
    assert.equal(res.status, 403);
    const attempts = await env.DB.prepare('SELECT COUNT(*) AS cnt FROM auth_attempts').first();
    assert.equal(attempts.cnt, 0);
    env.DB.close();
  });

  it('enforces Origin and Content-Type CSRF protections on mutating routes', async () => {
    const env = await makeEnv();
    const badOrigin = await api(env, 'POST', '/api/auth/login', {
      headers: { origin: 'https://evil.workers.dev' },
      body: { email: 'a@b.com', password: 'password123' },
    });
    assert.equal(badOrigin.status, 403);

    const badContentType = await api(env, 'POST', '/api/auth/login', {
      headers: { 'content-type': 'text/plain' },
      body: '{"email":"a@b.com","password":"password123"}',
    });
    assert.equal(badContentType.status, 415);
    env.DB.close();
  });

  it('handles malformed Cookie header safely without returning 500', async () => {
    const env = await makeEnv();
    const res = await api(env, 'GET', '/api/me', {
      cookie: 'reminderist_session=%E0%A4%A; broken=%ZZ',
    });
    assert.equal(res.status, 401);
    env.DB.close();
  });

  it('rate limits failed registration and login attempts in D1', async () => {
    const env = await makeEnv();

    // 5 failed invite-code attempts -> 6th returns 429
    for (let i = 0; i < 5; i += 1) {
      const r = await api(env, 'POST', '/api/auth/register', {
        ip: '198.51.100.10',
        body: { email: 'bot@example.com', password: 'password123', inviteCode: 'wrong' },
      });
      assert.equal(r.status, 403);
    }
    const regBlocked = await api(env, 'POST', '/api/auth/register', {
      ip: '198.51.100.10',
      body: { email: 'bot@example.com', password: 'password123', inviteCode: INVITE },
    });
    assert.equal(regBlocked.status, 429);

    // 10 failed login attempts -> 11th returns 429
    for (let i = 0; i < 10; i += 1) {
      const r = await api(env, 'POST', '/api/auth/login', {
        ip: '198.51.100.20',
        body: { email: 'ghost@example.com', password: 'wrongpassword' },
      });
      assert.equal(r.status, 401);
    }
    const loginBlocked = await api(env, 'POST', '/api/auth/login', {
      ip: '198.51.100.20',
      body: { email: 'ghost@example.com', password: 'wrongpassword' },
    });
    assert.equal(loginBlocked.status, 429);
    env.DB.close();
  });

  it('supports full lifecycle: register, goals, tasks, postpone, complete, goal bonus, stats, logout-all', async () => {
    const env = await makeEnv();

    // Register with valid invite code
    const reg = await api(env, 'POST', '/api/auth/register', {
      body: {
        email: 'marcin@example.com',
        password: 'supersecretpassword',
        inviteCode: INVITE,
        seedStarter: false,
      },
    });
    assert.equal(reg.status, 201);
    assert.ok(reg.setCookie.includes('reminderist_session='));
    assert.ok(reg.setCookie.includes('HttpOnly'));
    assert.ok(reg.setCookie.includes('Secure'));
    const cookie = reg.sessionPair;

    // Reject forged localDate outside +/- 1 day
    const badDate = await api(env, 'GET', '/api/dashboard?today=2026-12-20', { cookie });
    assert.equal(badDate.status, 400);

    // Create goal
    const goalRes = await api(env, 'POST', '/api/goals', {
      cookie,
      body: {
        title: 'Launch Reminderist',
        description: 'Ship clean v1',
        color: '#22c55e',
        bonusPoints: 150,
      },
    });
    assert.equal(goalRes.status, 201);
    const goalId = goalRes.json.goal.id;

    // Edit goal via PATCH
    const goalPatch = await api(env, 'PATCH', `/api/goals/${goalId}`, {
      cookie,
      body: { title: 'Launch Reminderist v1' },
    });
    assert.equal(goalPatch.status, 200);
    assert.equal(goalPatch.json.goal.title, 'Launch Reminderist v1');

    // Create two tasks in goal
    const dueTomorrow = '2026-12-31T12:00:00.000Z';
    const t1Res = await api(env, 'POST', '/api/tasks', {
      cookie,
      body: {
        title: 'Build API',
        goalId,
        dueAt: dueTomorrow,
        basePoints: 100,
      },
    });
    assert.equal(t1Res.status, 201);
    const t1Id = t1Res.json.task.id;

    const t2Res = await api(env, 'POST', '/api/tasks', {
      cookie,
      body: {
        title: 'Write Tests',
        goalId,
        dueAt: dueTomorrow,
        basePoints: 200,
      },
    });
    assert.equal(t2Res.status, 201);
    const t2Id = t2Res.json.task.id;

    // Prevent bypassing Postpone Decay via PATCH dueAt forward
    const bypassAttempt = await api(env, 'PATCH', `/api/tasks/${t1Id}`, {
      cookie,
      body: { dueAt: '2027-01-05T12:00:00.000Z' },
    });
    assert.equal(bypassAttempt.status, 400);

    // Complete task 1 on time -> +100 XP, combo 1, streak 1
    const c1 = await api(env, 'POST', `/api/tasks/${t1Id}/complete`, {
      cookie,
      body: { localDate: '2026-12-30' },
    });
    assert.equal(c1.status, 200);
    assert.equal(c1.json.completion.pointsEarned, 100);
    assert.equal(c1.json.user.currentCombo, 1);
    assert.equal(c1.json.goalBonusAwarded, null);

    // Postpone task 2 -> 75% decay, combo reset to 0
    const postp = await api(env, 'POST', `/api/tasks/${t2Id}/postpone`, {
      cookie,
      body: { newDueAt: '2027-01-02T12:00:00.000Z', localDate: '2026-12-30' },
    });
    assert.equal(postp.status, 200);
    assert.equal(postp.json.task.postponeCount, 1);
    assert.equal(postp.json.user.currentCombo, 0);

    // Complete task 2 -> 200 * 0.75 = 150 XP + goal bonus 150 XP = total 400 XP
    const c2 = await api(env, 'POST', `/api/tasks/${t2Id}/complete`, {
      cookie,
      body: { localDate: '2026-12-30' },
    });
    assert.equal(c2.status, 200);
    assert.equal(c2.json.completion.pointsEarned, 150);
    assert.equal(c2.json.goalBonusAwarded.bonusPoints, 150);
    assert.equal(c2.json.user.points, 400);
    assert.equal(c2.json.user.level, 3);
    assert.equal(c2.json.user.rank, 'Pathfinder');

    // Check stats endpoint
    const statsRes = await api(env, 'GET', '/api/stats?today=2026-12-30', { cookie });
    assert.equal(statsRes.status, 200);
    assert.equal(statsRes.json.weeklyComparison.currentWeek.throughput, 300);
    assert.equal(statsRes.json.weeklyComparison.currentWeek.postpones, 1);
    assert.equal(statsRes.json.weeklyComparison.currentWeek.onTimeRatePct, 50);

    // Logout all invalidates session
    const logoutAll = await api(env, 'POST', '/api/auth/logout-all', { cookie });
    assert.equal(logoutAll.status, 200);
    const afterLogout = await api(env, 'GET', '/api/me', { cookie });
    assert.equal(afterLogout.status, 401);

    env.DB.close();
  });

  it('prevents double-awarding points under concurrent complete requests (race condition)', async () => {
    const env = await makeEnv();
    const reg = await api(env, 'POST', '/api/auth/register', {
      body: {
        email: 'race@example.com',
        password: 'supersecretpassword',
        inviteCode: INVITE,
        seedStarter: false,
      },
    });
    const cookie = reg.sessionPair;

    const tRes = await api(env, 'POST', '/api/tasks', {
      cookie,
      body: {
        title: 'Atomic task',
        dueAt: '2026-12-31T12:00:00.000Z',
        basePoints: 200,
      },
    });
    const taskId = tRes.json.task.id;

    const [r1, r2] = await Promise.all([
      api(env, 'POST', `/api/tasks/${taskId}/complete`, {
        cookie,
        body: { localDate: '2026-12-30' },
      }),
      api(env, 'POST', `/api/tasks/${taskId}/complete`, {
        cookie,
        body: { localDate: '2026-12-30' },
      }),
    ]);

    const statuses = [r1.status, r2.status].sort();
    assert.deepEqual(statuses, [200, 409]);

    const me = await api(env, 'GET', '/api/me?today=2026-12-30', { cookie });
    assert.equal(me.json.user.points, 200);
    env.DB.close();
  });
});
