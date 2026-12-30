export const DIFFICULTY_PRESETS = [
  { key: 'quick', label: 'Quick', points: 50 },
  { key: 'standard', label: 'Standard', points: 100 },
  { key: 'deep_work', label: 'Deep Work', points: 200 },
  { key: 'epic', label: 'Epic', points: 350 },
];

export const MIN_BASE_POINTS = 10;
export const MAX_BASE_POINTS = 1000;
export const OVERDUE_MULTIPLIER = 0.6;
export const DEFAULT_GOAL_BONUS = 150;

const RANKS = [
  { minLevel: 23, name: 'Grandmaster' },
  { minLevel: 17, name: 'Champion' },
  { minLevel: 12, name: 'Vanguard' },
  { minLevel: 8, name: 'Tactician' },
  { minLevel: 5, name: 'Challenger' },
  { minLevel: 3, name: 'Pathfinder' },
  { minLevel: 1, name: 'Initiate' },
];

/**
 * Returns the reward multiplier based on how many times a task was postponed.
 * 0 -> 100%, 1 -> 75%, 2 -> 50%, 3 -> 30%, 4+ -> -5 pp each down to 15% floor.
 */
export function getPostponeMultiplier(postponeCount) {
  const count = Math.max(0, Math.floor(Number(postponeCount) || 0));
  if (count === 0) return 1.0;
  if (count === 1) return 0.75;
  if (count === 2) return 0.5;
  if (count === 3) return 0.3;
  const decayed = 0.3 - 0.05 * (count - 3);
  return Math.max(0.15, Math.round(decayed * 100) / 100);
}

/**
 * Returns the On-Time Combo XP multiplier.
 * Combo 1: 1.0x, 2: 1.1x, 3: 1.2x, 4: 1.35x, 5+: 1.5x.
 */
export function getComboMultiplier(comboCount) {
  const combo = Math.max(0, Math.floor(Number(comboCount) || 0));
  if (combo <= 1) return 1.0;
  if (combo === 2) return 1.1;
  if (combo === 3) return 1.2;
  if (combo === 4) return 1.35;
  return 1.5;
}

/**
 * Returns the Daily Streak XP multiplier (+5% per day above day 1, capped at +50%).
 */
export function getStreakMultiplier(streakDays) {
  const streak = Math.max(0, Math.floor(Number(streakDays) || 0));
  if (streak <= 1) return 1.0;
  const bonus = Math.min(0.5, (streak - 1) * 0.05);
  return Math.round((1 + bonus) * 100) / 100;
}

/**
 * Computes level, rank, and progress to the next level from total XP points.
 * level = floor(sqrt(points / 100)) + 1
 */
export function getLevelInfo(points) {
  const safePoints = Math.max(0, Math.floor(Number(points) || 0));
  const level = Math.floor(Math.sqrt(safePoints / 100)) + 1;
  const currentLevelPoints = 100 * (level - 1) * (level - 1);
  const nextLevelPoints = 100 * level * level;
  const span = Math.max(1, nextLevelPoints - currentLevelPoints);
  const progressPoints = safePoints - currentLevelPoints;
  const progressPct = Math.min(100, Math.round((progressPoints / span) * 100));
  const rank = RANKS.find((r) => level >= r.minLevel)?.name || 'Initiate';

  return {
    level,
    rank,
    points: safePoints,
    currentLevelPoints,
    nextLevelPoints,
    pointsToNextLevel: Math.max(0, nextLevelPoints - safePoints),
    progressPct,
  };
}

export function formatUtcDate(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  return d.toISOString().slice(0, 10);
}

export function shiftDateString(dateStr, deltaDays) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.toISOString().slice(0, 10);
}

export function isValidDateString(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() + 1 === m &&
    dt.getUTCDate() === d
  );
}

/**
 * Validates client-supplied localDate is within +/- 1 day of current server UTC date.
 */
export function validateLocalDate(localDate, now = new Date()) {
  const serverToday = formatUtcDate(now);
  if (localDate === undefined || localDate === null || localDate === '') {
    return { ok: true, date: serverToday };
  }
  if (!isValidDateString(localDate)) {
    return { ok: false, error: 'Invalid date format (expected YYYY-MM-DD).' };
  }
  const minAllowed = shiftDateString(serverToday, -1);
  const maxAllowed = shiftDateString(serverToday, 1);
  if (localDate < minAllowed || localDate > maxAllowed) {
    return {
      ok: false,
      error: 'Client localDate must be within +/- 1 day of server UTC date.',
    };
  }
  return { ok: true, date: localDate };
}

export function getEffectiveStreak(lastCompletedDate, currentStreak, localDate) {
  const streak = Math.max(0, Math.floor(Number(currentStreak) || 0));
  if (!lastCompletedDate || streak === 0) return 0;
  const yesterday = shiftDateString(localDate, -1);
  if (lastCompletedDate === localDate || lastCompletedDate === yesterday) {
    return streak;
  }
  return 0;
}

export function computeNextStreak(lastCompletedDate, currentStreak, localDate) {
  const streak = Math.max(0, Math.floor(Number(currentStreak) || 0));
  if (lastCompletedDate === localDate) {
    return Math.max(1, streak);
  }
  const yesterday = shiftDateString(localDate, -1);
  if (lastCompletedDate === yesterday) {
    return streak + 1;
  }
  return 1;
}

/**
 * Computes exact XP award and updated combo/streak state for completing a task.
 */
export function calculateTaskCompletion({
  basePoints,
  postponeCount = 0,
  dueAt,
  nowIso,
  currentCombo = 0,
  currentStreak = 0,
  lastCompletedDate = null,
  localDate,
}) {
  const nowMs = Date.parse(nowIso);
  const dueMs = Date.parse(dueAt);
  const isOverdue = Number.isFinite(dueMs) && nowMs > dueMs;
  const safePostpones = Math.max(0, Math.floor(Number(postponeCount) || 0));
  const wasOnTime = safePostpones === 0 && !isOverdue;

  const postponeMultiplier = getPostponeMultiplier(safePostpones);
  const overdueMultiplier = isOverdue ? OVERDUE_MULTIPLIER : 1.0;

  const nextCombo = wasOnTime ? Math.max(0, Math.floor(Number(currentCombo) || 0)) + 1 : 0;
  const comboMultiplier = wasOnTime ? getComboMultiplier(nextCombo) : 1.0;

  const nextStreak = computeNextStreak(lastCompletedDate, currentStreak, localDate);
  const streakMultiplier = getStreakMultiplier(nextStreak);

  const afterPostpone = basePoints * postponeMultiplier;
  const afterOverdue = afterPostpone * overdueMultiplier;
  const pointsEarned = Math.max(
    1,
    Math.round(afterOverdue * comboMultiplier * streakMultiplier)
  );

  return {
    pointsEarned,
    wasOnTime,
    isOverdue,
    postponeMultiplier,
    overdueMultiplier,
    comboMultiplier,
    streakMultiplier,
    nextCombo,
    nextStreak,
  };
}

/**
 * Previews what a user stands to lose if they postpone a pending task once more.
 */
export function previewPostponeImpact(basePoints, postponeCount = 0) {
  const currentMultiplier = getPostponeMultiplier(postponeCount);
  const nextMultiplier = getPostponeMultiplier(postponeCount + 1);
  const currentBase = Math.round(basePoints * currentMultiplier);
  const nextBase = Math.round(basePoints * nextMultiplier);
  return {
    currentPostponeCount: postponeCount,
    nextPostponeCount: postponeCount + 1,
    currentPct: Math.round(currentMultiplier * 100),
    nextPct: Math.round(nextMultiplier * 100),
    currentBasePoints: currentBase,
    nextBasePoints: nextBase,
    pointsLost: Math.max(0, currentBase - nextBase),
    resetsCombo: true,
  };
}
