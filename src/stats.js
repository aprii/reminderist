import {
  getEffectiveStreak,
  getLevelInfo,
  shiftDateString,
} from './gamification.js';

/**
 * Returns the Monday (YYYY-MM-DD) of the ISO week containing dateStr.
 */
export function getWeekStartMonday(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const day = dt.getUTCDay(); // 0 = Sun, 1 = Mon, ...
  const diffToMonday = day === 0 ? -6 : 1 - day;
  return shiftDateString(dateStr, diffToMonday);
}

function extractEventDate(isoString, metadataJson) {
  if (metadataJson) {
    try {
      const meta = typeof metadataJson === 'string' ? JSON.parse(metadataJson) : metadataJson;
      if (meta && typeof meta.localDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(meta.localDate)) {
        return meta.localDate;
      }
    } catch {
      // Fall back to ISO timestamp prefix
    }
  }
  return typeof isoString === 'string' ? isoString.slice(0, 10) : '';
}

function formatShortDate(dateStr) {
  const [, m, d] = dateStr.split('-');
  return `${d}.${m}`;
}

function computeWeekMetrics(weekStart, weekEnd, completedTasks, postponeEvents) {
  const tasksInWeek = completedTasks.filter(
    (t) => t.completedDate >= weekStart && t.completedDate <= weekEnd
  );
  const postponesInWeek = postponeEvents.filter(
    (e) => e.eventDate >= weekStart && e.eventDate <= weekEnd
  );

  const tasksCompleted = tasksInWeek.length;
  const throughput = tasksInWeek.reduce((sum, t) => sum + (Number(t.base_points) || 0), 0);
  const pointsEarned = tasksInWeek.reduce((sum, t) => sum + (Number(t.points_earned) || 0), 0);
  const onTimeCount = tasksInWeek.filter((t) => Boolean(t.was_on_time)).length;

  const efficiencyPct =
    throughput > 0 ? Math.round((pointsEarned / throughput) * 100) : null;
  const onTimeRatePct =
    tasksCompleted > 0 ? Math.round((onTimeCount / tasksCompleted) * 100) : null;

  return {
    weekStart,
    weekEnd,
    label: `${formatShortDate(weekStart)}–${formatShortDate(weekEnd)}`,
    tasksCompleted,
    throughput,
    pointsEarned,
    efficiencyPct,
    onTimeRatePct,
    postpones: postponesInWeek.length,
  };
}

/**
 * Builds productivity statistics:
 * - 7-day points trend (Karma Trend)
 * - 4-week completed tasks distribution
 * - User records (current/best streak, current/best combo, level, rank)
 * - Weekly comparison: current week vs previous week vs 4-week average
 */
export function buildStats({ user, completedTasks = [], pointEvents = [], today }) {
  // Map task_id -> localDate from task_complete events when available
  const taskLocalDateMap = new Map();
  const normalizedEvents = pointEvents.map((ev) => {
    const eventDate = extractEventDate(ev.created_at, ev.metadata_json);
    if (ev.event_type === 'task_complete' && ev.task_id) {
      taskLocalDateMap.set(ev.task_id, eventDate);
    }
    return {
      ...ev,
      eventDate,
    };
  });

  const normalizedTasks = completedTasks.map((t) => ({
    ...t,
    completedDate:
      taskLocalDateMap.get(t.id) ||
      (typeof t.completed_at === 'string' ? t.completed_at.slice(0, 10) : ''),
  }));

  // 1. 7-day trend
  const trend7Days = [];
  for (let offset = -6; offset <= 0; offset += 1) {
    const date = shiftDateString(today, offset);
    const points = normalizedEvents
      .filter((e) => e.eventDate === date)
      .reduce((sum, e) => sum + (Number(e.points_delta) || 0), 0);
    const tasksCount = normalizedTasks.filter((t) => t.completedDate === date).length;
    trend7Days.push({
      date,
      label: formatShortDate(date),
      points,
      tasksCompleted: tasksCount,
    });
  }

  // 2. 4-week window (Monday-Sunday) ending on current week
  const currentWeekStart = getWeekStartMonday(today);
  const postponeEvents = normalizedEvents.filter((e) => e.event_type === 'postpone');

  const weeks4Distribution = [];
  for (let w = 3; w >= 0; w -= 1) {
    const weekStart = shiftDateString(currentWeekStart, -7 * w);
    const weekEnd = shiftDateString(weekStart, 6);
    weeks4Distribution.push(
      computeWeekMetrics(weekStart, weekEnd, normalizedTasks, postponeEvents)
    );
  }

  const currentWeek = weeks4Distribution[3];
  const previousWeek = weeks4Distribution[2];

  // 4-week averages
  const avgThroughput = Math.round(
    weeks4Distribution.reduce((s, w) => s + w.throughput, 0) / 4
  );
  const avgTasksCompleted =
    Math.round((weeks4Distribution.reduce((s, w) => s + w.tasksCompleted, 0) / 4) * 10) / 10;
  const avgPostpones =
    Math.round((weeks4Distribution.reduce((s, w) => s + w.postpones, 0) / 4) * 10) / 10;

  const weeksWithEfficiency = weeks4Distribution.filter((w) => w.efficiencyPct !== null);
  const avgEfficiencyPct =
    weeksWithEfficiency.length > 0
      ? Math.round(
          weeksWithEfficiency.reduce((s, w) => s + w.efficiencyPct, 0) /
            weeksWithEfficiency.length
        )
      : null;

  const weeksWithOnTime = weeks4Distribution.filter((w) => w.onTimeRatePct !== null);
  const avgOnTimeRatePct =
    weeksWithOnTime.length > 0
      ? Math.round(
          weeksWithOnTime.reduce((s, w) => s + w.onTimeRatePct, 0) /
            weeksWithOnTime.length
        )
      : null;

  const fourWeekAverage = {
    tasksCompleted: avgTasksCompleted,
    throughput: avgThroughput,
    efficiencyPct: avgEfficiencyPct,
    onTimeRatePct: avgOnTimeRatePct,
    postpones: avgPostpones,
  };

  // 3. Records
  const levelInfo = getLevelInfo(user.points);
  const effectiveStreak = getEffectiveStreak(
    user.last_completed_date,
    user.current_streak,
    today
  );

  const records = {
    currentStreak: effectiveStreak,
    bestStreak: Math.max(effectiveStreak, Number(user.best_streak) || 0),
    currentCombo: Number(user.current_combo) || 0,
    bestCombo: Number(user.best_combo) || 0,
    totalPoints: levelInfo.points,
    totalCompletedTasks: normalizedTasks.length,
    level: levelInfo.level,
    rank: levelInfo.rank,
  };

  return {
    today,
    trend7Days,
    weeks4Distribution,
    records,
    weeklyComparison: {
      currentWeek,
      previousWeek,
      fourWeekAverage,
    },
  };
}
