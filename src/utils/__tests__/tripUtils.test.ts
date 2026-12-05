import { describe, expect, it } from 'vitest';
import type { ScenicWaypoint } from '@/types/map';
import type { Activity } from '@/types/trip';
import { applyPlannedOrder, formatVisitDay, partitionByVisit } from '../tripUtils';

const act = (id: string, over: Partial<Activity> = {}): Activity => ({
  activity_id: id,
  activity_name: id,
  order: 0,
  ...over,
});

const wp = (id: string, over: Partial<ScenicWaypoint> = {}): ScenicWaypoint => ({
  activity_id: id,
  activity_name: id,
  location: {},
  order: 0,
  ...over,
});

const done = (visitedAt?: string) => ({ status: { done: true }, visited_at: visitedAt });

describe('partitionByVisit', () => {
  it('keeps only the not-done items in the planned halves', () => {
    const result = partitionByVisit(
      [act('a1', { order: 0 }), act('a2', { order: 1, ...done('2026-07-15 09:00') })],
      [wp('w1', { order: 0 }), wp('w2', { order: 1, ...done('2026-07-15 10:00') })]
    );

    expect(result.planned.map((a) => a.activity_id)).toEqual(['a1']);
    expect(result.plannedWaypoints.map((w) => w.activity_id)).toEqual(['w1']);
    // The Journal tab owns done items now.
    expect(Object.keys(result).sort()).toEqual(['planned', 'plannedWaypoints']);
  });

  it('sorts the planned halves by order', () => {
    const { planned, plannedWaypoints } = partitionByVisit(
      [act('a2', { order: 1 }), act('a1', { order: 0 })],
      [wp('w2', { order: 1 }), wp('w1', { order: 0 })]
    );

    expect(planned.map((a) => a.activity_id)).toEqual(['a1', 'a2']);
    expect(plannedWaypoints.map((w) => w.activity_id)).toEqual(['w1', 'w2']);
  });

  it('keeps a leaving done item in its planned slot until it has folded away', () => {
    const { planned, plannedWaypoints } = partitionByVisit(
      [act('a1', { order: 0, ...done() }), act('a2', { order: 1 }), act('a3', { order: 2, ...done() })],
      [wp('w1', { order: 0, ...done() })],
      ['a1', 'w1']
    );

    expect(planned.map((a) => a.activity_id)).toEqual(['a1', 'a2']);
    expect(plannedWaypoints.map((w) => w.activity_id)).toEqual(['w1']);
  });
});

describe('applyPlannedOrder', () => {
  it('substitutes reordered planned ids into the slots they already held', () => {
    expect(applyPlannedOrder(['a1', 'v1', 'a2', 'a3'], ['a3', 'a1', 'a2'])).toEqual(['a3', 'v1', 'a1', 'a2']);
  });

  it('leaves a visited item in its slot so unticking returns it there', () => {
    // v1 sits second. Whatever the planned half does, v1 keeps index 1, so the
    // reorder write renumbers it back to sort_order 1 and an untick returns it
    // to its original position instead of the bottom of the plan.
    expect(applyPlannedOrder(['a1', 'v1', 'a2'], ['a2', 'a1'])).toEqual(['a2', 'v1', 'a1']);
  });

  it('ignores ids that are no longer in the list', () => {
    expect(applyPlannedOrder(['a1', 'a2'], ['gone', 'a2', 'a1'])).toEqual(['a2', 'a1']);
  });
});

describe('formatVisitDay', () => {
  it('renders a day heading with a pinned locale', () => {
    expect(formatVisitDay('2026-07-15')).toBe('Wed 15 Jul');
  });
});
