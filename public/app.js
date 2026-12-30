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
};

const $ = (id) => document.getElementById(id);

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

function showToast(message, type = 'info') {
  const container = $('toast-container');
  const toast = el('div', `toast ${type}`, message);
  container.appendChild(toast);
  setTimeout(() => {
    toast.remove();
  }, 4200);
}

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
  showAuthError('');
  const isLogin = mode === 'login';
  $('tab-login').classList.toggle('active', isLogin);
  $('tab-register').classList.toggle('active', !isLogin);
  $('tab-login').setAttribute('aria-selected', String(isLogin));
  $('tab-register').setAttribute('aria-selected', String(!isLogin));
  $('login-form').classList.toggle('hidden', !isLogin);
  $('register-form').classList.toggle('hidden', isLogin);
}

function showAuthenticatedUI(isAuth) {
  $('auth-view').classList.toggle('hidden', isAuth);
  $('main-view').classList.toggle('hidden', !isAuth);
}

function switchMainView(view) {
  state.activeView = view;
  const isDashboard = view === 'dashboard';
  $('nav-dashboard').classList.toggle('active', isDashboard);
  $('nav-stats').classList.toggle('active', !isDashboard);
  $('dashboard-section').classList.toggle('hidden', !isDashboard);
  $('stats-section').classList.toggle('hidden', isDashboard);
  if (!isDashboard) {
    loadStats();
  }
}

async function loadDashboard() {
  const today = getLocalDateString();
  const data = await apiFetch(`/api/dashboard?today=${encodeURIComponent(today)}`);
  state.user = data.user;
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

function renderHero() {
  const u = state.user;
  if (!u) return;
  $('user-email-badge').textContent = u.email;
  $('stat-level').textContent = String(u.level);
  $('stat-rank').textContent = u.rank;
  $('stat-points').textContent = String(u.points);
  $('level-progress-bar').style.width = `${u.levelProgressPct}%`;
  $('level-progress-text').textContent = `${u.points} / ${u.nextLevelPoints} XP`;
  $('level-next-text').textContent = `Do kolejnego poziomu: ${u.pointsToNextLevel} XP`;

  $('stat-combo').textContent = String(u.currentCombo);
  $('stat-combo-mult').textContent = getComboMultLabel(u.currentCombo);
  $('stat-best-combo').textContent = String(u.bestCombo);

  $('stat-streak').textContent = String(u.currentStreak);
  $('stat-streak-mult').textContent = getStreakBonusLabel(u.currentStreak);
  $('stat-best-streak').textContent = String(u.bestStreak);
}

function renderPresets() {
  const container = $('preset-buttons');
  container.replaceChildren();
  const currentPoints = Number($('task-points').value);
  for (const preset of state.presets) {
    const btn = el(
      'button',
      `preset-btn${currentPoints === preset.points ? ' active' : ''}`,
      `${preset.label} (${preset.points})`
    );
    btn.type = 'button';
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
    const btn = el(
      'button',
      `chip${state.selectedGoalFilter === id ? ' active' : ''}`
    );
    btn.type = 'button';
    if (color) {
      const dot = el('span', 'chip-dot');
      dot.style.backgroundColor = color;
      btn.appendChild(dot);
    }
    btn.appendChild(document.createTextNode(label));
    btn.addEventListener('click', () => {
      state.selectedGoalFilter = id;
      renderGoalFilters();
      renderTasks();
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
  if (goal) {
    $('goal-edit-id').value = goal.id;
    $('goal-form-title').textContent = 'Edytuj cel';
    $('goal-title').value = goal.title;
    $('goal-description').value = goal.description || '';
    $('goal-color').value = goal.color || '#6366f1';
    $('goal-bonus').value = String(goal.bonusPoints ?? 150);
    $('goal-target-date').value = goal.targetDate || '';
    $('goal-submit-btn').textContent = 'Zapisz zmiany';
  } else {
    $('goal-edit-id').value = '';
    $('goal-form-title').textContent = 'Nowy cel';
    $('goal-title').value = '';
    $('goal-description').value = '';
    $('goal-color').value = '#6366f1';
    $('goal-bonus').value = '150';
    $('goal-target-date').value = '';
    $('goal-submit-btn').textContent = 'Utwórz cel';
  }
  $('goal-title').focus();
}

function closeGoalForm() {
  $('goal-form').classList.add('hidden');
  $('goal-edit-id').value = '';
}

function renderGoals() {
  const container = $('goals-list');
  container.replaceChildren();
  if (state.goals.length === 0) {
    container.appendChild(
      el('div', 'empty-state', 'Brak celów tematycznych. Dodaj pierwszy cel, aby zdobywać bonusy XP.')
    );
    return;
  }

  for (const g of state.goals) {
    const card = el('div', 'goal-card');
    card.style.borderLeftColor = g.color || '#6366f1';

    const head = el('div', 'goal-head');
    head.appendChild(el('div', 'goal-title', g.title));

    const actions = el('div', 'btn-row');
    const editBtn = el('button', 'btn btn-ghost btn-xs', 'Edytuj');
    editBtn.type = 'button';
    editBtn.addEventListener('click', () => openGoalForm(g));

    const delBtn = el('button', 'btn btn-ghost btn-xs', 'Usuń');
    delBtn.type = 'button';
    delBtn.addEventListener('click', async () => {
      try {
        await apiFetch(`/api/goals/${encodeURIComponent(g.id)}`, { method: 'DELETE' });
        if (state.selectedGoalFilter === g.id) state.selectedGoalFilter = 'all';
        showToast('Usunięto cel.', 'info');
        await loadDashboard();
      } catch (err) {
        showToast(err.message, 'danger');
      }
    });

    actions.append(editBtn, delBtn);
    head.appendChild(actions);
    card.appendChild(head);

    if (g.description) {
      card.appendChild(el('div', 'goal-desc', g.description));
    }

    const track = el('div', 'progress-track');
    const fill = el('div', 'progress-fill');
    fill.style.width = `${g.progressPct}%`;
    fill.style.background = g.color || '#6366f1';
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
}

function renderTasks() {
  const container = $('tasks-list');
  container.replaceChildren();
  const goalMap = new Map(state.goals.map((g) => [g.id, g]));

  const filtered = state.tasks.filter((t) => {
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
  });

  $('tasks-count-badge').textContent = String(filtered.length);

  if (filtered.length === 0) {
    container.appendChild(
      el('div', 'empty-state', 'Brak zadań dla wybranego filtra.')
    );
    return;
  }

  for (const t of filtered) {
    const isPending = t.status === 'pending';
    const card = el('div', `task-card${isPending ? '' : ' completed'}`);

    const top = el('div', 'task-top');
    const info = el('div', '');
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
    top.appendChild(info);

    const actions = el('div', 'task-actions');
    if (isPending) {
      const completeBtn = el('button', 'btn btn-success btn-sm', 'Ukończ');
      completeBtn.type = 'button';
      completeBtn.addEventListener('click', () => handleCompleteTask(t.id));

      const postponeBtn = el('button', 'btn btn-warning btn-sm', 'Przełóż');
      postponeBtn.type = 'button';
      postponeBtn.addEventListener('click', () => {
        state.openEditTaskId = null;
        state.openPostponeTaskId = state.openPostponeTaskId === t.id ? null : t.id;
        renderTasks();
      });

      const editBtn = el('button', 'btn btn-secondary btn-sm', 'Edytuj');
      editBtn.type = 'button';
      editBtn.addEventListener('click', () => {
        state.openPostponeTaskId = null;
        state.openEditTaskId = state.openEditTaskId === t.id ? null : t.id;
        renderTasks();
      });

      actions.append(completeBtn, postponeBtn, editBtn);
    }

    const delBtn = el('button', 'btn btn-ghost btn-sm', 'Usuń');
    delBtn.type = 'button';
    delBtn.addEventListener('click', () => handleDeleteTask(t.id));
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
      const input = el('input');
      input.type = 'datetime-local';
      input.value = toDatetimeLocalValue(new Date(baseMs + 24 * 3600 * 1000).toISOString());

      const quickRow = el('div', 'btn-row');
      for (const [label, days] of [
        ['+1 dzień', 1],
        ['+3 dni', 3],
        ['+7 dni', 7],
      ]) {
        const qBtn = el('button', 'btn btn-secondary btn-xs', label);
        qBtn.type = 'button';
        qBtn.addEventListener('click', () => {
          input.value = toDatetimeLocalValue(
            new Date(baseMs + days * 24 * 3600 * 1000).toISOString()
          );
        });
        quickRow.appendChild(qBtn);
      }

      const confirmRow = el('div', 'btn-row');
      const confirmBtn = el('button', 'btn btn-warning btn-sm', 'Potwierdź przełożenie');
      confirmBtn.type = 'button';
      confirmBtn.addEventListener('click', async () => {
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
      });

      const cancelBtn = el('button', 'btn btn-ghost btn-sm', 'Anuluj');
      cancelBtn.type = 'button';
      cancelBtn.addEventListener('click', () => {
        state.openPostponeTaskId = null;
        renderTasks();
      });

      confirmRow.append(confirmBtn, cancelBtn);
      drawer.append(quickRow, input, confirmRow);
      card.appendChild(drawer);
    }

    // Inline Edit Drawer
    if (isPending && state.openEditTaskId === t.id) {
      const drawer = el('form', 'inline-drawer');
      const titleInput = el('input');
      titleInput.type = 'text';
      titleInput.value = t.title;
      titleInput.required = true;
      titleInput.maxLength = 160;

      const notesInput = el('textarea');
      notesInput.rows = 2;
      notesInput.value = t.notes || '';
      notesInput.maxLength = 2000;

      const row = el('div', 'field-row');
      const pointsField = el('label', 'field flex-1');
      pointsField.appendChild(el('span', '', 'Punkty bazowe (10–1000)'));
      const pointsInput = el('input');
      pointsInput.type = 'number';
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
      const saveBtn = el('button', 'btn btn-primary btn-sm', 'Zapisz zmiany');
      saveBtn.type = 'submit';
      const cancelBtn = el('button', 'btn btn-ghost btn-sm', 'Anuluj');
      cancelBtn.type = 'button';
      cancelBtn.addEventListener('click', () => {
        state.openEditTaskId = null;
        renderTasks();
      });
      btnRow.append(saveBtn, cancelBtn);

      drawer.append(titleInput, notesInput, row, btnRow);
      drawer.addEventListener('submit', async (ev) => {
        ev.preventDefault();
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
      });

      card.appendChild(drawer);
    }

    container.appendChild(card);
  }
}

function renderActivity() {
  const container = $('activity-list');
  container.replaceChildren();
  if (state.recentEvents.length === 0) {
    container.appendChild(el('div', 'empty-state', 'Brak zdarzeń w dzienniku aktywności.'));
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
      current: `${currentWeek.throughput} pkt`,
      prev: `${previousWeek.throughput} pkt`,
      avg: `${fourWeekAverage.throughput} pkt`,
    },
    {
      title: 'Skuteczność punktowa',
      current: formatPct(currentWeek.efficiencyPct),
      prev: formatPct(previousWeek.efficiencyPct),
      avg: formatPct(fourWeekAverage.efficiencyPct),
    },
    {
      title: 'Terminowość',
      current: formatPct(currentWeek.onTimeRatePct),
      prev: formatPct(previousWeek.onTimeRatePct),
      avg: formatPct(fourWeekAverage.onTimeRatePct),
      barPct: currentWeek.onTimeRatePct ?? 0,
    },
    {
      title: 'Liczba przełożeń',
      current: String(currentWeek.postpones),
      prev: String(previousWeek.postpones),
      avg: String(fourWeekAverage.postpones),
    },
  ];

  for (const m of metrics) {
    const card = el('div', 'comp-card');
    card.appendChild(el('div', 'eyebrow', m.title));
    card.appendChild(el('div', 'comp-value', m.current));
    if (m.barPct !== undefined) {
      const track = el('div', 'progress-track');
      const fill = el('div', 'progress-fill');
      fill.style.width = `${m.barPct}%`;
      track.appendChild(fill);
      card.appendChild(track);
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

  // 2. 7-day trend
  const trendContainer = $('trend-7-chart');
  trendContainer.replaceChildren();
  const maxPts = Math.max(100, ...s.trend7Days.map((d) => d.points));
  for (const day of s.trend7Days) {
    const col = el('div', 'bar-col');
    col.appendChild(el('div', 'bar-val', String(day.points)));
    const track = el('div', 'bar-track');
    const fill = el('div', 'bar-fill');
    const pct = Math.round((day.points / maxPts) * 100);
    fill.style.height = `${Math.max(day.points > 0 ? 6 : 2, pct)}%`;
    track.appendChild(fill);
    col.append(track, el('div', 'bar-label', day.label));
    trendContainer.appendChild(col);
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
    fill.style.width = `${Math.round((w.tasksCompleted / maxTasks) * 100)}%`;
    track.appendChild(fill);
    row.appendChild(track);
    row.appendChild(
      el('strong', '', `${w.tasksCompleted} zad. · ${w.throughput} pkt`)
    );
    weeksContainer.appendChild(row);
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
  renderTasks();
  renderActivity();
}

async function handleCompleteTask(taskId) {
  try {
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
    await loadDashboard();
  } catch (err) {
    showToast(err.message, 'danger');
  }
}

async function handleDeleteTask(taskId) {
  try {
    await apiFetch(`/api/tasks/${encodeURIComponent(taskId)}`, { method: 'DELETE' });
    showToast('Usunięto zadanie.', 'info');
    await loadDashboard();
  } catch (err) {
    showToast(err.message, 'danger');
  }
}

function bindEvents() {
  $('tab-login').addEventListener('click', () => switchAuthTab('login'));
  $('tab-register').addEventListener('click', () => switchAuthTab('register'));

  $('login-form').addEventListener('submit', async (ev) => {
    ev.preventDefault();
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

  $('register-form').addEventListener('submit', async (ev) => {
    ev.preventDefault();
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

  $('nav-dashboard').addEventListener('click', () => switchMainView('dashboard'));
  $('nav-stats').addEventListener('click', () => switchMainView('stats'));

  $('btn-logout').addEventListener('click', async () => {
    await apiFetch('/api/auth/logout', { method: 'POST' });
    state.user = null;
    showAuthenticatedUI(false);
    showToast('Wylogowano.', 'info');
  });

  $('btn-logout-all').addEventListener('click', async () => {
    await apiFetch('/api/auth/logout-all', { method: 'POST' });
    state.user = null;
    showAuthenticatedUI(false);
    showToast('Wylogowano ze wszystkich sesji.', 'info');
  });

  $('btn-toggle-goal-form').addEventListener('click', () => {
    const form = $('goal-form');
    if (form.classList.contains('hidden')) {
      openGoalForm(null);
    } else {
      closeGoalForm();
    }
  });
  $('goal-cancel-btn').addEventListener('click', closeGoalForm);

  $('goal-form').addEventListener('submit', async (ev) => {
    ev.preventDefault();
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
  });

  $('task-points').addEventListener('input', renderPresets);

  $('task-form').addEventListener('submit', async (ev) => {
    ev.preventDefault();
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
  });

  for (const tab of document.querySelectorAll('.status-tab')) {
    tab.addEventListener('click', () => {
      state.selectedStatusFilter = tab.dataset.status;
      for (const btn of document.querySelectorAll('.status-tab')) {
        btn.classList.toggle('active', btn === tab);
      }
      renderTasks();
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
