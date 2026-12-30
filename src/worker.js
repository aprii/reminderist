import {
  DUMMY_PASSWORD_HASH,
  SESSION_COOKIE_NAME,
  SESSION_TTL_SECONDS,
  buildClearSessionCookie,
  buildSessionCookie,
  generateSessionToken,
  hashPassword,
  parseCookies,
  sha256Hex,
  verifyInviteCode,
  verifyPassword,
} from './auth.js';
import {
  DEFAULT_GOAL_BONUS,
  DIFFICULTY_PRESETS,
  MAX_BASE_POINTS,
  MIN_BASE_POINTS,
  calculateTaskCompletion,
  getEffectiveStreak,
  getLevelInfo,
  isValidDateString,
  previewPostponeImpact,
  validateLocalDate,
} from './gamification.js';
import { buildStats } from './stats.js';

const MAX_BODY_BYTES = 32 * 1024;
const MAX_GOALS_PER_USER = 50;
const MAX_TASKS_PER_USER = 500;

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const HEX_COLOR_REGEX = /^#[0-9a-fA-F]{6}$/;

const SECURITY_HEADERS = {
  'Content-Security-Policy':
    "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; object-src 'none'",
  'X-Frame-Options': 'DENY',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
};

function withSecurityHeaders(response, { isApi = false } = {}) {
  const headers = new Headers(response.headers);
  for (const [key, value] of Object.entries(SECURITY_HEADERS)) {
    if (!headers.has(key)) {
      headers.set(key, value);
    }
  }
  if (isApi) {
    headers.set('Cache-Control', 'no-store');
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

function jsonResponse(data, status = 200, extraHeaders = {}) {
  const headers = new Headers({
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...SECURITY_HEADERS,
    ...extraHeaders,
  });
  return new Response(JSON.stringify(data), { status, headers });
}

function errorResponse(message, status = 400, extraHeaders = {}) {
  return jsonResponse({ error: message }, status, extraHeaders);
}

function getClientIp(request) {
  const cfIp = request.headers.get('cf-connecting-ip');
  if (cfIp) return cfIp.trim();
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) return forwarded.split(',')[0].trim();
  return '127.0.0.1';
}

function isHttpsRequest(request, url) {
  if (url.protocol === 'https:') return true;
  const proto = request.headers.get('x-forwarded-proto');
  return proto === 'https';
}

/**
 * Validates Origin, Sec-Fetch-Site, and Content-Type for mutating API methods.
 */
function checkMutationSecurity(request, url) {
  const origin = request.headers.get('origin');
  if (origin && origin !== url.origin) {
    return errorResponse('Forbidden: invalid request origin.', 403);
  }
  const secFetchSite = request.headers.get('sec-fetch-site');
  if (secFetchSite && secFetchSite !== 'same-origin' && secFetchSite !== 'none') {
    return errorResponse('Forbidden: cross-site request blocked.', 403);
  }
  const contentType = (request.headers.get('content-type') || '')
    .split(';')[0]
    .trim()
    .toLowerCase();
  if (contentType !== 'application/json') {
    return errorResponse('Content-Type must be application/json.', 415);
  }
  return null;
}

async function readJsonBody(request) {
  const contentLength = Number(request.headers.get('content-length'));
  if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) {
    return { error: errorResponse('Request body too large.', 413) };
  }
  const text = await request.text();
  if (new TextEncoder().encode(text).byteLength > MAX_BODY_BYTES) {
    return { error: errorResponse('Request body too large.', 413) };
  }
  if (!text.trim()) {
    return { data: {} };
  }
  try {
    const parsed = JSON.parse(text);
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { error: errorResponse('JSON body must be an object.', 400) };
    }
    return { data: parsed };
  } catch {
    return { error: errorResponse('Invalid JSON body.', 400) };
  }
}

async function checkRateLimit(db, key, maxAttempts, windowSeconds, nowSec) {
  const row = await db
    .prepare('SELECT window_start, attempt_count FROM auth_attempts WHERE key = ?')
    .bind(key)
    .first();
  if (!row) return { allowed: true };
  const elapsed = nowSec - Number(row.window_start);
  if (elapsed >= windowSeconds) {
    return { allowed: true };
  }
  if (Number(row.attempt_count) >= maxAttempts) {
    return { allowed: false, retryAfter: Math.max(1, windowSeconds - elapsed) };
  }
  return { allowed: true };
}

async function recordAuthAttempt(db, key, windowSeconds, nowSec) {
  const row = await db
    .prepare('SELECT window_start, attempt_count FROM auth_attempts WHERE key = ?')
    .bind(key)
    .first();
  if (row && nowSec - Number(row.window_start) < windowSeconds) {
    await db
      .prepare('UPDATE auth_attempts SET attempt_count = attempt_count + 1 WHERE key = ?')
      .bind(key)
      .run();
  } else {
    await db
      .prepare(
        'INSERT INTO auth_attempts (key, window_start, attempt_count) VALUES (?, ?, 1) ON CONFLICT(key) DO UPDATE SET window_start = excluded.window_start, attempt_count = 1'
      )
      .bind(key, nowSec)
      .run();
  }
  // Opportunistic cleanup of stale rate-limit windows older than 2 hours
  await db
    .prepare('DELETE FROM auth_attempts WHERE window_start < ?')
    .bind(nowSec - 7200)
    .run();
}

async function clearAuthAttempt(db, key) {
  await db.prepare('DELETE FROM auth_attempts WHERE key = ?').bind(key).run();
}

function serializeUser(user, today) {
  const levelInfo = getLevelInfo(user.points);
  const effectiveStreak = getEffectiveStreak(
    user.last_completed_date,
    user.current_streak,
    today
  );
  return {
    id: user.id,
    email: user.email,
    points: levelInfo.points,
    level: levelInfo.level,
    rank: levelInfo.rank,
    currentLevelPoints: levelInfo.currentLevelPoints,
    nextLevelPoints: levelInfo.nextLevelPoints,
    pointsToNextLevel: levelInfo.pointsToNextLevel,
    levelProgressPct: levelInfo.progressPct,
    currentStreak: effectiveStreak,
    bestStreak: Math.max(effectiveStreak, Number(user.best_streak) || 0),
    currentCombo: Number(user.current_combo) || 0,
    bestCombo: Number(user.best_combo) || 0,
    lastCompletedDate: user.last_completed_date || null,
    createdAt: user.created_at,
  };
}

async function createSessionForUser(db, userId, now) {
  const token = generateSessionToken();
  const tokenHash = await sha256Hex(token);
  const createdAt = now.toISOString();
  const expiresAt = new Date(now.getTime() + SESSION_TTL_SECONDS * 1000).toISOString();
  await db
    .prepare(
      'INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)'
    )
    .bind(tokenHash, userId, expiresAt, createdAt)
    .run();
  return token;
}

async function cleanupExpiredSessions(db, nowIso) {
  await db.prepare('DELETE FROM sessions WHERE expires_at <= ?').bind(nowIso).run();
}

async function getAuthenticatedUser(request, db, nowIso) {
  const cookies = parseCookies(request.headers.get('cookie'));
  const token = cookies[SESSION_COOKIE_NAME];
  if (!token) return null;
  const tokenHash = await sha256Hex(token);
  const row = await db
    .prepare(
      `SELECT u.*, s.expires_at AS session_expires_at, s.token_hash AS session_token_hash
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ?`
    )
    .bind(tokenHash)
    .first();
  if (!row) return null;
  if (row.session_expires_at <= nowIso) {
    await db.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(tokenHash).run();
    return null;
  }
  return { user: row, tokenHash };
}

function validateIsoDateTime(value) {
  if (typeof value !== 'string' || !value.trim()) return null;
  const ms = Date.parse(value);
  if (!Number.isFinite(ms)) return null;
  return new Date(ms).toISOString();
}

async function seedStarterData(db, userId, now) {
  const goalId = crypto.randomUUID();
  const nowIso = now.toISOString();
  const inOneDay = new Date(now.getTime() + 24 * 60 * 60 * 1000).toISOString();
  const inThreeDays = new Date(now.getTime() + 3 * 24 * 60 * 60 * 1000).toISOString();
  const targetDate = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10);

  await db.batch([
    db
      .prepare(
        'INSERT INTO goals (id, user_id, title, description, color, target_date, bonus_points, bonus_awarded, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)'
      )
      .bind(
        goalId,
        userId,
        'Pierwszy sprint w Reminderist',
        'Ukończ oba zadania na czas, aby zbudować On-Time Combo i zgarnąć bonus za cel.',
        '#6366f1',
        targetDate,
        DEFAULT_GOAL_BONUS,
        nowIso
      ),
    db
      .prepare(
        'INSERT INTO tasks (id, user_id, goal_id, title, notes, due_at, base_points, postpone_count, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?)'
      )
      .bind(
        crypto.randomUUID(),
        userId,
        goalId,
        'Zaplanuj najważniejsze zadanie na dziś',
        'Wybierz trudność i ustaw realny termin — przekładanie obniża punkty.',
        inOneDay,
        50,
        'pending',
        nowIso
      ),
    db
      .prepare(
        'INSERT INTO tasks (id, user_id, goal_id, title, notes, due_at, base_points, postpone_count, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?)'
      )
      .bind(
        crypto.randomUUID(),
        userId,
        goalId,
        'Wykonaj blok głębokiej pracy (Deep Work)',
        'Ukończenie przed terminem zwiększa mnożnik On-Time Combo.',
        inThreeDays,
        200,
        'pending',
        nowIso
      ),
  ]);
}

async function handleApi(request, env, url) {
  const db = env.DB;
  const method = request.method.toUpperCase();
  const path = url.pathname;
  const now = env.__NOW__ instanceof Date ? env.__NOW__ : new Date();
  const nowIso = now.toISOString();
  const nowSec = Math.floor(now.getTime() / 1000);
  const secureCookie = isHttpsRequest(request, url);

  // Health check
  if (method === 'GET' && path === '/api/health') {
    return jsonResponse({ ok: true, app: 'reminderist' });
  }

  // CSRF + Content-Type checks for mutating endpoints
  if (method === 'POST' || method === 'PATCH' || method === 'DELETE') {
    const securityErr = checkMutationSecurity(request, url);
    if (securityErr) return securityErr;
  }

  // --- AUTH: REGISTER ---
  if (method === 'POST' && path === '/api/auth/register') {
    // Kill switch BEFORE touching D1
    const expectedInvite = typeof env.INVITE_CODE === 'string' ? env.INVITE_CODE.trim() : '';
    if (!expectedInvite) {
      return errorResponse('Registration is currently disabled.', 403);
    }

    const ip = getClientIp(request);
    const globalKey = 'register:global';
    const ipKey = `register:ip:${ip}`;

    const globalLimit = await checkRateLimit(db, globalKey, 30, 3600, nowSec);
    if (!globalLimit.allowed) {
      return errorResponse('Too many registration attempts. Please try again later.', 429, {
        'Retry-After': String(globalLimit.retryAfter),
      });
    }
    const ipLimit = await checkRateLimit(db, ipKey, 5, 900, nowSec);
    if (!ipLimit.allowed) {
      return errorResponse('Too many registration attempts from this IP. Please try again later.', 429, {
        'Retry-After': String(ipLimit.retryAfter),
      });
    }

    // Count every registration attempt against global budget to protect D1
    await recordAuthAttempt(db, globalKey, 3600, nowSec);

    const { data, error } = await readJsonBody(request);
    if (error) return error;

    const inviteCode = typeof data.inviteCode === 'string' ? data.inviteCode.trim() : '';
    const inviteOk = await verifyInviteCode(inviteCode, expectedInvite);
    if (!inviteOk) {
      await recordAuthAttempt(db, ipKey, 900, nowSec);
      return errorResponse('Invalid invite code.', 403);
    }

    const email = typeof data.email === 'string' ? data.email.trim().toLowerCase() : '';
    const password = typeof data.password === 'string' ? data.password : '';
    if (!email || email.length > 254 || !EMAIL_REGEX.test(email)) {
      await recordAuthAttempt(db, ipKey, 900, nowSec);
      return errorResponse('Please provide a valid email address.', 400);
    }
    if (password.length < 8 || password.length > 128) {
      await recordAuthAttempt(db, ipKey, 900, nowSec);
      return errorResponse('Password must be between 8 and 128 characters.', 400);
    }

    const existing = await db
      .prepare('SELECT id FROM users WHERE email = ?')
      .bind(email)
      .first();
    if (existing) {
      await recordAuthAttempt(db, ipKey, 900, nowSec);
      return errorResponse('Unable to create account with this email.', 409);
    }

    const userId = crypto.randomUUID();
    const passwordHash = await hashPassword(password);
    await db
      .prepare(
        'INSERT INTO users (id, email, password_hash, points, current_streak, best_streak, current_combo, best_combo, last_completed_date, created_at) VALUES (?, ?, ?, 0, 0, 0, 0, 0, NULL, ?)'
      )
      .bind(userId, email, passwordHash, nowIso)
      .run();

    if (data.seedStarter !== false) {
      await seedStarterData(db, userId, now);
    }

    await cleanupExpiredSessions(db, nowIso);
    const token = await createSessionForUser(db, userId, now);
    const userRow = await db.prepare('SELECT * FROM users WHERE id = ?').bind(userId).first();
    const today = nowIso.slice(0, 10);

    return jsonResponse(
      { user: serializeUser(userRow, today) },
      201,
      { 'Set-Cookie': buildSessionCookie(token, { secure: secureCookie }) }
    );
  }

  // --- AUTH: LOGIN ---
  if (method === 'POST' && path === '/api/auth/login') {
    const ip = getClientIp(request);
    const ipKey = `login:ip:${ip}`;
    const ipLimit = await checkRateLimit(db, ipKey, 10, 900, nowSec);
    if (!ipLimit.allowed) {
      return errorResponse('Too many login attempts. Please try again later.', 429, {
        'Retry-After': String(ipLimit.retryAfter),
      });
    }

    const { data, error } = await readJsonBody(request);
    if (error) return error;

    const email = typeof data.email === 'string' ? data.email.trim().toLowerCase() : '';
    const password = typeof data.password === 'string' ? data.password : '';
    if (!email || !password || password.length > 128) {
      await recordAuthAttempt(db, ipKey, 900, nowSec);
      return errorResponse('Invalid email or password.', 401);
    }

    const emailKey = `login:email:${email}`;
    const emailLimit = await checkRateLimit(db, emailKey, 10, 900, nowSec);
    if (!emailLimit.allowed) {
      return errorResponse('Too many login attempts. Please try again later.', 429, {
        'Retry-After': String(emailLimit.retryAfter),
      });
    }

    const userRow = await db
      .prepare('SELECT * FROM users WHERE email = ?')
      .bind(email)
      .first();

    if (!userRow) {
      await verifyPassword(password, DUMMY_PASSWORD_HASH);
      await recordAuthAttempt(db, ipKey, 900, nowSec);
      await recordAuthAttempt(db, emailKey, 900, nowSec);
      return errorResponse('Invalid email or password.', 401);
    }

    const valid = await verifyPassword(password, userRow.password_hash);
    if (!valid) {
      await recordAuthAttempt(db, ipKey, 900, nowSec);
      await recordAuthAttempt(db, emailKey, 900, nowSec);
      return errorResponse('Invalid email or password.', 401);
    }

    await clearAuthAttempt(db, emailKey);
    await cleanupExpiredSessions(db, nowIso);
    const token = await createSessionForUser(db, userRow.id, now);
    const today = nowIso.slice(0, 10);

    return jsonResponse(
      { user: serializeUser(userRow, today) },
      200,
      { 'Set-Cookie': buildSessionCookie(token, { secure: secureCookie }) }
    );
  }

  // --- AUTH: LOGOUT ---
  if (method === 'POST' && path === '/api/auth/logout') {
    const cookies = parseCookies(request.headers.get('cookie'));
    const token = cookies[SESSION_COOKIE_NAME];
    if (token) {
      const tokenHash = await sha256Hex(token);
      await db.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(tokenHash).run();
    }
    return jsonResponse(
      { ok: true },
      200,
      { 'Set-Cookie': buildClearSessionCookie({ secure: secureCookie }) }
    );
  }

  // All remaining /api/* routes require authentication
  const auth = await getAuthenticatedUser(request, db, nowIso);
  if (!auth) {
    return errorResponse('Authentication required.', 401);
  }
  const { user } = auth;

  // --- AUTH: LOGOUT ALL ---
  if (method === 'POST' && path === '/api/auth/logout-all') {
    await db.prepare('DELETE FROM sessions WHERE user_id = ?').bind(user.id).run();
    return jsonResponse(
      { ok: true },
      200,
      { 'Set-Cookie': buildClearSessionCookie({ secure: secureCookie }) }
    );
  }

  // --- ME ---
  if (method === 'GET' && path === '/api/me') {
    const todayCheck = validateLocalDate(url.searchParams.get('today'), now);
    if (!todayCheck.ok) {
      return errorResponse(todayCheck.error, 400);
    }
    return jsonResponse({ user: serializeUser(user, todayCheck.date) });
  }

  // --- DASHBOARD ---
  if (method === 'GET' && path === '/api/dashboard') {
    const todayCheck = validateLocalDate(url.searchParams.get('today'), now);
    if (!todayCheck.ok) {
      return errorResponse(todayCheck.error, 400);
    }
    const localDate = todayCheck.date;

    const [goalsRes, tasksRes, eventsRes] = await Promise.all([
      db
        .prepare('SELECT * FROM goals WHERE user_id = ? ORDER BY created_at DESC')
        .bind(user.id)
        .all(),
      db
        .prepare(
          'SELECT * FROM tasks WHERE user_id = ? ORDER BY CASE WHEN status = \'pending\' THEN 0 ELSE 1 END, due_at ASC, created_at DESC'
        )
        .bind(user.id)
        .all(),
      db
        .prepare(
          'SELECT * FROM point_events WHERE user_id = ? ORDER BY created_at DESC LIMIT 25'
        )
        .bind(user.id)
        .all(),
    ]);

    const taskCountsByGoal = new Map();
    for (const t of tasksRes.results) {
      if (!t.goal_id) continue;
      const entry = taskCountsByGoal.get(t.goal_id) || { total: 0, completed: 0 };
      entry.total += 1;
      if (t.status === 'completed') entry.completed += 1;
      taskCountsByGoal.set(t.goal_id, entry);
    }

    const goals = goalsRes.results.map((g) => {
      const counts = taskCountsByGoal.get(g.id) || { total: 0, completed: 0 };
      return {
        id: g.id,
        title: g.title,
        description: g.description,
        color: g.color,
        targetDate: g.target_date,
        bonusPoints: g.bonus_points,
        bonusAwarded: Boolean(g.bonus_awarded),
        totalTasks: counts.total,
        completedTasks: counts.completed,
        progressPct:
          counts.total > 0 ? Math.round((counts.completed / counts.total) * 100) : 0,
        createdAt: g.created_at,
      };
    });

    const effectiveStreak = getEffectiveStreak(
      user.last_completed_date,
      user.current_streak,
      localDate
    );

    const tasks = tasksRes.results.map((t) => {
      const isPending = t.status === 'pending';
      const rewardPreview = isPending
        ? calculateTaskCompletion({
            basePoints: t.base_points,
            postponeCount: t.postpone_count,
            dueAt: t.due_at,
            nowIso,
            currentCombo: user.current_combo,
            currentStreak: effectiveStreak,
            lastCompletedDate: user.last_completed_date,
            localDate,
          })
        : null;
      const postponePreview = isPending
        ? previewPostponeImpact(t.base_points, t.postpone_count)
        : null;

      return {
        id: t.id,
        goalId: t.goal_id,
        title: t.title,
        notes: t.notes,
        dueAt: t.due_at,
        basePoints: t.base_points,
        postponeCount: t.postpone_count,
        status: t.status,
        pointsEarned: t.points_earned,
        wasOnTime: t.was_on_time === null ? null : Boolean(t.was_on_time),
        completedAt: t.completed_at,
        createdAt: t.created_at,
        rewardPreview,
        postponePreview,
      };
    });

    const recentEvents = eventsRes.results.map((ev) => {
      let metadata = {};
      try {
        metadata = JSON.parse(ev.metadata_json || '{}');
      } catch {
        metadata = {};
      }
      return {
        id: ev.id,
        taskId: ev.task_id,
        goalId: ev.goal_id,
        eventType: ev.event_type,
        pointsDelta: ev.points_delta,
        metadata,
        createdAt: ev.created_at,
      };
    });

    return jsonResponse({
      today: localDate,
      user: serializeUser(user, localDate),
      goals,
      tasks,
      recentEvents,
      presets: DIFFICULTY_PRESETS,
    });
  }

  // --- STATS ---
  if (method === 'GET' && path === '/api/stats') {
    const todayCheck = validateLocalDate(url.searchParams.get('today'), now);
    if (!todayCheck.ok) {
      return errorResponse(todayCheck.error, 400);
    }
    const localDate = todayCheck.date;

    const [completedTasksRes, eventsRes] = await Promise.all([
      db
        .prepare(
          "SELECT id, base_points, points_earned, was_on_time, postpone_count, completed_at FROM tasks WHERE user_id = ? AND status = 'completed'"
        )
        .bind(user.id)
        .all(),
      db
        .prepare(
          'SELECT id, task_id, goal_id, event_type, points_delta, metadata_json, created_at FROM point_events WHERE user_id = ?'
        )
        .bind(user.id)
        .all(),
    ]);

    const stats = buildStats({
      user,
      completedTasks: completedTasksRes.results,
      pointEvents: eventsRes.results,
      today: localDate,
    });

    return jsonResponse(stats);
  }

  // --- GOALS: CREATE ---
  if (method === 'POST' && path === '/api/goals') {
    const countRow = await db
      .prepare('SELECT COUNT(*) AS cnt FROM goals WHERE user_id = ?')
      .bind(user.id)
      .first();
    if (Number(countRow?.cnt || 0) >= MAX_GOALS_PER_USER) {
      return errorResponse(`Goal limit reached (max ${MAX_GOALS_PER_USER}).`, 400);
    }

    const { data, error } = await readJsonBody(request);
    if (error) return error;

    const title = typeof data.title === 'string' ? data.title.trim() : '';
    const description = typeof data.description === 'string' ? data.description.trim() : '';
    const color = typeof data.color === 'string' ? data.color.trim() : '#6366f1';
    const targetDate =
      data.targetDate === undefined || data.targetDate === null || data.targetDate === ''
        ? null
        : String(data.targetDate).trim();
    const bonusPoints =
      data.bonusPoints === undefined ? DEFAULT_GOAL_BONUS : Number(data.bonusPoints);

    if (!title || title.length > 120) {
      return errorResponse('Goal title must be between 1 and 120 characters.', 400);
    }
    if (description.length > 1000) {
      return errorResponse('Goal description must be at most 1000 characters.', 400);
    }
    if (!HEX_COLOR_REGEX.test(color)) {
      return errorResponse('Goal color must be a valid hex color (e.g. #6366f1).', 400);
    }
    if (targetDate !== null && !isValidDateString(targetDate)) {
      return errorResponse('Invalid targetDate (expected YYYY-MM-DD).', 400);
    }
    if (!Number.isInteger(bonusPoints) || bonusPoints < 0 || bonusPoints > 2000) {
      return errorResponse('bonusPoints must be an integer between 0 and 2000.', 400);
    }

    const id = crypto.randomUUID();
    await db
      .prepare(
        'INSERT INTO goals (id, user_id, title, description, color, target_date, bonus_points, bonus_awarded, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)'
      )
      .bind(id, user.id, title, description, color, targetDate, bonusPoints, nowIso)
      .run();

    return jsonResponse(
      {
        goal: {
          id,
          title,
          description,
          color,
          targetDate,
          bonusPoints,
          bonusAwarded: false,
          totalTasks: 0,
          completedTasks: 0,
          progressPct: 0,
          createdAt: nowIso,
        },
      },
      201
    );
  }

  // --- GOALS: PATCH / DELETE ---
  const goalMatch = path.match(/^\/api\/goals\/([a-zA-Z0-9_-]+)$/);
  if (goalMatch) {
    const goalId = goalMatch[1];
    if (method === 'PATCH') {
      const existing = await db
        .prepare('SELECT * FROM goals WHERE id = ? AND user_id = ?')
        .bind(goalId, user.id)
        .first();
      if (!existing) return errorResponse('Goal not found.', 404);

      const { data, error } = await readJsonBody(request);
      if (error) return error;

      const title =
        data.title !== undefined ? String(data.title).trim() : existing.title;
      const description =
        data.description !== undefined ? String(data.description).trim() : existing.description;
      const color =
        data.color !== undefined ? String(data.color).trim() : existing.color;
      const targetDate =
        data.targetDate !== undefined
          ? data.targetDate === null || data.targetDate === ''
            ? null
            : String(data.targetDate).trim()
          : existing.target_date;
      const bonusPoints =
        data.bonusPoints !== undefined ? Number(data.bonusPoints) : existing.bonus_points;

      if (!title || title.length > 120) {
        return errorResponse('Goal title must be between 1 and 120 characters.', 400);
      }
      if (description.length > 1000) {
        return errorResponse('Goal description must be at most 1000 characters.', 400);
      }
      if (!HEX_COLOR_REGEX.test(color)) {
        return errorResponse('Goal color must be a valid hex color.', 400);
      }
      if (targetDate !== null && !isValidDateString(targetDate)) {
        return errorResponse('Invalid targetDate (expected YYYY-MM-DD).', 400);
      }
      if (!Number.isInteger(bonusPoints) || bonusPoints < 0 || bonusPoints > 2000) {
        return errorResponse('bonusPoints must be an integer between 0 and 2000.', 400);
      }

      await db
        .prepare(
          'UPDATE goals SET title = ?, description = ?, color = ?, target_date = ?, bonus_points = ? WHERE id = ? AND user_id = ?'
        )
        .bind(title, description, color, targetDate, bonusPoints, goalId, user.id)
        .run();

      return jsonResponse({
        goal: {
          id: goalId,
          title,
          description,
          color,
          targetDate,
          bonusPoints,
          bonusAwarded: Boolean(existing.bonus_awarded),
          createdAt: existing.created_at,
        },
      });
    }

    if (method === 'DELETE') {
      const res = await db
        .prepare('DELETE FROM goals WHERE id = ? AND user_id = ?')
        .bind(goalId, user.id)
        .run();
      if (res.meta.changes === 0) return errorResponse('Goal not found.', 404);
      return jsonResponse({ ok: true });
    }
  }

  // --- TASKS: CREATE ---
  if (method === 'POST' && path === '/api/tasks') {
    const countRow = await db
      .prepare('SELECT COUNT(*) AS cnt FROM tasks WHERE user_id = ?')
      .bind(user.id)
      .first();
    if (Number(countRow?.cnt || 0) >= MAX_TASKS_PER_USER) {
      return errorResponse(`Task limit reached (max ${MAX_TASKS_PER_USER}).`, 400);
    }

    const { data, error } = await readJsonBody(request);
    if (error) return error;

    const title = typeof data.title === 'string' ? data.title.trim() : '';
    const notes = typeof data.notes === 'string' ? data.notes.trim() : '';
    const dueAt = validateIsoDateTime(data.dueAt);
    const basePoints = Number(data.basePoints);
    const goalId =
      data.goalId === undefined || data.goalId === null || data.goalId === ''
        ? null
        : String(data.goalId).trim();

    if (!title || title.length > 160) {
      return errorResponse('Task title must be between 1 and 160 characters.', 400);
    }
    if (notes.length > 2000) {
      return errorResponse('Task notes must be at most 2000 characters.', 400);
    }
    if (!dueAt) {
      return errorResponse('Please provide a valid dueAt ISO timestamp.', 400);
    }
    if (
      !Number.isInteger(basePoints) ||
      basePoints < MIN_BASE_POINTS ||
      basePoints > MAX_BASE_POINTS
    ) {
      return errorResponse(
        `basePoints must be an integer between ${MIN_BASE_POINTS} and ${MAX_BASE_POINTS}.`,
        400
      );
    }

    if (goalId) {
      const goal = await db
        .prepare('SELECT id FROM goals WHERE id = ? AND user_id = ?')
        .bind(goalId, user.id)
        .first();
      if (!goal) {
        return errorResponse('Selected goal does not exist.', 400);
      }
    }

    const id = crypto.randomUUID();
    await db
      .prepare(
        'INSERT INTO tasks (id, user_id, goal_id, title, notes, due_at, base_points, postpone_count, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?)'
      )
      .bind(id, user.id, goalId, title, notes, dueAt, basePoints, 'pending', nowIso)
      .run();

    return jsonResponse(
      {
        task: {
          id,
          goalId,
          title,
          notes,
          dueAt,
          basePoints,
          postponeCount: 0,
          status: 'pending',
          pointsEarned: null,
          wasOnTime: null,
          completedAt: null,
          createdAt: nowIso,
        },
      },
      201
    );
  }

  // --- TASKS: POSTPONE ---
  const postponeMatch = path.match(/^\/api\/tasks\/([a-zA-Z0-9_-]+)\/postpone$/);
  if (method === 'POST' && postponeMatch) {
    const taskId = postponeMatch[1];
    const { data, error } = await readJsonBody(request);
    if (error) return error;

    const localDateCheck = validateLocalDate(data.localDate, now);
    if (!localDateCheck.ok) {
      return errorResponse(localDateCheck.error, 400);
    }

    const newDueAt = validateIsoDateTime(data.newDueAt);
    if (!newDueAt) {
      return errorResponse('Please provide a valid newDueAt ISO timestamp.', 400);
    }

    const task = await db
      .prepare('SELECT * FROM tasks WHERE id = ? AND user_id = ?')
      .bind(taskId, user.id)
      .first();
    if (!task) return errorResponse('Task not found.', 404);
    if (task.status !== 'pending') {
      return errorResponse('Completed tasks cannot be postponed.', 409);
    }

    if (Date.parse(newDueAt) <= Date.parse(task.due_at)) {
      return errorResponse('New due date must be later than the current due date.', 400);
    }

    const impact = previewPostponeImpact(task.base_points, task.postpone_count);
    const nextPostponeCount = task.postpone_count + 1;
    const eventId = crypto.randomUUID();
    const metadata = JSON.stringify({
      taskTitle: task.title,
      previousDueAt: task.due_at,
      newDueAt,
      postponeCount: nextPostponeCount,
      remainingPct: impact.nextPct,
      pointsLost: impact.pointsLost,
      localDate: localDateCheck.date,
    });

    const updateRes = await db
      .prepare(
        "UPDATE tasks SET due_at = ?, postpone_count = postpone_count + 1 WHERE id = ? AND user_id = ? AND status = 'pending'"
      )
      .bind(newDueAt, taskId, user.id)
      .run();

    if (updateRes.meta.changes !== 1) {
      return errorResponse('Task could not be postponed.', 409);
    }

    await db.batch([
      db.prepare('UPDATE users SET current_combo = 0 WHERE id = ?').bind(user.id),
      db
        .prepare(
          'INSERT INTO point_events (id, user_id, task_id, goal_id, event_type, points_delta, metadata_json, created_at) VALUES (?, ?, ?, ?, ?, 0, ?, ?)'
        )
        .bind(eventId, user.id, taskId, task.goal_id, 'postpone', metadata, nowIso),
    ]);

    const updatedUser = await db
      .prepare('SELECT * FROM users WHERE id = ?')
      .bind(user.id)
      .first();

    return jsonResponse({
      task: {
        id: task.id,
        dueAt: newDueAt,
        postponeCount: nextPostponeCount,
      },
      impact,
      user: serializeUser(updatedUser, localDateCheck.date),
    });
  }

  // --- TASKS: COMPLETE (race-condition safe) ---
  const completeMatch = path.match(/^\/api\/tasks\/([a-zA-Z0-9_-]+)\/complete$/);
  if (method === 'POST' && completeMatch) {
    const taskId = completeMatch[1];
    const { data, error } = await readJsonBody(request);
    if (error) return error;

    const localDateCheck = validateLocalDate(data.localDate, now);
    if (!localDateCheck.ok) {
      return errorResponse(localDateCheck.error, 400);
    }
    const localDate = localDateCheck.date;

    const task = await db
      .prepare('SELECT * FROM tasks WHERE id = ? AND user_id = ?')
      .bind(taskId, user.id)
      .first();
    if (!task) return errorResponse('Task not found.', 404);
    if (task.status !== 'pending') {
      return errorResponse('Task is already completed.', 409);
    }

    const effectiveStreak = getEffectiveStreak(
      user.last_completed_date,
      user.current_streak,
      localDate
    );

    const completion = calculateTaskCompletion({
      basePoints: task.base_points,
      postponeCount: task.postpone_count,
      dueAt: task.due_at,
      nowIso,
      currentCombo: user.current_combo,
      currentStreak: effectiveStreak,
      lastCompletedDate: user.last_completed_date,
      localDate,
    });

    // Step 1: Conditional UPDATE first; verify changes === 1 to prevent double-awarding under concurrency
    const claimRes = await db
      .prepare(
        "UPDATE tasks SET status = 'completed', points_earned = ?, was_on_time = ?, completed_at = ? WHERE id = ? AND user_id = ? AND status = 'pending'"
      )
      .bind(
        completion.pointsEarned,
        completion.wasOnTime ? 1 : 0,
        nowIso,
        taskId,
        user.id
      )
      .run();

    if (claimRes.meta.changes !== 1) {
      return errorResponse('Task is already completed.', 409);
    }

    // Step 2: Award task points and log event
    const nextBestStreak = Math.max(Number(user.best_streak) || 0, completion.nextStreak);
    const nextBestCombo = Math.max(Number(user.best_combo) || 0, completion.nextCombo);
    const taskEventId = crypto.randomUUID();
    const taskMetadata = JSON.stringify({
      taskTitle: task.title,
      basePoints: task.base_points,
      postponeCount: task.postpone_count,
      wasOnTime: completion.wasOnTime,
      isOverdue: completion.isOverdue,
      comboMultiplier: completion.comboMultiplier,
      streakMultiplier: completion.streakMultiplier,
      nextCombo: completion.nextCombo,
      nextStreak: completion.nextStreak,
      localDate,
    });

    await db.batch([
      db
        .prepare(
          'UPDATE users SET points = points + ?, current_streak = ?, best_streak = ?, current_combo = ?, best_combo = ?, last_completed_date = ? WHERE id = ?'
        )
        .bind(
          completion.pointsEarned,
          completion.nextStreak,
          nextBestStreak,
          completion.nextCombo,
          nextBestCombo,
          localDate,
          user.id
        ),
      db
        .prepare(
          'INSERT INTO point_events (id, user_id, task_id, goal_id, event_type, points_delta, metadata_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
        )
        .bind(
          taskEventId,
          user.id,
          taskId,
          task.goal_id,
          'task_complete',
          completion.pointsEarned,
          taskMetadata,
          nowIso
        ),
    ]);

    // Step 3: Check one-time thematic goal bonus atomically
    let goalBonusAwarded = null;
    if (task.goal_id) {
      const remaining = await db
        .prepare(
          "SELECT COUNT(*) AS cnt FROM tasks WHERE goal_id = ? AND user_id = ? AND status = 'pending'"
        )
        .bind(task.goal_id, user.id)
        .first();
      if (Number(remaining?.cnt || 0) === 0) {
        const goal = await db
          .prepare('SELECT * FROM goals WHERE id = ? AND user_id = ?')
          .bind(task.goal_id, user.id)
          .first();
        if (goal && !goal.bonus_awarded && goal.bonus_points > 0) {
          const claimGoal = await db
            .prepare(
              'UPDATE goals SET bonus_awarded = 1 WHERE id = ? AND user_id = ? AND bonus_awarded = 0'
            )
            .bind(goal.id, user.id)
            .run();
          if (claimGoal.meta.changes === 1) {
            const bonusEventId = crypto.randomUUID();
            const bonusMeta = JSON.stringify({
              goalTitle: goal.title,
              bonusPoints: goal.bonus_points,
              localDate,
            });
            await db.batch([
              db
                .prepare('UPDATE users SET points = points + ? WHERE id = ?')
                .bind(goal.bonus_points, user.id),
              db
                .prepare(
                  'INSERT INTO point_events (id, user_id, task_id, goal_id, event_type, points_delta, metadata_json, created_at) VALUES (?, ?, NULL, ?, ?, ?, ?, ?)'
                )
                .bind(
                  bonusEventId,
                  user.id,
                  goal.id,
                  'goal_bonus',
                  goal.bonus_points,
                  bonusMeta,
                  nowIso
                ),
            ]);
            goalBonusAwarded = {
              goalId: goal.id,
              goalTitle: goal.title,
              bonusPoints: goal.bonus_points,
            };
          }
        }
      }
    }

    const updatedUser = await db
      .prepare('SELECT * FROM users WHERE id = ?')
      .bind(user.id)
      .first();

    return jsonResponse({
      task: {
        id: taskId,
        status: 'completed',
        pointsEarned: completion.pointsEarned,
        wasOnTime: completion.wasOnTime,
        completedAt: nowIso,
      },
      completion,
      goalBonusAwarded,
      user: serializeUser(updatedUser, localDate),
    });
  }

  // --- TASKS: PATCH / DELETE ---
  const taskMatch = path.match(/^\/api\/tasks\/([a-zA-Z0-9_-]+)$/);
  if (taskMatch) {
    const taskId = taskMatch[1];

    if (method === 'PATCH') {
      const existing = await db
        .prepare('SELECT * FROM tasks WHERE id = ? AND user_id = ?')
        .bind(taskId, user.id)
        .first();
      if (!existing) return errorResponse('Task not found.', 404);

      const { data, error } = await readJsonBody(request);
      if (error) return error;

      const title =
        data.title !== undefined ? String(data.title).trim() : existing.title;
      const notes =
        data.notes !== undefined ? String(data.notes).trim() : existing.notes;
      const goalId =
        data.goalId !== undefined
          ? data.goalId === null || data.goalId === ''
            ? null
            : String(data.goalId).trim()
          : existing.goal_id;
      const basePoints =
        data.basePoints !== undefined ? Number(data.basePoints) : existing.base_points;
      let dueAt = existing.due_at;

      if (data.dueAt !== undefined) {
        if (existing.status !== 'pending') {
          return errorResponse('Cannot change due date of a completed task.', 400);
        }
        const parsedDue = validateIsoDateTime(data.dueAt);
        if (!parsedDue) {
          return errorResponse('Invalid dueAt ISO timestamp.', 400);
        }
        // Prevent bypassing Postpone Decay by pushing deadline forward via PATCH
        if (Date.parse(parsedDue) > Date.parse(existing.due_at)) {
          return errorResponse(
            'To move a deadline later, use POST /api/tasks/:id/postpone.',
            400
          );
        }
        dueAt = parsedDue;
      }

      if (data.basePoints !== undefined && existing.status !== 'pending') {
        return errorResponse('Cannot change basePoints of a completed task.', 400);
      }

      if (!title || title.length > 160) {
        return errorResponse('Task title must be between 1 and 160 characters.', 400);
      }
      if (notes.length > 2000) {
        return errorResponse('Task notes must be at most 2000 characters.', 400);
      }
      if (
        !Number.isInteger(basePoints) ||
        basePoints < MIN_BASE_POINTS ||
        basePoints > MAX_BASE_POINTS
      ) {
        return errorResponse(
          `basePoints must be an integer between ${MIN_BASE_POINTS} and ${MAX_BASE_POINTS}.`,
          400
        );
      }

      if (goalId) {
        const goal = await db
          .prepare('SELECT id FROM goals WHERE id = ? AND user_id = ?')
          .bind(goalId, user.id)
          .first();
        if (!goal) {
          return errorResponse('Selected goal does not exist.', 400);
        }
      }

      await db
        .prepare(
          'UPDATE tasks SET title = ?, notes = ?, goal_id = ?, base_points = ?, due_at = ? WHERE id = ? AND user_id = ?'
        )
        .bind(title, notes, goalId, basePoints, dueAt, taskId, user.id)
        .run();

      return jsonResponse({
        task: {
          id: taskId,
          goalId,
          title,
          notes,
          dueAt,
          basePoints,
          postponeCount: existing.postpone_count,
          status: existing.status,
          pointsEarned: existing.points_earned,
          wasOnTime:
            existing.was_on_time === null ? null : Boolean(existing.was_on_time),
          completedAt: existing.completed_at,
          createdAt: existing.created_at,
        },
      });
    }

    if (method === 'DELETE') {
      const res = await db
        .prepare('DELETE FROM tasks WHERE id = ? AND user_id = ?')
        .bind(taskId, user.id)
        .run();
      if (res.meta.changes === 0) return errorResponse('Task not found.', 404);
      return jsonResponse({ ok: true });
    }
  }

  return errorResponse('Not found.', 404);
}

export default {
  async fetch(request, env) {
    try {
      const url = new URL(request.url);
      if (url.pathname.startsWith('/api/')) {
        return await handleApi(request, env, url);
      }
      if (env.ASSETS) {
        const assetResponse = await env.ASSETS.fetch(request);
        return withSecurityHeaders(assetResponse, { isApi: false });
      }
      return errorResponse('Not found.', 404);
    } catch (err) {
      console.error('Unhandled worker error:', err);
      return errorResponse('Internal server error.', 500);
    }
  },
};
