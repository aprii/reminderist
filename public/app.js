const state = {
  user: null,
  goals: [],
  tasks: [],
  recentEvents: [],
  presets: [
    { key: 'quick', label: 'Quick', points: 50 },
    { key: 'standard', label: 'Standard', points: 100 },
    { key: 'deep_work', label: 'Deep Work', points: 200 },
    { key: 'epic', label: 'Epic', points: 350 },
  ],
  stats: null,
  activeView: 'dashboard',
  selectedGoalFilter: 'all', // 'all' | 'none' | goalId
  selectedStatusFilter: 'pending', // 'pending' | 'completed' | 'all'
  openMenuTaskId: null,
  openMenuGoalId: null,
  openPostponeTaskId: null,
  openEditTaskId: null,
  taskOrder: [],
  hasInitialEntered: false,
  theme: 'system', // 'system' | 'light' | 'dark'
};

const $ = (id) => document.getElementById(id);
const numberAnimationFrames = new WeakMap();

function prefersReducedMotion() {
  return window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function announce(message) {
  const region = $('sr-announcer');
  if (!region) return;
  region.textContent = '';
  requestAnimationFrame(() => {
    region.textContent = message;
  });
}

/* ==========================================================================
   Theme Management (Auto system prefers-color-scheme + optional override)
   ========================================================================== */
function applyTheme(choice) {
  const valid = choice === 'light' || choice === 'dark' ? choice : 'system';
  state.theme = valid;
  if (valid === 'system') {
    document.documentElement.removeAttribute('data-theme');
  } else {
    document.documentElement.setAttribute('data-theme', valid);
  }
  try {
    localStorage.setItem('reminderist:theme', valid);
  } catch {
    // Ignore storage errors
  }
  for (const btn of document.querySelectorAll('[data-theme-choice]')) {
    btn.classList.toggle('active', btn.dataset.themeChoice === valid);
  }
}

function initTheme() {
  let saved = 'system';
  try {
    saved = localStorage.getItem('reminderist:theme') || 'system';
  } catch {
    saved = 'system';
  }
  applyTheme(saved);
}

/* ==========================================================================
   Date, Format & DOM Helpers
   ========================================================================== */
function getLocalDateString() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function toDatetimeLocalValue(isoString) {
  const d = new Date(isoString);
  if (Number.isNaN(d.getTime())) return '';
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${y}-${m}-${day}T${hh}:${mm}`;
}

function defaultDueInputValue(hoursAhead = 24) {
  const d = new Date(Date.now() + hoursAhead * 3600 * 1000);
  d.setMinutes(0, 0, 0);
  return toDatetimeLocalValue(d.toISOString());
}

function formatDateTime(isoString) {
  if (!isoString) return '';
  const d = new Date(isoString);
  if (Number.isNaN(d.getTime())) return isoString;
  return d.toLocaleString('pl-PL', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function getComboMultLabel(combo) {
  if (combo <= 1) return '1.0x';
  if (combo === 2) return '1.1x';
  if (combo === 3) return '1.2x';
  if (combo === 4) return '1.35x';
  return '1.5x';
}

function getStreakBonusLabel(streak) {
  if (streak <= 1) return '+0%';
  const pct = Math.min(50, (streak - 1) * 5);
  return `+${pct}%`;
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

function createBtn(className, labelText, type = 'button') {
  const btn = el('button', className);
  btn.type = type;
  const span = el('span', 'btn-label', labelText);
  btn.appendChild(span);
  return btn;
}

function createSvgIcon(type) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2.2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');

  const addPath = (d) => {
    const p = document.createElementNS(ns, 'path');
    p.setAttribute('d', d);
    svg.appendChild(p);
  };

  if (type === 'success' || type === 'check') {
    svg.setAttribute('stroke-width', type === 'check' ? '2.8' : '2.2');
    addPath('M20 6L9 17l-5-5');
  } else if (type === 'warning') {
    addPath('M12 9v4');
    addPath('M12 17h.01');
    addPath('M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z');
  } else if (type === 'danger') {
    addPath('M18 6L6 18');
    addPath('M6 6l12 12');
  } else if (type === 'more') {
    for (const cx of [5, 12, 19]) {
      const c = document.createElementNS(ns, 'circle');
      c.setAttribute('cx', String(cx));
      c.setAttribute('cy', '12');
      c.setAttribute('r', '1.7');
      c.setAttribute('fill', 'currentColor');
      c.setAttribute('stroke', 'none');
      svg.appendChild(c);
    }
  } else if (type === 'grip') {
    const circles = [
      [9, 6], [15, 6],
      [9, 12], [15, 12],
      [9, 18], [15, 18],
    ];
    for (const [cx, cy] of circles) {
      const c = document.createElementNS(ns, 'circle');
      c.setAttribute('cx', String(cx));
      c.setAttribute('cy', String(cy));
      c.setAttribute('r', '1.3');
      c.setAttribute('fill', 'currentColor');
      c.setAttribute('stroke', 'none');
      svg.appendChild(c);
    }
  } else if (type === 'empty') {
    addPath('M9 11l3 3L22 4');
    addPath('M21 12v7a2 2 0 01-2 2H5a2 2 0 01-2-2V5a2 2 0 012-2h11');
  } else {
    addPath('M12 16v-4');
    addPath('M12 8h.01');
    const c = document.createElementNS(ns, 'circle');
    c.setAttribute('cx', '12');
    c.setAttribute('cy', '12');
    c.setAttribute('r', '9');
    svg.appendChild(c);
  }
  return svg;
}

function createEmptyState(message) {
  const wrap = el('div', 'empty-state');
  const iconWrap = el('div', 'empty-state-icon');
  iconWrap.appendChild(createSvgIcon('empty'));
  wrap.append(iconWrap, el('div', '', message));
  return wrap;
}

/* ==========================================================================
   View Transitions, FLIP & Rolling Numbers
   ========================================================================== */
function withViewTransition(updateFn) {
  if (typeof document.startViewTransition === 'function' && !prefersReducedMotion()) {
    document.startViewTransition(updateFn);
  } else {
    updateFn();
  }
}

function captureFLIPRects(container, selector = '[data-flip-id]') {
  const map = new Map();
  if (!container || prefersReducedMotion()) return map;
  for (const node of container.querySelectorAll(selector)) {
    const id = node.dataset.flipId;
    if (id) map.set(id, node.getBoundingClientRect());
  }
  return map;
}

function playFLIP(container, firstRects, selector = '[data-flip-id]', duration = 240) {
  if (!container || firstRects.size === 0 || prefersReducedMotion()) return;
  for (const node of container.querySelectorAll(selector)) {
    const id = node.dataset.flipId;
    const first = id ? firstRects.get(id) : null;
    if (!first) continue;
    const last = node.getBoundingClientRect();
    const dx = first.left - last.left;
    const dy = first.top - last.top;
    if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) continue;
    node.animate(
      [
        { transform: `translate3d(${dx}px, ${dy}px, 0)` },
        { transform: 'translate3d(0, 0, 0)' },
      ],
      { duration, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' }
    );
  }
}

function animateNumber(node, targetValue, { suffix = '', prefix = '', duration = 340 } = {}) {
  if (!node) return;
  const target = Number(targetValue);
  if (!Number.isFinite(target)) {
    node.textContent = `${prefix}${targetValue}${suffix}`;
    return;
  }

  const prevAttr = node.dataset.numValue;
  const start = prevAttr !== undefined ? Number(prevAttr) : target;
  node.dataset.numValue = String(target);

  if (prefersReducedMotion() || start === target || !Number.isFinite(start)) {
    node.textContent = `${prefix}${Math.round(target)}${suffix}`;
    return;
  }

  const prevRaf = numberAnimationFrames.get(node);
  if (prevRaf) cancelAnimationFrame(prevRaf);

  node.classList.remove('is-ticking');
  void node.offsetWidth;
  node.classList.add('is-ticking');

  const startTime = performance.now();
  const easeOutExpo = (t) => (t >= 1 ? 1 : 1 - Math.pow(2, -10 * t));

  const step = (now) => {
    const progress = Math.min(1, (now - startTime) / duration);
    const current = Math.round(start + (target - start) * easeOutExpo(progress));
    node.textContent = `${prefix}${current}${suffix}`;
    if (progress < 1) {
      numberAnimationFrames.set(node, requestAnimationFrame(step));
    } else {
      node.textContent = `${prefix}${Math.round(target)}${suffix}`;
      numberAnimationFrames.delete(node);
    }
  };

  numberAnimationFrames.set(node, requestAnimationFrame(step));
}

async function withButtonLoading(btn, asyncFn, { flashSuccess = false } = {}) {
  if (!btn) return asyncFn();
  if (btn.classList.contains('is-loading')) return;
  btn.disabled = true;
  btn.setAttribute('aria-busy', 'true');
  btn.classList.add('is-loading');
  try {
    const result = await asyncFn();
    btn.classList.remove('is-loading');
    if (flashSuccess && !prefersReducedMotion()) {
      btn.classList.add('is-success');
      await new Promise((r) => setTimeout(r, 240));
      btn.classList.remove('is-success');
    }
    return result;
  } finally {
    btn.classList.remove('is-loading', 'is-success');
    btn.removeAttribute('aria-busy');
    btn.disabled = false;
  }
}

function showToast(message, type = 'info') {
  const container = $('toast-container');
  const toast = el('div', `toast ${type}`);
  const icon = createSvgIcon(type);
  icon.classList.add('toast-icon');
  toast.append(icon, el('span', '', message));
  container.appendChild(toast);

  setTimeout(() => {
    toast.classList.add('is-leaving');
    setTimeout(() => toast.remove(), prefersReducedMotion() ? 0 : 190);
  }, 3600);
}

function pulseRewardHud() {
  if (prefersReducedMotion()) return;
  const hud = $('hud-strip');
  if (!hud) return;
  hud.classList.remove('reward-pulse');
  void hud.offsetWidth;
  hud.classList.add('reward-pulse');
}

/* ==========================================================================
   Task Custom Order & Pointer Drag & Drop
   ========================================================================== */
function getOrderStorageKey() {
  return state.user ? `reminderist:taskOrder:${state.user.id || state.user.email}` : null;
}

function loadTaskOrder() {
  const key = getOrderStorageKey();
  if (!key) return;
  try {
    const raw = localStorage.getItem(key);
    const parsed = raw ? JSON.parse(raw) : [];
    state.taskOrder = Array.isArray(parsed) ? parsed : [];
  } catch {
    state.taskOrder = [];
  }
}

function saveTaskOrder() {
  const key = getOrderStorageKey();
  if (!key) return;
  try {
    localStorage.setItem(key, JSON.stringify(state.taskOrder));
  } catch {
    // Ignore storage errors
  }
}

function sortTasksWithCustomOrder(tasks) {
  if (!state.taskOrder || state.taskOrder.length === 0) return tasks;
  const rank = new Map(state.taskOrder.map((id, idx) => [id, idx]));
  return [...tasks].sort((a, b) => {
    const ra = rank.has(a.id) ? rank.get(a.id) : Number.MAX_SAFE_INTEGER;
    const rb = rank.has(b.id) ? rank.get(b.id) : Number.MAX_SAFE_INTEGER;
    return ra - rb;
  });
}

function persistOrderFromDOM(container) {
  const domIds = [...container.querySelectorAll('.task-card[data-task-id]')].map(
    (node) => node.dataset.taskId
  );
  const domSet = new Set(domIds);
  const remaining = state.taskOrder.filter((id) => !domSet.has(id));
  state.taskOrder = [...domIds, ...remaining];
  saveTaskOrder();
}

function moveTaskByKeyboard(taskId, direction, container) {
  const cards = [...container.querySelectorAll('.task-card[data-task-id]')];
  const idx = cards.findIndex((c) => c.dataset.taskId === taskId);
  if (idx === -1) return;
  const nextIdx = idx + direction;
  if (nextIdx < 0 || nextIdx >= cards.length) return;

  const firstRects = captureFLIPRects(container);
  const card = cards[idx];
  const target = cards[nextIdx];
  if (direction < 0) {
    container.insertBefore(card, target);
  } else {
    container.insertBefore(card, target.nextSibling);
  }
  persistOrderFromDOM(container);
  playFLIP(container, firstRects, '[data-flip-id]', 220);

  const handle = card.querySelector('.drag-handle');
  if (handle) handle.focus();
  announce(`Przeniesiono zadanie na pozycję ${nextIdx + 1} z ${cards.length}.`);
}

function attachDragBehavior(handle, card, container) {
  handle.addEventListener('keydown', (ev) => {
    if (ev.key === 'ArrowUp') {
      ev.preventDefault();
      moveTaskByKeyboard(card.dataset.taskId, -1, container);
    } else if (ev.key === 'ArrowDown') {
      ev.preventDefault();
      moveTaskByKeyboard(card.dataset.taskId, 1, container);
    }
  });

  handle.addEventListener('pointerdown', (startEv) => {
    if (startEv.button !== 0 && startEv.pointerType === 'mouse') return;
    startEv.preventDefault();

    const pointerId = startEv.pointerId;
    handle.setPointerCapture(pointerId);

    const startY = startEv.clientY;
    let lastClientY = startY;
    let moved = false;

    card.classList.add('is-dragging');
    if (!prefersReducedMotion()) {
      card.style.transform = 'translate3d(0, 0, 0) scale(1.015)';
    }

    const onPointerMove = (moveEv) => {
      if (moveEv.pointerId !== pointerId) return;
      const dy = moveEv.clientY - startY;
      if (Math.abs(dy) > 3) moved = true;
      lastClientY = moveEv.clientY;

      const siblings = [...container.querySelectorAll('.task-card[data-task-id]')].filter(
        (elNode) => elNode !== card
      );
      let swapped = false;

      for (const sib of siblings) {
        const rect = sib.getBoundingClientRect();
        const midY = rect.top + rect.height / 2;
        const cardIndex = [...container.children].indexOf(card);
        const sibIndex = [...container.children].indexOf(sib);

        if (sibIndex > cardIndex && lastClientY > midY) {
          const firstRects = captureFLIPRects(container);
          container.insertBefore(card, sib.nextSibling);
          playFLIP(container, firstRects, '.task-card:not(.is-dragging)', 200);
          swapped = true;
          break;
        }
        if (sibIndex < cardIndex && lastClientY < midY) {
          const firstRects = captureFLIPRects(container);
          container.insertBefore(card, sib);
          playFLIP(container, firstRects, '.task-card:not(.is-dragging)', 200);
          swapped = true;
          break;
        }
      }

      if (swapped) {
        const newRect = card.getBoundingClientRect();
        const currentVisualOffset = lastClientY - (newRect.top + newRect.height / 2);
        const clamped = Math.max(-24, Math.min(24, currentVisualOffset));
        card.style.transform = prefersReducedMotion()
          ? ''
          : `translate3d(0, ${clamped}px, 0) scale(1.015)`;
      } else if (!prefersReducedMotion()) {
        const clampedDy = Math.max(-32, Math.min(32, dy * 0.45));
        card.style.transform = `translate3d(0, ${clampedDy}px, 0) scale(1.015)`;
      }
    };

    const finishDrag = () => {
      handle.removeEventListener('pointermove', onPointerMove);
      handle.removeEventListener('pointerup', finishDrag);
      handle.removeEventListener('pointercancel', finishDrag);
      try {
        handle.releasePointerCapture(pointerId);
      } catch {
        // Already released
      }

      const currentTransform = card.style.transform;
      card.classList.remove('is-dragging');
      card.style.transform = '';

      if (moved) {
        persistOrderFromDOM(container);
        if (!prefersReducedMotion() && currentTransform) {
          card.animate(
            [
              { transform: currentTransform },
              { transform: 'translate3d(0, 0, 0) scale(1)' },
            ],
            { duration: 240, easing: 'cubic-bezier(0.34, 1.56, 0.64, 1)' }
          );
        }
        const idx = [...container.querySelectorAll('.task-card[data-task-id]')].indexOf(card);
        if (idx >= 0) {
          announce(`Zapisano nową kolejność zadania: pozycja ${idx + 1}.`);
        }
      }
    };

    handle.addEventListener('pointermove', onPointerMove);
    handle.addEventListener('pointerup', finishDrag);
    handle.addEventListener('pointercancel', finishDrag);
  });
}

/* ==========================================================================
   API Client & Navigation
   ========================================================================== */
async function apiFetch(url, { method = 'GET', body } = {}) {
  const headers = {};
  const init = { method, credentials: 'same-origin', headers };
  if (method !== 'GET' && method !== 'HEAD') {
    headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(body ?? {});
  }
  const res = await fetch(url, init);
  let data = {};
  try {
    data = await res.json();
  } catch {
    data = {};
  }
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`);
    err.status = res.status;
    throw err;
  }
  return data;
}

function showAuthError(msg) {
  const box = $('auth-error');
  if (!msg) {
    box.classList.add('hidden');
    box.textContent = '';
    return;
  }
  box.textContent = msg;
  box.classList.remove('hidden');
}

function switchAuthTab(mode) {
  withViewTransition(() => {
    showAuthError('');
    const isLogin = mode === 'login';
    $('tab-login').classList.toggle('active', isLogin);
    $('tab-register').classList.toggle('active', !isLogin);
    $('tab-login').setAttribute('aria-selected', String(isLogin));
    $('tab-register').setAttribute('aria-selected', String(!isLogin));
    $('login-form').classList.toggle('hidden', !isLogin);
    $('register-form').classList.toggle('hidden', isLogin);
  });
}

function showAuthenticatedUI(isAuth) {
  $('auth-view').classList.toggle('hidden', isAuth);
  $('main-view').classList.toggle('hidden', !isAuth);
  if (isAuth && !state.hasInitialEntered) {
    state.hasInitialEntered = true;
  }
}

function switchMainView(view) {
  if (state.activeView === view) return;
  closeAllMenus();
  withViewTransition(() => {
    state.activeView = view;
    const isDashboard = view === 'dashboard';
    $('nav-dashboard').classList.toggle('active', isDashboard);
    $('nav-stats').classList.toggle('active', !isDashboard);
    $('nav-dashboard').setAttribute('aria-current', isDashboard ? 'page' : 'false');
    $('nav-stats').setAttribute('aria-current', !isDashboard ? 'page' : 'false');

    const mDash = $('mobile-nav-dashboard');
    const mStats = $('mobile-nav-stats');
    if (mDash && mStats) {
      mDash.classList.toggle('active', isDashboard);
      mStats.classList.toggle('active', !isDashboard);
      mDash.setAttribute('aria-current', isDashboard ? 'page' : 'false');
      mStats.setAttribute('aria-current', !isDashboard ? 'page' : 'false');
    }

    $('dashboard-section').classList.toggle('hidden', !isDashboard);
    $('stats-section').classList.toggle('hidden', isDashboard);
  });
  if (view === 'stats') {
    loadStats();
  }
}

function closeAccountMenu() {
  const pop = $('account-popover');
  const btn = $('btn-account-menu');
  if (pop) pop.classList.add('hidden');
  if (btn) btn.setAttribute('aria-expanded', 'false');
}

function closeAllMenus() {
  closeAccountMenu();
  let changed = false;
  if (state.openMenuTaskId) {
    state.openMenuTaskId = null;
    changed = true;
  }
  if (state.openMenuGoalId) {
    state.openMenuGoalId = null;
    changed = true;
  }
  if (changed) {
    renderGoals();
    renderTasks();
  }
}

async function loadDashboard() {
  const today = getLocalDateString();
  const data = await apiFetch(`/api/dashboard?today=${encodeURIComponent(today)}`);
  state.user = data.user;
  loadTaskOrder();
  state.goals = data.goals || [];
  state.tasks = data.tasks || [];
  state.recentEvents = data.recentEvents || [];
  if (Array.isArray(data.presets) && data.presets.length > 0) {
    state.presets = data.presets;
  }
  renderAll();
}

async function loadStats() {
  try {
    const today = getLocalDateString();
    state.stats = await apiFetch(`/api/stats?today=${encodeURIComponent(today)}`);
    renderStats();
  } catch (err) {
    showToast(err.message, 'danger');
  }
}

function setProgressScale(fillEl, pct) {
  if (!fillEl) return;
  const clamped = Math.max(0, Math.min(100, Number(pct) || 0));
  fillEl.style.transform = `scaleX(${clamped / 100})`;
}

/* ==========================================================================
   Rendering: Header HUD + Stats Summary
   ========================================================================== */
function renderHero() {
  const u = state.user;
  if (!u) return;

  const email = u.email || '';
  $('user-email-badge').textContent = email;
  $('user-avatar-initial').textContent = email ? email[0].toUpperCase() : 'U';

  // Compact Header HUD
  animateNumber($('stat-level'), u.level);
  setProgressScale($('level-progress-bar'), u.levelProgressPct);
  const track = $('level-progress-track');
  if (track) track.setAttribute('aria-valuenow', String(Math.round(u.levelProgressPct || 0)));
  $('level-progress-text').textContent = `${u.points}/${u.nextLevelPoints}`;
  $('stat-combo-mult').textContent = getComboMultLabel(u.currentCombo);
  animateNumber($('stat-streak'), u.currentStreak);

  // Detailed Stats Summary cards
  const lvlDetail = $('stats-level-detail');
  if (lvlDetail) lvlDetail.textContent = `Poziom ${u.level}`;
  const rankEl = $('stat-rank');
  if (rankEl) rankEl.textContent = u.rank;
  setProgressScale($('stats-level-bar'), u.levelProgressPct);
  animateNumber($('stat-points'), u.points);
  const nextText = $('level-next-text');
  if (nextText) nextText.textContent = `Do kolejnego: ${u.pointsToNextLevel} XP`;

  animateNumber($('stat-combo'), u.currentCombo);
  const statsComboMult = $('stats-combo-mult');
  if (statsComboMult) statsComboMult.textContent = getComboMultLabel(u.currentCombo);
  animateNumber($('stat-best-combo'), u.bestCombo);

  animateNumber($('stats-streak-detail'), u.currentStreak);
  const streakMult = $('stat-streak-mult');
  if (streakMult) streakMult.textContent = getStreakBonusLabel(u.currentStreak);
  animateNumber($('stat-best-streak'), u.bestStreak);
}

function renderPresets() {
  const container = $('preset-buttons');
  container.replaceChildren();
  const currentPoints = Number($('task-points').value);
  for (const preset of state.presets) {
    const isActive = currentPoints === preset.points;
    const btn = el(
      'button',
      `preset-btn${isActive ? ' active' : ''}`,
      `${preset.label} (${preset.points})`
    );
    btn.type = 'button';
    btn.setAttribute('aria-pressed', String(isActive));
    btn.addEventListener('click', () => {
      $('task-points').value = String(preset.points);
      renderPresets();
    });
    container.appendChild(btn);
  }
}

function renderGoalSelect() {
  const select = $('task-goal');
  const prev = select.value;
  select.replaceChildren();
  const noneOpt = el('option', '', 'Bez celu');
  noneOpt.value = '';
  select.appendChild(noneOpt);
  for (const g of state.goals) {
    const opt = el('option', '', g.title);
    opt.value = g.id;
    select.appendChild(opt);
  }
  if ([...select.options].some((o) => o.value === prev)) {
    select.value = prev;
  }
}

/* ==========================================================================
   Rendering: Unified Sidebar Views + Goals + Mobile Goal Strip
   ========================================================================== */
function selectGoalFilter(id) {
  state.selectedGoalFilter = id;
  if (id !== 'all' && id !== 'none') {
    $('task-goal').value = id;
  } else if (id === 'none') {
    $('task-goal').value = '';
  }
  renderSidebarViews();
  renderGoalFilters();
  renderGoals();
  renderTasks({ animate: true });
}

function renderSidebarViews() {
  const container = $('sidebar-views');
  if (!container) return;
  container.replaceChildren();

  const activeTasks = state.tasks.filter((t) => t.status === 'pending');
  const addItem = (id, label, count) => {
    const btn = el('button', `goal-nav-item${state.selectedGoalFilter === id ? ' active' : ''}`);
    btn.type = 'button';
    const left = el('span', 'goal-nav-left');
    left.appendChild(el('span', 'goal-nav-name', label));
    btn.append(left, el('span', 'goal-count', String(count)));
    btn.addEventListener('click', () => selectGoalFilter(id));
    container.appendChild(btn);
  };

  addItem('all', 'Wszystkie', activeTasks.length);
  addItem('none', 'Bez celu', activeTasks.filter((t) => !t.goalId).length);
}

function renderGoalFilters() {
  const container = $('goal-filters');
  if (!container) return;
  container.replaceChildren();

  const addChip = (id, label, color) => {
    const isActive = state.selectedGoalFilter === id;
    const btn = el('button', `m-chip${isActive ? ' active' : ''}`);
    btn.type = 'button';
    btn.setAttribute('aria-pressed', String(isActive));
    if (color) {
      const dot = el('span', 'chip-dot');
      dot.style.backgroundColor = color;
      btn.appendChild(dot);
    }
    btn.appendChild(document.createTextNode(label));
    btn.addEventListener('click', () => selectGoalFilter(id));
    container.appendChild(btn);
  };

  addChip('all', 'Wszystkie');
  addChip('none', 'Bez celu');
  for (const g of state.goals) {
    addChip(g.id, g.title, g.color);
  }
}

function placeGoalFormForViewport() {
  const form = $('goal-form');
  if (!form) return;
  const isMobile = window.innerWidth < 768;
  const mobileAnchor = document.querySelector('.mobile-goal-bar');
  const sidebarGoals = $('goals-list');
  if (isMobile && mobileAnchor && form.parentNode !== mobileAnchor.parentNode) {
    mobileAnchor.insertAdjacentElement('afterend', form);
  } else if (!isMobile && sidebarGoals && form.parentNode !== sidebarGoals.parentNode) {
    sidebarGoals.insertAdjacentElement('beforebegin', form);
  }
}

function openGoalForm(goal = null) {
  placeGoalFormForViewport();
  const form = $('goal-form');
  form.classList.remove('hidden');
  $('btn-toggle-goal-form').setAttribute('aria-expanded', 'true');
  if (goal) {
    $('goal-edit-id').value = goal.id;
    $('goal-form-title').textContent = 'Edytuj cel';
    $('goal-title').value = goal.title;
    $('goal-description').value = goal.description || '';
    $('goal-color').value = goal.color || '#0284c7';
    $('goal-bonus').value = String(goal.bonusPoints ?? 150);
    $('goal-target-date').value = goal.targetDate || '';
    $('goal-submit-btn').querySelector('.btn-label').textContent = 'Zapisz';
  } else {
    $('goal-edit-id').value = '';
    $('goal-form-title').textContent = 'Nowy cel';
    $('goal-title').value = '';
    $('goal-description').value = '';
    $('goal-color').value = '#0284c7';
    $('goal-bonus').value = '150';
    $('goal-target-date').value = '';
    $('goal-submit-btn').querySelector('.btn-label').textContent = 'Utwórz cel';
  }
  $('goal-title').focus();
}

function closeGoalForm() {
  $('goal-form').classList.add('hidden');
  $('btn-toggle-goal-form').setAttribute('aria-expanded', 'false');
  $('goal-edit-id').value = '';
}

function renderGoals() {
  const container = $('goals-list');
  if (!container) return;
  container.replaceChildren();

  if (state.goals.length === 0) {
    const empty = el('div', 'hint-text', 'Brak celów — kliknij + powyżej.');
    empty.style.padding = '6px 8px';
    container.appendChild(empty);
    return;
  }

  for (const g of state.goals) {
    const wrap = el('div', 'goal-nav-wrap');
    const row = el('div', 'goal-nav-row');

    const activeCount = state.tasks.filter((t) => t.goalId === g.id && t.status === 'pending').length;
    const isActive = state.selectedGoalFilter === g.id;

    const navBtn = el('button', `goal-nav-item${isActive ? ' active' : ''}`);
    navBtn.type = 'button';
    navBtn.title = g.description ? `${g.title} — ${g.description}` : g.title;

    const left = el('span', 'goal-nav-left');
    const dot = el('span', 'chip-dot');
    dot.style.backgroundColor = g.color || '#0284c7';
    left.append(dot, el('span', 'goal-nav-name', g.title));
    navBtn.append(left, el('span', 'goal-count', String(activeCount)));
    navBtn.addEventListener('click', () => selectGoalFilter(g.id));

    const menuBtn = el('button', 'icon-btn-sm');
    menuBtn.type = 'button';
    menuBtn.setAttribute('aria-label', `Opcje celu: ${g.title}`);
    menuBtn.appendChild(createSvgIcon('more'));
    menuBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      closeAccountMenu();
      state.openMenuTaskId = null;
      state.openMenuGoalId = state.openMenuGoalId === g.id ? null : g.id;
      renderGoals();
    });

    row.append(navBtn, menuBtn);
    wrap.appendChild(row);

    // Subtle micro progress bar
    const miniBar = el('div', 'goal-mini-bar');
    const miniFill = el('div', 'goal-mini-fill');
    miniFill.style.backgroundColor = g.color || '#0284c7';
    setProgressScale(miniFill, g.progressPct);
    miniBar.appendChild(miniFill);
    wrap.appendChild(miniBar);

    if (state.openMenuGoalId === g.id) {
      const pop = el('div', 'popover glass-surface');
      pop.setAttribute('role', 'menu');
      pop.addEventListener('click', (ev) => ev.stopPropagation());

      const metaLine = el(
        'div',
        'popover-email',
        `${g.completedTasks}/${g.totalTasks} zadań · ${g.bonusAwarded ? 'Bonus zdobyty' : `+${g.bonusPoints} XP`}`
      );

      const editItem = el('button', 'popover-item', 'Edytuj cel');
      editItem.type = 'button';
      editItem.addEventListener('click', () => {
        state.openMenuGoalId = null;
        renderGoals();
        openGoalForm(g);
      });

      const delItem = el('button', 'popover-item danger', 'Usuń cel');
      delItem.type = 'button';
      delItem.addEventListener('click', async () => {
        state.openMenuGoalId = null;
        try {
          await apiFetch(`/api/goals/${encodeURIComponent(g.id)}`, { method: 'DELETE' });
          if (state.selectedGoalFilter === g.id) state.selectedGoalFilter = 'all';
          showToast('Usunięto cel.', 'info');
          await loadDashboard();
        } catch (err) {
          showToast(err.message, 'danger');
        }
      });

      pop.append(metaLine, el('div', 'popover-divider'), editItem, delItem);
      wrap.appendChild(pop);
    }

    container.appendChild(wrap);
  }
}

/* ==========================================================================
   Rendering: Clean Task List
   ========================================================================== */
function renderTasks({ animate = false } = {}) {
  const container = $('tasks-list');
  const firstRects = animate ? captureFLIPRects(container) : new Map();
  container.replaceChildren();
  const goalMap = new Map(state.goals.map((g) => [g.id, g]));

  const filtered = sortTasksWithCustomOrder(
    state.tasks.filter((t) => {
      if (state.selectedStatusFilter !== 'all' && t.status !== state.selectedStatusFilter) {
        return false;
      }
      if (state.selectedGoalFilter === 'none' && t.goalId !== null) return false;
      if (
        state.selectedGoalFilter !== 'all' &&
        state.selectedGoalFilter !== 'none' &&
        t.goalId !== state.selectedGoalFilter
      ) {
        return false;
      }
      return true;
    })
  );

  // Update view title & counter
  const titleEl = $('current-view-title');
  if (titleEl) {
    if (state.selectedGoalFilter === 'all') {
      titleEl.textContent = 'Wszystkie zadania';
    } else if (state.selectedGoalFilter === 'none') {
      titleEl.textContent = 'Bez celu';
    } else {
      const g = goalMap.get(state.selectedGoalFilter);
      titleEl.textContent = g ? g.title : 'Zadania';
    }
  }
  animateNumber($('tasks-count-badge'), filtered.length);

  if (filtered.length === 0) {
    container.appendChild(createEmptyState('Brak zadań w tym widoku. Dodaj pierwsze powyżej.'));
    return;
  }

  const canDrag = filtered.length > 1;

  for (const t of filtered) {
    const isPending = t.status === 'pending';
    const card = el('div', `task-card${isPending ? '' : ' completed'}`);
    card.dataset.taskId = t.id;
    card.dataset.flipId = `task-${t.id}`;

    const rowMain = el('div', 'task-row-main');

    // Subtle Drag Handle
    if (canDrag) {
      const handle = el('button', 'drag-handle');
      handle.type = 'button';
      handle.setAttribute(
        'aria-label',
        `Przeciągnij lub użyj strzałek góra/dół, aby zmienić kolejność: ${t.title}`
      );
      handle.title = 'Przeciągnij (lub strzałki ↑/↓)';
      handle.appendChild(createSvgIcon('grip'));
      attachDragBehavior(handle, card, container);
      rowMain.appendChild(handle);
    }

    // Round Spring Checkbox (instant 1-tap complete)
    const checkBtn = el('button', 'task-check-btn');
    checkBtn.type = 'button';
    checkBtn.disabled = !isPending;
    checkBtn.setAttribute(
      'aria-label',
      isPending ? `Ukończ zadanie: ${t.title}` : `Zadanie ukończone: ${t.title}`
    );
    const circle = el('span', 'task-check-circle');
    circle.appendChild(createSvgIcon('check'));
    checkBtn.appendChild(circle);
    if (isPending) {
      checkBtn.addEventListener('click', () => handleCompleteTask(t.id, checkBtn, card));
    }
    rowMain.appendChild(checkBtn);

    // Body: Title + optional note + 1 quiet metadata line
    const body = el('div', 'task-body');
    body.appendChild(el('div', 'task-title', t.title));
    if (t.notes) {
      body.appendChild(el('div', 'task-notes', t.notes));
    }

    const meta = el('div', 'task-meta');
    const goal = t.goalId ? goalMap.get(t.goalId) : null;
    if (goal && state.selectedGoalFilter !== goal.id) {
      const gItem = el('span', 'meta-item');
      const dot = el('span', 'chip-dot');
      dot.style.backgroundColor = goal.color;
      gItem.append(dot, document.createTextNode(goal.title));
      meta.appendChild(gItem);
    }

    meta.appendChild(el('span', 'meta-item', formatDateTime(t.dueAt)));

    if (isPending && t.rewardPreview) {
      if (t.rewardPreview.isOverdue) {
        meta.appendChild(el('span', 'meta-tag-danger', 'Po terminie -40%'));
      }
      if (t.postponeCount > 0) {
        const pct = Math.round(t.rewardPreview.postponeMultiplier * 100);
        meta.appendChild(el('span', 'meta-tag-warn', `Przełożono ${t.postponeCount}x (${pct}%)`));
      }
      meta.appendChild(el('span', 'meta-xp', `+${t.rewardPreview.pointsEarned} XP`));
    } else if (!isPending) {
      meta.appendChild(el('span', 'meta-xp', `Zdobyto +${t.pointsEarned ?? 0} XP`));
      if (t.wasOnTime) {
        meta.appendChild(el('span', 'meta-item', 'Na czas'));
      }
    }

    body.appendChild(meta);
    rowMain.appendChild(body);

    // Overflow Menu (⋯)
    const menuWrap = el('div', 'task-menu-wrap');
    const menuBtn = el('button', 'task-menu-btn');
    menuBtn.type = 'button';
    menuBtn.setAttribute('aria-label', `Akcje dla zadania: ${t.title}`);
    menuBtn.setAttribute('aria-haspopup', 'menu');
    menuBtn.setAttribute('aria-expanded', String(state.openMenuTaskId === t.id));
    menuBtn.appendChild(createSvgIcon('more'));
    menuBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      closeAccountMenu();
      state.openMenuGoalId = null;
      state.openMenuTaskId = state.openMenuTaskId === t.id ? null : t.id;
      renderTasks();
    });
    menuWrap.appendChild(menuBtn);

    if (state.openMenuTaskId === t.id) {
      const pop = el('div', 'popover glass-surface');
      pop.setAttribute('role', 'menu');
      pop.addEventListener('click', (ev) => ev.stopPropagation());

      if (isPending) {
        const postItem = el('button', 'popover-item warn', 'Przełóż termin');
        postItem.type = 'button';
        postItem.setAttribute('role', 'menuitem');
        postItem.addEventListener('click', () => {
          state.openMenuTaskId = null;
          state.openEditTaskId = null;
          state.openPostponeTaskId = state.openPostponeTaskId === t.id ? null : t.id;
          renderTasks({ animate: true });
        });

        const editItem = el('button', 'popover-item', 'Edytuj zadanie');
        editItem.type = 'button';
        editItem.setAttribute('role', 'menuitem');
        editItem.addEventListener('click', () => {
          state.openMenuTaskId = null;
          state.openPostponeTaskId = null;
          state.openEditTaskId = state.openEditTaskId === t.id ? null : t.id;
          renderTasks({ animate: true });
        });

        pop.append(postItem, editItem, el('div', 'popover-divider'));
      }

      const delItem = el('button', 'popover-item danger', 'Usuń zadanie');
      delItem.type = 'button';
      delItem.setAttribute('role', 'menuitem');
      delItem.addEventListener('click', () => {
        state.openMenuTaskId = null;
        handleDeleteTask(t.id, delItem);
      });
      pop.appendChild(delItem);
      menuWrap.appendChild(pop);
    }

    rowMain.appendChild(menuWrap);
    card.appendChild(rowMain);

    // Inline Postpone Drawer
    if (isPending && state.openPostponeTaskId === t.id && t.postponePreview) {
      const drawer = el('div', 'inline-drawer');
      const imp = t.postponePreview;
      drawer.appendChild(
        el(
          'div',
          'alert alert-warning',
          `Postpone Decay: przełożenie obniży bazę z ${imp.currentPct}% (${imp.currentBasePoints} XP) do ${imp.nextPct}% (${imp.nextBasePoints} XP, -${imp.pointsLost} XP) i wyzeruje On-Time Combo.`
        )
      );

      const baseMs = Math.max(Date.now(), Date.parse(t.dueAt) || Date.now());
      const dueField = el('label', 'field');
      dueField.appendChild(el('span', '', 'Nowy termin'));
      const input = el('input');
      input.type = 'datetime-local';
      input.value = toDatetimeLocalValue(new Date(baseMs + 24 * 3600 * 1000).toISOString());
      dueField.appendChild(input);

      const quickRow = el('div', 'btn-row');
      for (const [label, days] of [
        ['+1 dzień', 1],
        ['+3 dni', 3],
        ['+7 dni', 7],
      ]) {
        const qBtn = createBtn('btn btn-secondary btn-xs', label);
        qBtn.addEventListener('click', () => {
          input.value = toDatetimeLocalValue(
            new Date(baseMs + days * 24 * 3600 * 1000).toISOString()
          );
        });
        quickRow.appendChild(qBtn);
      }

      const confirmRow = el('div', 'btn-row');
      const confirmBtn = createBtn('btn btn-warning btn-sm', 'Potwierdź przełożenie');
      confirmBtn.addEventListener('click', () =>
        withButtonLoading(confirmBtn, async () => {
          if (!input.value) return;
          const newDueIso = new Date(input.value).toISOString();
          try {
            const res = await apiFetch(`/api/tasks/${encodeURIComponent(t.id)}/postpone`, {
              method: 'POST',
              body: { newDueAt: newDueIso, localDate: getLocalDateString() },
            });
            state.openPostponeTaskId = null;
            showToast(
              `Przełożono zadanie. Baza: ${res.impact.nextPct}% (-${res.impact.pointsLost} XP), Combo zresetowane.`,
              'warning'
            );
            await loadDashboard();
          } catch (err) {
            showToast(err.message, 'danger');
          }
        })
      );

      const cancelBtn = createBtn('btn btn-ghost btn-sm', 'Anuluj');
      cancelBtn.addEventListener('click', () => {
        state.openPostponeTaskId = null;
        renderTasks({ animate: true });
      });

      confirmRow.append(confirmBtn, cancelBtn);
      drawer.append(quickRow, dueField, confirmRow);
      card.appendChild(drawer);
    }

    // Inline Edit Drawer
    if (isPending && state.openEditTaskId === t.id) {
      const drawer = el('form', 'inline-drawer');

      const titleField = el('label', 'field');
      titleField.appendChild(el('span', '', 'Tytuł zadania'));
      const titleInput = el('input');
      titleInput.type = 'text';
      titleInput.value = t.title;
      titleInput.required = true;
      titleInput.maxLength = 160;
      titleField.appendChild(titleInput);

      const notesField = el('label', 'field');
      notesField.appendChild(el('span', '', 'Notatki'));
      const notesInput = el('textarea');
      notesInput.rows = 2;
      notesInput.value = t.notes || '';
      notesInput.maxLength = 2000;
      notesField.appendChild(notesInput);

      const row = el('div', 'field-row');
      const pointsField = el('label', 'field flex-1');
      pointsField.appendChild(el('span', '', 'Punkty bazowe (10–1000)'));
      const pointsInput = el('input');
      pointsInput.type = 'number';
      pointsInput.inputMode = 'numeric';
      pointsInput.min = '10';
      pointsInput.max = '1000';
      pointsInput.value = String(t.basePoints);
      pointsField.appendChild(pointsInput);

      const goalField = el('label', 'field flex-1');
      goalField.appendChild(el('span', '', 'Cel'));
      const goalSelect = el('select');
      const noneOpt = el('option', '', 'Bez celu');
      noneOpt.value = '';
      goalSelect.appendChild(noneOpt);
      for (const g of state.goals) {
        const opt = el('option', '', g.title);
        opt.value = g.id;
        goalSelect.appendChild(opt);
      }
      goalSelect.value = t.goalId || '';
      goalField.appendChild(goalSelect);

      row.append(pointsField, goalField);

      const btnRow = el('div', 'btn-row');
      const saveBtn = createBtn('btn btn-primary btn-sm', 'Zapisz zmiany', 'submit');
      const cancelBtn = createBtn('btn btn-ghost btn-sm', 'Anuluj');
      cancelBtn.addEventListener('click', () => {
        state.openEditTaskId = null;
        renderTasks({ animate: true });
      });
      btnRow.append(saveBtn, cancelBtn);

      drawer.append(titleField, notesField, row, btnRow);
      drawer.addEventListener('submit', (ev) => {
        ev.preventDefault();
        withButtonLoading(
          saveBtn,
          async () => {
            try {
              await apiFetch(`/api/tasks/${encodeURIComponent(t.id)}`, {
                method: 'PATCH',
                body: {
                  title: titleInput.value.trim(),
                  notes: notesInput.value.trim(),
                  basePoints: Number(pointsInput.value),
                  goalId: goalSelect.value || null,
                },
              });
              state.openEditTaskId = null;
              showToast('Zaktualizowano zadanie.', 'success');
              await loadDashboard();
            } catch (err) {
              showToast(err.message, 'danger');
            }
          },
          { flashSuccess: true }
        );
      });

      card.appendChild(drawer);
    }

    container.appendChild(card);
  }

  if (animate) {
    playFLIP(container, firstRects);
  }
}

/* ==========================================================================
   Rendering: Activity & Stats
   ========================================================================== */
function renderActivity() {
  const container = $('activity-list');
  if (!container) return;
  container.replaceChildren();
  if (state.recentEvents.length === 0) {
    container.appendChild(createEmptyState('Brak zdarzeń w dzienniku aktywności.'));
    return;
  }

  for (const ev of state.recentEvents) {
    const item = el('div', 'activity-item');
    const left = el('div', '');
    let summary = 'Zdarzenie';
    let deltaText = '';
    let deltaClass = 'positive';

    if (ev.eventType === 'task_complete') {
      summary = `Ukończono: ${ev.metadata.taskTitle || 'Zadanie'}`;
      deltaText = `+${ev.pointsDelta} XP`;
    } else if (ev.eventType === 'postpone') {
      summary = `Przełożono: ${ev.metadata.taskTitle || 'Zadanie'} (${ev.metadata.remainingPct ?? '?'}% bazy)`;
      deltaText = `-${ev.metadata.pointsLost ?? 0} baz.`;
      deltaClass = 'warn';
    } else if (ev.eventType === 'goal_bonus') {
      summary = `Bonus za cel: ${ev.metadata.goalTitle || 'Cel'}`;
      deltaText = `+${ev.pointsDelta} XP`;
    }

    left.appendChild(el('div', '', summary));
    left.appendChild(el('div', 'activity-time', formatDateTime(ev.createdAt)));

    item.append(left, el('div', `activity-delta ${deltaClass}`, deltaText));
    container.appendChild(item);
  }
}

function formatPct(val) {
  return val === null || val === undefined ? '—' : `${val}%`;
}

function renderStats() {
  const s = state.stats;
  if (!s) return;

  const compGrid = $('weekly-comparison-grid');
  compGrid.replaceChildren();
  const { currentWeek, previousWeek, fourWeekAverage } = s.weeklyComparison;

  const metrics = [
    {
      title: 'Przerób (pkt bazowe)',
      num: currentWeek.throughput,
      suffix: ' pkt',
      prev: `${previousWeek.throughput} pkt`,
      avg: `${fourWeekAverage.throughput} pkt`,
    },
    {
      title: 'Skuteczność punktowa',
      num: currentWeek.efficiencyPct,
      suffix: '%',
      prev: formatPct(previousWeek.efficiencyPct),
      avg: formatPct(fourWeekAverage.efficiencyPct),
    },
    {
      title: 'Terminowość',
      num: currentWeek.onTimeRatePct,
      suffix: '%',
      prev: formatPct(previousWeek.onTimeRatePct),
      avg: formatPct(fourWeekAverage.onTimeRatePct),
      barPct: currentWeek.onTimeRatePct ?? 0,
    },
    {
      title: 'Liczba przełożeń',
      num: currentWeek.postpones,
      suffix: '',
      prev: String(previousWeek.postpones),
      avg: String(fourWeekAverage.postpones),
    },
  ];

  for (const m of metrics) {
    const card = el('div', 'comp-card');
    card.appendChild(el('div', 'eyebrow', m.title));
    const valEl = el('div', 'comp-value num-flow');
    if (m.num === null || m.num === undefined) {
      valEl.textContent = '—';
    } else {
      valEl.dataset.numValue = '0';
      animateNumber(valEl, m.num, { suffix: m.suffix, duration: 400 });
    }
    card.appendChild(valEl);

    if (m.barPct !== undefined) {
      const track = el('div', 'progress-track');
      const fill = el('div', 'progress-fill');
      track.appendChild(fill);
      card.appendChild(track);
      requestAnimationFrame(() => setProgressScale(fill, m.barPct));
    }
    const rows = el('div', 'comp-rows');
    const r1 = el('div', 'comp-row');
    r1.append(el('span', '', 'Poprzedni tydzień'), el('strong', '', m.prev));
    const r2 = el('div', 'comp-row');
    r2.append(el('span', '', 'Średnia 4 tyg.'), el('strong', '', m.avg));
    rows.append(r1, r2);
    card.appendChild(rows);
    compGrid.appendChild(card);
  }

  const trendContainer = $('trend-7-chart');
  trendContainer.replaceChildren();
  const maxPts = Math.max(100, ...s.trend7Days.map((d) => d.points));
  for (const day of s.trend7Days) {
    const col = el('div', 'bar-col');
    col.appendChild(el('div', 'bar-val', String(day.points)));
    const track = el('div', 'bar-track');
    const fill = el('div', 'bar-fill');
    const ratio = Math.max(day.points > 0 ? 0.06 : 0.02, day.points / maxPts);
    track.appendChild(fill);
    col.append(track, el('div', 'bar-label', day.label));
    trendContainer.appendChild(col);
    requestAnimationFrame(() => {
      fill.style.transform = `scaleY(${Math.min(1, ratio)})`;
    });
  }

  const weeksContainer = $('weeks-4-chart');
  weeksContainer.replaceChildren();
  const maxTasks = Math.max(1, ...s.weeks4Distribution.map((w) => w.tasksCompleted));
  for (const w of s.weeks4Distribution) {
    const row = el('div', 'week-row');
    row.appendChild(el('span', 'hint-text', w.label));
    const track = el('div', 'progress-track');
    const fill = el('div', 'progress-fill');
    track.appendChild(fill);
    row.appendChild(track);
    row.appendChild(el('strong', '', `${w.tasksCompleted} zad. · ${w.throughput} pkt`));
    weeksContainer.appendChild(row);
    const pct = Math.round((w.tasksCompleted / maxTasks) * 100);
    requestAnimationFrame(() => setProgressScale(fill, pct));
  }

  const recGrid = $('records-grid');
  recGrid.replaceChildren();
  const r = s.records;
  const recCards = [
    ['Bieżąca / Najdłuższa seria', `${r.currentStreak} / ${r.bestStreak} dni`],
    ['Bieżące / Najlepsze Combo', `${r.currentCombo} / ${r.bestCombo}`],
    ['Poziom i ranga', `Poz. ${r.level} · ${r.rank}`],
    ['Ukończone zadania', `${r.totalCompletedTasks} (${r.totalPoints} XP)`],
  ];
  for (const [label, value] of recCards) {
    const card = el('div', 'record-card');
    card.append(el('div', 'eyebrow', label), el('div', 'comp-value', value));
    recGrid.appendChild(card);
  }
}

function renderAll() {
  renderHero();
  renderPresets();
  renderGoalSelect();
  renderSidebarViews();
  renderGoalFilters();
  renderGoals();
  renderTasks({ animate: state.hasInitialEntered });
  renderActivity();
}

/* ==========================================================================
   Task Actions
   ========================================================================== */
async function handleCompleteTask(taskId, btn, card) {
  btn.disabled = true;
  if (card) card.classList.add('is-completing');
  try {
    const res = await apiFetch(`/api/tasks/${encodeURIComponent(taskId)}/complete`, {
      method: 'POST',
      body: { localDate: getLocalDateString() },
    });
    const bonusText = res.completion.wasOnTime
      ? ` · Combo ${res.completion.comboMultiplier}x`
      : '';
    showToast(`+${res.completion.pointsEarned} XP${bonusText}`, 'success');
    if (res.goalBonusAwarded) {
      showToast(
        `Cel ukończony! Bonus +${res.goalBonusAwarded.bonusPoints} XP za „${res.goalBonusAwarded.goalTitle}”`,
        'success'
      );
    }
    pulseRewardHud();
    await loadDashboard();
  } catch (err) {
    if (card) card.classList.remove('is-completing');
    btn.disabled = false;
    showToast(err.message, 'danger');
  }
}

async function handleDeleteTask(taskId, btn) {
  await withButtonLoading(btn, async () => {
    try {
      await apiFetch(`/api/tasks/${encodeURIComponent(taskId)}`, { method: 'DELETE' });
      showToast('Usunięto zadanie.', 'info');
      await loadDashboard();
    } catch (err) {
      showToast(err.message, 'danger');
    }
  });
}

/* ==========================================================================
   Event Bindings
   ========================================================================== */
function bindEvents() {
  $('tab-login').addEventListener('click', () => switchAuthTab('login'));
  $('tab-register').addEventListener('click', () => switchAuthTab('register'));

  $('login-form').addEventListener('submit', (ev) => {
    ev.preventDefault();
    const submitBtn = ev.currentTarget.querySelector('button[type="submit"]');
    withButtonLoading(submitBtn, async () => {
      showAuthError('');
      try {
        await apiFetch('/api/auth/login', {
          method: 'POST',
          body: {
            email: $('login-email').value.trim(),
            password: $('login-password').value,
          },
        });
        $('login-password').value = '';
        showAuthenticatedUI(true);
        await loadDashboard();
        showToast('Zalogowano pomyślnie.', 'success');
      } catch (err) {
        showAuthError(err.message);
      }
    });
  });

  $('register-form').addEventListener('submit', (ev) => {
    ev.preventDefault();
    const submitBtn = ev.currentTarget.querySelector('button[type="submit"]');
    withButtonLoading(submitBtn, async () => {
      showAuthError('');
      try {
        await apiFetch('/api/auth/register', {
          method: 'POST',
          body: {
            inviteCode: $('register-invite').value.trim(),
            email: $('register-email').value.trim(),
            password: $('register-password').value,
            seedStarter: $('register-seed').checked,
          },
        });
        $('register-password').value = '';
        showAuthenticatedUI(true);
        await loadDashboard();
        showToast('Konto utworzone! Witaj w Reminderist.', 'success');
      } catch (err) {
        showAuthError(err.message);
      }
    });
  });

  $('nav-dashboard').addEventListener('click', () => switchMainView('dashboard'));
  $('nav-stats').addEventListener('click', () => switchMainView('stats'));
  $('mobile-nav-dashboard')?.addEventListener('click', () => switchMainView('dashboard'));
  $('mobile-nav-stats')?.addEventListener('click', () => switchMainView('stats'));

  // Account menu popover & theme switcher
  $('btn-account-menu').addEventListener('click', (ev) => {
    ev.stopPropagation();
    const pop = $('account-popover');
    const isHidden = pop.classList.contains('hidden');
    closeAllMenus();
    if (isHidden) {
      pop.classList.remove('hidden');
      $('btn-account-menu').setAttribute('aria-expanded', 'true');
    }
  });

  $('account-popover').addEventListener('click', (ev) => ev.stopPropagation());

  for (const btn of document.querySelectorAll('[data-theme-choice]')) {
    btn.addEventListener('click', () => applyTheme(btn.dataset.themeChoice));
  }

  $('btn-logout').addEventListener('click', (ev) =>
    withButtonLoading(ev.currentTarget, async () => {
      await apiFetch('/api/auth/logout', { method: 'POST' });
      closeAccountMenu();
      state.user = null;
      showAuthenticatedUI(false);
      showToast('Wylogowano.', 'info');
    })
  );

  $('btn-logout-all').addEventListener('click', (ev) =>
    withButtonLoading(ev.currentTarget, async () => {
      await apiFetch('/api/auth/logout-all', { method: 'POST' });
      closeAccountMenu();
      state.user = null;
      showAuthenticatedUI(false);
      showToast('Wylogowano ze wszystkich sesji.', 'info');
    })
  );

  // Goal form toggles (desktop sidebar + mobile chip)
  const toggleGoalForm = () => {
    const form = $('goal-form');
    if (form.classList.contains('hidden')) {
      openGoalForm(null);
    } else {
      closeGoalForm();
    }
  };
  $('btn-toggle-goal-form').addEventListener('click', toggleGoalForm);
  $('btn-mobile-add-goal')?.addEventListener('click', toggleGoalForm);
  $('goal-cancel-btn').addEventListener('click', closeGoalForm);

  $('goal-form').addEventListener('submit', (ev) => {
    ev.preventDefault();
    const submitBtn = $('goal-submit-btn');
    withButtonLoading(
      submitBtn,
      async () => {
        const editId = $('goal-edit-id').value;
        const payload = {
          title: $('goal-title').value.trim(),
          description: $('goal-description').value.trim(),
          color: $('goal-color').value,
          bonusPoints: Number($('goal-bonus').value),
          targetDate: $('goal-target-date').value || null,
        };
        try {
          if (editId) {
            await apiFetch(`/api/goals/${encodeURIComponent(editId)}`, {
              method: 'PATCH',
              body: payload,
            });
            showToast('Zaktualizowano cel.', 'success');
          } else {
            await apiFetch('/api/goals', { method: 'POST', body: payload });
            showToast('Dodano nowy cel.', 'success');
          }
          closeGoalForm();
          await loadDashboard();
        } catch (err) {
          showToast(err.message, 'danger');
        }
      },
      { flashSuccess: true }
    );
  });

  // Quick Add Options Toggle
  $('btn-toggle-task-options').addEventListener('click', () => {
    const drawer = $('task-options-drawer');
    const isHidden = drawer.classList.contains('hidden');
    drawer.classList.toggle('hidden', !isHidden);
    $('btn-toggle-task-options').setAttribute('aria-expanded', String(isHidden));
  });

  $('task-points').addEventListener('input', renderPresets);

  $('task-form').addEventListener('submit', (ev) => {
    ev.preventDefault();
    const submitBtn = ev.currentTarget.querySelector('button[type="submit"]');
    withButtonLoading(
      submitBtn,
      async () => {
        const title = $('task-title').value.trim();
        if (!title) return;
        const dueVal = $('task-due').value || defaultDueInputValue(24);
        const goalVal = $('task-goal').value;
        const resolvedGoalId =
          goalVal ||
          (state.selectedGoalFilter !== 'all' && state.selectedGoalFilter !== 'none'
            ? state.selectedGoalFilter
            : null);

        try {
          await apiFetch('/api/tasks', {
            method: 'POST',
            body: {
              title,
              notes: $('task-notes').value.trim(),
              goalId: resolvedGoalId,
              dueAt: new Date(dueVal).toISOString(),
              basePoints: Number($('task-points').value) || 100,
            },
          });
          $('task-title').value = '';
          $('task-notes').value = '';
          $('task-due').value = defaultDueInputValue(24);
          $('task-options-drawer').classList.add('hidden');
          $('btn-toggle-task-options').setAttribute('aria-expanded', 'false');
          showToast('Dodano zadanie.', 'success');
          await loadDashboard();
        } catch (err) {
          showToast(err.message, 'danger');
        }
      },
      { flashSuccess: true }
    );
  });

  for (const tab of document.querySelectorAll('.status-tab')) {
    tab.addEventListener('click', () => {
      state.selectedStatusFilter = tab.dataset.status;
      for (const btn of document.querySelectorAll('.status-tab')) {
        const isActive = btn === tab;
        btn.classList.toggle('active', isActive);
        btn.setAttribute('aria-selected', String(isActive));
      }
      renderTasks({ animate: true });
    });
  }

  document.addEventListener('click', () => closeAllMenus());
  document.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') {
      closeAllMenus();
    }
  });
}

async function init() {
  initTheme();
  bindEvents();
  $('task-due').value = defaultDueInputValue(24);
  try {
    await loadDashboard();
    showAuthenticatedUI(true);
  } catch {
    showAuthenticatedUI(false);
  }
}

init();
