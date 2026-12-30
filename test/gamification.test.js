import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  calculateTaskCompletion,
  computeNextStreak,
  getComboMultiplier,
  getEffectiveStreak,
  getLevelInfo,
  getPostponeMultiplier,
  getStreakMultiplier,
  previewPostponeImpact,
  validateLocalDate,
} from '../src/gamification.js';

describe('gamification mechanics', () => {
  it('applies exact Postpone Decay curve with 15% floor', () => {
    assert.equal(getPostponeMultiplier(0), 1.0);
    assert.equal(getPostponeMultiplier(1), 0.75);
    assert.equal(getPostponeMultiplier(2), 0.5);
    assert.equal(getPostponeMultiplier(3), 0.3);
    assert.equal(getPostponeMultiplier(4), 0.25);
    assert.equal(getPostponeMultiplier(5), 0.2);
    assert.equal(getPostponeMultiplier(6), 0.15);
    assert.equal(getPostponeMultiplier(12), 0.15);
  });

  it('applies On-Time Combo multipliers up to 1.5x', () => {
    assert.equal(getComboMultiplier(0), 1.0);
    assert.equal(getComboMultiplier(1), 1.0);
    assert.equal(getComboMultiplier(2), 1.1);
    assert.equal(getComboMultiplier(3), 1.2);
    assert.equal(getComboMultiplier(4), 1.35);
    assert.equal(getComboMultiplier(5), 1.5);
    assert.equal(getComboMultiplier(9), 1.5);
  });

  it('applies Daily Streak bonus (+5% per day above day 1, capped at +50%)', () => {
    assert.equal(getStreakMultiplier(0), 1.0);
    assert.equal(getStreakMultiplier(1), 1.0);
    assert.equal(getStreakMultiplier(2), 1.05);
    assert.equal(getStreakMultiplier(5), 1.2);
    assert.equal(getStreakMultiplier(11), 1.5);
    assert.equal(getStreakMultiplier(30), 1.5);
  });

  it('computes streak progression and effective streak across days', () => {
    assert.equal(computeNextStreak(null, 0, '2026-12-30'), 1);
    assert.equal(computeNextStreak('2026-12-30', 3, '2026-12-30'), 3);
    assert.equal(computeNextStreak('2026-12-29', 3, '2026-12-30'), 4);
    assert.equal(computeNextStreak('2026-12-27', 5, '2026-12-30'), 1);

    assert.equal(getEffectiveStreak('2026-12-29', 4, '2026-12-30'), 4);
    assert.equal(getEffectiveStreak('2026-12-28', 4, '2026-12-30'), 0);
  });

  it('calculates on-time, postponed, and overdue task completions accurately', () => {
    const nowIso = '2026-12-30T12:00:00.000Z';
    const futureDue = '2026-12-31T12:00:00.000Z';
    const pastDue = '2026-12-29T12:00:00.000Z';

    // On-time with combo 4 -> nextCombo 5 (1.5x) and streak 2 -> nextStreak 3 (1.1x)
    const onTime = calculateTaskCompletion({
      basePoints: 100,
      postponeCount: 0,
      dueAt: futureDue,
      nowIso,
      currentCombo: 4,
      currentStreak: 2,
      lastCompletedDate: '2026-12-29',
      localDate: '2026-12-30',
    });
    assert.equal(onTime.wasOnTime, true);
    assert.equal(onTime.nextCombo, 5);
    assert.equal(onTime.nextStreak, 3);
    assert.equal(onTime.pointsEarned, 165); // 100 * 1.5 * 1.1

    // Overdue without postpone -> 60% and combo reset to 0
    const overdue = calculateTaskCompletion({
      basePoints: 100,
      postponeCount: 0,
      dueAt: pastDue,
      nowIso,
      currentCombo: 4,
      currentStreak: 1,
      lastCompletedDate: '2026-12-30',
      localDate: '2026-12-30',
    });
    assert.equal(overdue.wasOnTime, false);
    assert.equal(overdue.isOverdue, true);
    assert.equal(overdue.nextCombo, 0);
    assert.equal(overdue.pointsEarned, 60);

    // Postponed twice before deadline -> 50% and combo reset to 0
    const postponed = calculateTaskCompletion({
      basePoints: 200,
      postponeCount: 2,
      dueAt: futureDue,
      nowIso,
      currentCombo: 3,
      currentStreak: 1,
      lastCompletedDate: '2026-12-30',
      localDate: '2026-12-30',
    });
    assert.equal(postponed.wasOnTime, false);
    assert.equal(postponed.nextCombo, 0);
    assert.equal(postponed.pointsEarned, 100);
  });

  it('computes levels and ranks from total XP', () => {
    assert.deepEqual(
      { level: getLevelInfo(0).level, rank: getLevelInfo(0).rank },
      { level: 1, rank: 'Initiate' }
    );
    assert.deepEqual(
      { level: getLevelInfo(400).level, rank: getLevelInfo(400).rank },
      { level: 3, rank: 'Pathfinder' }
    );
    assert.deepEqual(
      { level: getLevelInfo(1600).level, rank: getLevelInfo(1600).rank },
      { level: 5, rank: 'Challenger' }
    );
    assert.deepEqual(
      { level: getLevelInfo(50000).level, rank: getLevelInfo(50000).rank },
      { level: 23, rank: 'Grandmaster' }
    );
  });

  it('validates localDate within +/- 1 day of UTC server date', () => {
    const now = new Date('2026-12-30T14:00:00.000Z');
    assert.equal(validateLocalDate('2026-12-29', now).ok, true);
    assert.equal(validateLocalDate('2026-12-30', now).ok, true);
    assert.equal(validateLocalDate('2026-12-31', now).ok, true);
    assert.equal(validateLocalDate('2026-12-28', now).ok, false);
    assert.equal(validateLocalDate('2027-01-01', now).ok, false);
    assert.equal(validateLocalDate('2026-02-30', now).ok, false);
  });

  it('previews postpone impact accurately', () => {
    const impact = previewPostponeImpact(200, 0);
    assert.equal(impact.currentPct, 100);
    assert.equal(impact.nextPct, 75);
    assert.equal(impact.currentBasePoints, 200);
    assert.equal(impact.nextBasePoints, 150);
    assert.equal(impact.pointsLost, 50);
  });
});
