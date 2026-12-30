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
  openPostponeTaskId: null,
  openEditTaskId: null,
  taskOrder: [],
  hasInitialEntered: false,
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

  if (type === 'success') {
    addPath('M20 6L9 17l-5-5');
  } else if (type === 'warning') {
    addPath('M12 9v4');
    addPath('M12 17h.01');
    addPath('M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z');
  } else if (type === 'danger') {
    addPath('M18 6L6 18');
    addPath('M6 6l12 12');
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
      c.setAttribute('r', '1.4');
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
   Principle 2: View Transitions & FLIP Layout Animations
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

function playFLIP(container, firstRects, selector = '[data-flip-id]', duration = 260) {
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
      {
        duration,
        easing: 'cubic-bezier(0.16, 1, 0.3, 1)',
      }
    );
  }
}

/* ==========================================================================
   Principle 3: Smooth Rolling Number Counter (tabular-nums)
   ========================================================================== */
function animateNumber(node, targetValue, { suffix = '', prefix = '', duration = 360 } = {}) {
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
      const rafId = requestAnimationFrame(step);
      numberAnimationFrames.set(node, rafId);
    } else {
      node.textContent = `${prefix}${Math.round(target)}${suffix}`;
      numberAnimationFrames.delete(node);
    }
  };

  const rafId = requestAnimationFrame(step);
  numberAnimationFrames.set(node, rafId);
}

/* ==========================================================================
   Principle 5: Zero-Layout-Shift Async Button Loading & Success States
   ========================================================================== */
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
      await new Promise((r) => setTimeout(r, 260));
      btn.classList.remove('is-success');
    }
    return result;
  } finally {
    btn.classList.remove('is-loading', 'is-success');
    btn.removeAttribute('aria-busy');
    btn.disabled = false;
  }
}

/* ==========================================================================
   Principle 7: Liquid Glass Toasts with Icons & Smooth Exit
   ========================================================================== */
function showToast(message, type = 'info') {
  const container = $('toast-container');
  const toast = el('div', `toast ${type}`);
  const icon = createSvgIcon(type);
  icon.classList.add('toast-icon');
  toast.append(icon, el('span', '', message));
  container.appendChild(toast);

  setTimeout(() => {
    toast.classList.add('is-leaving');
    setTimeout(() => toast.remove(), prefersReducedMotion() ? 0 : 210);
  }, 4000);
}

function pulseRewardCards() {
  if (prefersReducedMotion()) return;
  for (const id of ['hero-combo-card', 'hero-streak-card']) {
    const card = $(id);
    if (!card) continue;
    card.classList.remove('reward-pulse');
    void card.offsetWidth;
    card.classList.add('reward-pulse');
  }
}

/* ==========================================================================
   Principle 4: Task Custom Order Storage & Pointer Drag & Drop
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
    // Ignore storage quota errors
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
  playFLIP(container, firstRects, '[data-flip-id]', 240);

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
      card.style.transform = 'translate3d(0, 0, 0) scale(1.02)';
    }

    const onPointerMove = (moveEv) => {
      if (moveEv.pointerId !== pointerId) return;
      const dy = moveEv.clientY - startY;
      if (Math.abs(dy) > 3) moved = true;
      lastClientY = moveEv.clientY;

      // Measure siblings and smoothly yield space ahead of time via FLIP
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
          playFLIP(container, firstRects, '.task-card:not(.is-dragging)', 220);
          swapped = true;
          break;
        }
        if (sibIndex < cardIndex && lastClientY < midY) {
          const firstRects = captureFLIPRects(container);
          container.insertBefore(card, sib);
          playFLIP(container, firstRects, '.task-card:not(.is-dragging)', 220);
          swapped = true;
          break;
        }
      }

      if (swapped) {
        // Recalculate offset relative to new DOM slot so dragged card stays under pointer
        const newRect = card.getBoundingClientRect();
        const currentVisualOffset = lastClientY - (newRect.top + newRect.height / 2);
        const clamped = Math.max(-28, Math.min(28, currentVisualOffset));
        card.style.transform = prefersReducedMotion()
          ? ''
          : `translate3d(0, ${clamped}px, 0) scale(1.02)`;
      } else if (!prefersReducedMotion()) {
        const clampedDy = Math.max(-36, Math.min(36, dy * 0.45));
        card.style.transform = `translate3d(0, ${clampedDy}px, 0) scale(1.02)`;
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
            {
              duration: 280,
              easing: 'cubic-bezier(0.34, 1.56, 0.64, 1)',
            }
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
   API Client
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
    setTimeout(() => {
      state.hasInitialEntered = true;
      $('main-view').classList.add('has-entered');
    }, 650);
  }
}

function switchMainView(view) {
  if (state.activeView === view) return;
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
  const clamped = Math.max(0, Math.min(100, Number(pct) || 0));
  fillEl.style.transform = `scaleX(${clamped / 100})`;
}

function renderHero() {
  const u = state.user;
  if (!u) return;
  $('user-email-badge').textContent = u.email;
  animateNumber($('stat-level'), u.level);
  $('stat-rank').textContent = u.rank;
  animateNumber($('stat-points'), u.points);

  setProgressScale($('level-progress-bar'), u.levelProgressPct);
  const track = $('level-progress-track');
  if (track) track.setAttribute('aria-valuenow', String(Math.round(u.levelProgressPct || 0)));

  $('level-progress-text').textContent = `${u.points} / ${u.nextLevelPoints} XP`;
  $('level-next-text').textContent = `Do kolejnego poziomu: ${u.pointsToNextLevel} XP`;

  animateNumber($('stat-combo'), u.currentCombo);
  $('stat-combo-mult').textContent = getComboMultLabel(u.currentCombo);
  animateNumber($('stat-best-combo'), u.bestCombo);

  animateNumber($('stat-streak'), u.currentStreak);
  $('stat-streak-mult').textContent = getStreakBonusLabel(u.currentStreak);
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
  select.appendChild(el('option', '', 'Bez celu'));
  select.firstChild.value = '';
  for (const g of state.goals) {
    const opt = el('option', '', g.title);
    opt.value = g.id;
    select.appendChild(opt);
  }
  if ([...select.options].some((o) => o.value === prev)) {
    select.value = prev;
  }
}

function renderGoalFilters() {
  const container = $('goal-filters');
  container.replaceChildren();

  const addChip = (id, label, color) => {
    const isActive = state.selectedGoalFilter === id;
    const btn = el('button', `chip${isActive ? ' active' : ''}`);
    btn.type = 'button';
    btn.setAttribute('aria-pressed', String(isActive));
    if (color) {
      const dot = el('span', 'chip-dot');
      dot.style.backgroundColor = color;
      btn.appendChild(dot);
    }
    btn.appendChild(document.createTextNode(label));
    btn.addEventListener('click', () => {
      state.selectedGoalFilter = id;
      renderGoalFilters();
      renderTasks({ animate: true });
    });
    container.appendChild(btn);
  };

  addChip('all', 'Wszystkie');
  addChip('none', 'Bez celu');
  for (const g of state.goals) {
    addChip(g.id, g.title, g.color);
  }
}

function openGoalForm(goal = null) {
  const form = $('goal-form');
  form.classList.remove('hidden');
  $('btn-toggle-goal-form').setAttribute('aria-expanded', 'true');
  if (goal) {
    $('goal-edit-id').value = goal.id;
    $('goal-form-title').textContent = 'Edytuj cel';
    $('goal-title').value = goal.title;
    $('goal-description').value = goal.description || '';
    $('goal-color').value = goal.color || '#6366f1';
    $('goal-bonus').value = String(goal.bonusPoints ?? 150);
    $('goal-target-date').value = goal.targetDate || '';
    $('goal-submit-btn').querySelector('.btn-label').textContent = 'Zapisz zmiany';
  } else {
    $('goal-edit-id').value = '';
    $('goal-form-title').textContent = 'Nowy cel';
    $('goal-title').value = '';
    $('goal-description').value = '';
    $('goal-color').value = '#6366f1';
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
  const firstRects = captureFLIPRects(container);
  container.replaceChildren();
  if (state.goals.length === 0) {
    container.appendChild(
      createEmptyState('Brak celów tematycznych. Dodaj pierwszy cel, aby zdobywać bonusy XP.')
    );
    return;
  }

  for (const g of state.goals) {
    const card = el('div', 'goal-card');
    card.dataset.flipId = `goal-${g.id}`;
    card.style.borderLeftColor = g.color || '#6366f1';

    const head = el('div', 'goal-head');
    head.appendChild(el('div', 'goal-title', g.title));

    const actions = el('div', 'btn-row');
    const editBtn = createBtn('btn btn-ghost btn-xs', 'Edytuj');
    editBtn.addEventListener('click', () => openGoalForm(g));

    const delBtn = createBtn('btn btn-ghost btn-xs', 'Usuń');
    delBtn.addEventListener('click', () =>
      withButtonLoading(delBtn, async () => {
        try {
          await apiFetch(`/api/goals/${encodeURIComponent(g.id)}`, { method: 'DELETE' });
          if (state.selectedGoalFilter === g.id) state.selectedGoalFilter = 'all';
          showToast('Usunięto cel.', 'info');
          await loadDashboard();
        } catch (err) {
          showToast(err.message, 'danger');
        }
      })
    );

    actions.append(editBtn, delBtn);
    head.appendChild(actions);
    card.appendChild(head);

    if (g.description) {
      card.appendChild(el('div', 'goal-desc', g.description));
    }

    const track = el('div', 'progress-track');
    const fill = el('div', 'progress-fill');
    fill.style.background = g.color || '#6366f1';
    setProgressScale(fill, g.progressPct);
    track.appendChild(fill);
    card.appendChild(track);

    const meta = el('div', 'goal-meta');
    const leftText = `${g.completedTasks}/${g.totalTasks} zadań (${g.progressPct}%)${
      g.targetDate ? ` · do ${g.targetDate}` : ''
    }`;
    meta.appendChild(el('span', '', leftText));
    meta.appendChild(
      el(
        'span',
        `bonus-tag${g.bonusAwarded ? ' awarded' : ''}`,
        g.bonusAwarded ? 'Bonus zdobyty' : `+${g.bonusPoints} XP`
      )
    );
    card.appendChild(meta);

    container.appendChild(card);
  }
  playFLIP(container, firstRects);
}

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

  animateNumber($('tasks-count-badge'), filtered.length);

  if (filtered.length === 0) {
    container.appendChild(createEmptyState('Brak zadań dla wybranego filtra.'));
    return;
  }

  const canDrag = filtered.length > 1;

  for (const t of filtered) {
    const isPending = t.status === 'pending';
    const card = el('div', `task-card${isPending ? '' : ' completed'}`);
    card.dataset.taskId = t.id;
    card.dataset.flipId = `task-${t.id}`;

    const top = el('div', 'task-top');
    const lead = el('div', 'task-lead');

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
      lead.appendChild(handle);
    }

    const info = el('div', 'task-body');
    info.appendChild(el('div', 'task-title', t.title));
    if (t.notes) {
      info.appendChild(el('div', 'task-notes', t.notes));
    }

    const badges = el('div', 'task-badges');
    const goal = t.goalId ? goalMap.get(t.goalId) : null;
    if (goal) {
      const gPill = el('span', 'pill');
      const dot = el('span', 'chip-dot');
      dot.style.backgroundColor = goal.color;
      dot.style.marginRight = '5px';
      gPill.append(dot, document.createTextNode(goal.title));
      badges.appendChild(gPill);
    }

    badges.appendChild(el('span', 'pill', `Bazowo: ${t.basePoints} XP`));
    badges.appendChild(el('span', 'pill', `Termin: ${formatDateTime(t.dueAt)}`));

    if (isPending && t.rewardPreview) {
      if (t.rewardPreview.isOverdue) {
        badges.appendChild(el('span', 'pill pill-overdue', 'Po terminie (-40%)'));
      }
      if (t.postponeCount > 0) {
        const pct = Math.round(t.rewardPreview.postponeMultiplier * 100);
        badges.appendChild(
          el('span', 'pill pill-decay', `Przełożono ${t.postponeCount}x (${pct}%)`)
        );
      }
      badges.appendChild(
        el('span', 'pill pill-reward', `Teraz: +${t.rewardPreview.pointsEarned} XP`)
      );
    } else if (!isPending) {
      badges.appendChild(
        el('span', 'pill pill-reward', `Zdobyto: +${t.pointsEarned ?? 0} XP`)
      );
      if (t.wasOnTime) {
        badges.appendChild(el('span', 'pill', 'Na czas'));
      }
    }

    info.appendChild(badges);
    lead.appendChild(info);
    top.appendChild(lead);

    const actions = el('div', 'task-actions');
    if (isPending) {
      const completeBtn = createBtn('btn btn-success btn-sm', 'Ukończ');
      completeBtn.addEventListener('click', () => handleCompleteTask(t.id, completeBtn, card));

      const postponeBtn = createBtn('btn btn-warning btn-sm', 'Przełóż');
      postponeBtn.setAttribute('aria-expanded', String(state.openPostponeTaskId === t.id));
      postponeBtn.addEventListener('click', () => {
        state.openEditTaskId = null;
        state.openPostponeTaskId = state.openPostponeTaskId === t.id ? null : t.id;
        renderTasks({ animate: true });
      });

      const editBtn = createBtn('btn btn-secondary btn-sm', 'Edytuj');
      editBtn.setAttribute('aria-expanded', String(state.openEditTaskId === t.id));
      editBtn.addEventListener('click', () => {
        state.openPostponeTaskId = null;
        state.openEditTaskId = state.openEditTaskId === t.id ? null : t.id;
        renderTasks({ animate: true });
      });

      actions.append(completeBtn, postponeBtn, editBtn);
    }

    const delBtn = createBtn('btn btn-ghost btn-sm', 'Usuń');
    delBtn.addEventListener('click', () => handleDeleteTask(t.id, delBtn));
    actions.appendChild(delBtn);

    top.appendChild(actions);
    card.appendChild(top);

    // Inline Postpone Drawer
    if (isPending && state.openPostponeTaskId === t.id && t.postponePreview) {
      const drawer = el('div', 'inline-drawer');
      const imp = t.postponePreview;
      drawer.appendChild(
        el(
          'div',
          'alert alert-warning',
          `Uwaga (Postpone Decay): przełożenie zmniejszy bazę z ${imp.currentPct}% (${imp.currentBasePoints} XP) do ${imp.nextPct}% (${imp.nextBasePoints} XP, strata -${imp.pointsLost} XP) i wyzeruje On-Time Combo do 0.`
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

function renderActivity() {
  const container = $('activity-list');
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

  // 1. Weekly comparison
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
      animateNumber(valEl, m.num, { suffix: m.suffix, duration: 420 });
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

  // 2. 7-day trend (GPU scaleY animation)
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

  // 3. 4-week distribution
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

  // 4. Records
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
  renderGoalFilters();
  renderGoals();
  renderTasks({ animate: state.hasInitialEntered });
  renderActivity();
}

async function handleCompleteTask(taskId, btn, card) {
  await withButtonLoading(
    btn,
    async () => {
      try {
        if (card) card.classList.add('is-completing');
        const res = await apiFetch(`/api/tasks/${encodeURIComponent(taskId)}/complete`, {
          method: 'POST',
          body: { localDate: getLocalDateString() },
        });
        const bonusText = res.completion.wasOnTime
          ? ` (Combo ${res.completion.nextCombo} · ${res.completion.comboMultiplier}x)`
          : '';
        showToast(`+${res.completion.pointsEarned} XP!${bonusText}`, 'success');
        if (res.goalBonusAwarded) {
          showToast(
            `Cel ukończony! Bonus +${res.goalBonusAwarded.bonusPoints} XP za „${res.goalBonusAwarded.goalTitle}”`,
            'success'
          );
        }
        pulseRewardCards();
        await loadDashboard();
      } catch (err) {
        if (card) card.classList.remove('is-completing');
        showToast(err.message, 'danger');
      }
    },
    { flashSuccess: true }
  );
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

  const mDash = $('mobile-nav-dashboard');
  const mStats = $('mobile-nav-stats');
  const mAdd = $('mobile-nav-add');
  if (mDash) mDash.addEventListener('click', () => switchMainView('dashboard'));
  if (mStats) mStats.addEventListener('click', () => switchMainView('stats'));
  if (mAdd) {
    mAdd.addEventListener('click', () => {
      if (state.activeView !== 'dashboard') {
        switchMainView('dashboard');
      }
      const panel = $('task-creator-panel');
      if (panel) {
        panel.scrollIntoView({
          behavior: prefersReducedMotion() ? 'auto' : 'smooth',
          block: 'start',
        });
      }
      setTimeout(() => $('task-title')?.focus(), 220);
    });
  }

  $('btn-logout').addEventListener('click', (ev) =>
    withButtonLoading(ev.currentTarget, async () => {
      await apiFetch('/api/auth/logout', { method: 'POST' });
      state.user = null;
      showAuthenticatedUI(false);
      showToast('Wylogowano.', 'info');
    })
  );

  $('btn-logout-all').addEventListener('click', (ev) =>
    withButtonLoading(ev.currentTarget, async () => {
      await apiFetch('/api/auth/logout-all', { method: 'POST' });
      state.user = null;
      showAuthenticatedUI(false);
      showToast('Wylogowano ze wszystkich sesji.', 'info');
    })
  );

  $('btn-toggle-goal-form').addEventListener('click', () => {
    const form = $('goal-form');
    if (form.classList.contains('hidden')) {
      openGoalForm(null);
    } else {
      closeGoalForm();
    }
  });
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

  $('task-points').addEventListener('input', renderPresets);

  $('task-form').addEventListener('submit', (ev) => {
    ev.preventDefault();
    const submitBtn = ev.currentTarget.querySelector('button[type="submit"]');
    withButtonLoading(
      submitBtn,
      async () => {
        const dueVal = $('task-due').value;
        if (!dueVal) return;
        try {
          await apiFetch('/api/tasks', {
            method: 'POST',
            body: {
              title: $('task-title').value.trim(),
              notes: $('task-notes').value.trim(),
              goalId: $('task-goal').value || null,
              dueAt: new Date(dueVal).toISOString(),
              basePoints: Number($('task-points').value),
            },
          });
          $('task-title').value = '';
          $('task-notes').value = '';
          $('task-due').value = defaultDueInputValue(24);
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
}

async function init() {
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
