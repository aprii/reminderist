import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildStats, getWeekStartMonday } from '../src/stats.js';

describe('productivity stats and weekly comparison', () => {
  it('resolves ISO week Monday correctly', () => {
    // 2026-12-30 is Wednesday -> Monday is 2026-12-28
    assert.equal(getWeekStartMonday('2026-12-30'), '2026-12-28');
    // Sunday 2026-12-27 -> Monday is 2026-12-21
    assert.equal(getWeekStartMonday('2026-12-27'), '2026-12-21');
  });

  it('aggregates 7-day trend, 4-week distribution, and weekly comparison metrics', () => {
    const user = {
      points: 720,
      current_streak: 4,
      best_streak: 7,
      current_combo: 2,
      best_combo: 5,
      last_completed_date: '2026-12-30',
    };

    const completedTasks = [
      // Current week (2026-12-28 .. 2027-01-03): 1 Epic on time + 1 Standard postponed
      {
        id: 't1',
        base_points: 350,
        points_earned: 350,
        was_on_time: 1,
        postpone_count: 0,
        completed_at: '2026-12-30T10:00:00.000Z',
      },
      {
        id: 't2',
        base_points: 100,
        points_earned: 75,
        was_on_time: 0,
        postpone_count: 1,
        completed_at: '2026-12-29T10:00:00.000Z',
      },
      // Previous week (2026-12-21 .. 2026-12-27): 1 Deep Work on time
      {
        id: 't3',
        base_points: 200,
        points_earned: 240,
        was_on_time: 1,
        postpone_count: 0,
        completed_at: '2026-12-23T10:00:00.000Z',
      },
    ];

    const pointEvents = [
      {
        id: 'e1',
        task_id: 't1',
        event_type: 'task_complete',
        points_delta: 350,
        metadata_json: JSON.stringify({ localDate: '2026-12-30' }),
        created_at: '2026-12-30T10:00:00.000Z',
      },
      {
        id: 'e2',
        task_id: 't2',
        event_type: 'postpone',
        points_delta: 0,
        metadata_json: JSON.stringify({ localDate: '2026-12-28' }),
        created_at: '2026-12-28T09:00:00.000Z',
      },
      {
        id: 'e3',
        task_id: 't2',
        event_type: 'task_complete',
        points_delta: 75,
        metadata_json: JSON.stringify({ localDate: '2026-12-29' }),
        created_at: '2026-12-29T10:00:00.000Z',
      },
      {
        id: 'e4',
        task_id: 't3',
        event_type: 'task_complete',
        points_delta: 240,
        metadata_json: JSON.stringify({ localDate: '2026-12-23' }),
        created_at: '2026-12-23T10:00:00.000Z',
      },
    ];

    const stats = buildStats({
      user,
      completedTasks,
      pointEvents,
      today: '2026-12-30',
    });

    assert.equal(stats.trend7Days.length, 7);
    assert.equal(stats.trend7Days[6].date, '2026-12-30');
    assert.equal(stats.trend7Days[6].points, 350);
    assert.equal(stats.trend7Days[5].points, 75);

    assert.equal(stats.weeks4Distribution.length, 4);
    const { currentWeek, previousWeek, fourWeekAverage } = stats.weeklyComparison;

    // Current week: throughput = 450, earned = 425 -> efficiency = round(425/450*100) = 94%
    assert.equal(currentWeek.throughput, 450);
    assert.equal(currentWeek.efficiencyPct, 94);
    assert.equal(currentWeek.onTimeRatePct, 50);
    assert.equal(currentWeek.postpones, 1);

    // Previous week: throughput = 200, earned = 240 -> efficiency = 120%, onTime = 100%, postpones = 0
    assert.equal(previousWeek.throughput, 200);
    assert.equal(previousWeek.efficiencyPct, 120);
    assert.equal(previousWeek.onTimeRatePct, 100);
    assert.equal(previousWeek.postpones, 0);

    // 4-week average throughput: (0 + 0 + 200 + 450) / 4 = 162.5 -> 163
    assert.equal(fourWeekAverage.throughput, 163);
    assert.equal(fourWeekAverage.postpones, 0.3);

    // Records
    assert.equal(stats.records.currentStreak, 4);
    assert.equal(stats.records.bestStreak, 7);
    assert.equal(stats.records.bestCombo, 5);
    assert.equal(stats.records.totalCompletedTasks, 3);
  });
});
