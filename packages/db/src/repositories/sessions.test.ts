import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MAX_SET_REPS, MAX_SET_WEIGHT_KG, type SetTemplate } from '@g7m/core';
import { SessionRepository } from './sessions.js';
import type { RepositoryContext } from './database.js';
import { startSqliteHarness, type SqliteHarness } from './testing/sqlite-harness.js';

/**
 * The CHECK constraints are the point of most of this.
 *
 * SQLite enforces none of them, so a bad row is written happily here and
 * refused on upload — permanently, because the queue classifies a 23xxx as a
 * discard. The failure lands days later as "some of my sets are missing", so
 * the tests assert the shape of what was written rather than that the write
 * succeeded.
 */

let db: SqliteHarness;
let sessions: SessionRepository;
let clock: Date;
let nextId: number;

const USER = 'user-1';

function context(): RepositoryContext {
  return {
    userId: USER,
    newId: () => `id-${String(++nextId)}`,
    now: () => clock,
  };
}

function template(over: Partial<SetTemplate> = {}): SetTemplate {
  return { weightKg: 100, reps: 5, loadType: 'external', setType: 'working', ...over };
}

/** Read a raw row, because the decoders would hide exactly what is being tested. */
async function rawSet(id: string): Promise<Record<string, unknown>> {
  return db.get<Record<string, unknown>>('SELECT * FROM session_sets WHERE id = ?', [id]);
}

beforeEach(() => {
  db = startSqliteHarness();
  clock = new Date('2026-09-06T10:00:00.000Z');
  nextId = 0;
  sessions = new SessionRepository(db, context());
});

afterEach(() => {
  db.close();
});

describe('starting and finishing a workout', () => {
  it('corrects a completed workout without reopening it or moving its clocks', async () => {
    const session = await sessions.start();
    const entry = await sessions.addExercise(session.id, 'bench');
    const set = await sessions.addSet(entry.id, template());
    clock = new Date('2026-09-06T10:15:00Z');
    await sessions.completeSet(set.id);
    clock = new Date('2026-09-06T10:30:00Z');
    await sessions.finish(session.id);
    const active = await sessions.start();
    clock = new Date('2026-09-07T10:29:59.999Z');
    await sessions.completeSet(set.id, { weightKg: 110, reps: 6 });
    const added = await sessions.addExercise(session.id, 'row');
    const forgotten = await sessions.addSet(added.id, template({ weightKg: 60 }));
    await sessions.completeSet(forgotten.id);
    expect((await sessions.setById(set.id))?.completedAt?.toISOString()).toBe(
      '2026-09-06T10:15:00.000Z',
    );
    expect((await sessions.setById(forgotten.id))?.completedAt?.toISOString()).toBe(
      '2026-09-06T10:30:00.000Z',
    );
    expect((await sessions.byId(session.id))?.endedAt?.toISOString()).toBe(
      '2026-09-06T10:30:00.000Z',
    );
    expect((await sessions.active())?.id).toBe(active.id);
    expect((await sessions.setById(set.id))?.weightKg).toBe(110);
  });

  it('rejects corrections, removals, picker additions and undo at the exact deadline', async () => {
    const session = await sessions.start();
    const entry = await sessions.addExercise(session.id, 'bench');
    const set = await sessions.addSet(entry.id, template());
    const spare = await sessions.addSet(entry.id, template());
    const removed = await sessions.removeSet(spare.id);
    const other = await sessions.addExercise(session.id, 'row');
    const removedExercise = await sessions.removeExercise(other.id);
    await sessions.finish(session.id);
    clock = new Date('2026-09-07T10:00:00Z');
    const changes = [
      () => sessions.updateSet(set.id, { reps: 10 }),
      () => sessions.completeSet(set.id),
      () => sessions.uncompleteSet(set.id),
      () => sessions.addSet(entry.id, template()),
      () => sessions.prependSets(entry.id, [template()]),
      () => sessions.insertSetAfter(entry.id, set.id, template()),
      () => sessions.removeSet(set.id),
      () => sessions.removeSets([set.id]),
      () => sessions.removeExercise(entry.id),
      () => sessions.addExercise(session.id, 'curl'),
      () => sessions.ungroup(session.id, 'superset'),
      () => sessions.setBodyweight(session.id, 80),
      () => sessions.restoreSet(removed!),
      () => sessions.restoreSets([removed!]),
      () => sessions.restoreExercise(removedExercise!),
    ];
    for (const change of changes) await expect(change()).rejects.toThrow('24 hours');
    expect(await sessions.setsFor(entry.id)).toHaveLength(1);
    expect((await sessions.setById(set.id))?.reps).toBe(5);
    expect(await sessions.exercisesFor(session.id)).toHaveLength(1);
  });

  it('keeps the workout active when the local finish write fails', async () => {
    const session = await sessions.start();
    const failure = vi.spyOn(db, 'execute').mockRejectedValueOnce(new Error('disk full'));
    await expect(sessions.finish(session.id)).rejects.toThrow('disk full');
    failure.mockRestore();
    expect((await sessions.active())?.id).toBe(session.id);
    expect((await sessions.byId(session.id))?.endedAt).toBeNull();
  });

  it('starts one that is in progress', async () => {
    const session = await sessions.start();
    expect(session.endedAt).toBeNull();
    expect(session.startedAt.toISOString()).toBe('2026-09-06T10:00:00.000Z');
    expect((await sessions.active())?.id).toBe(session.id);
  });

  /**
   * Snapshot, not a reference. A pull-up logged at 80 kg is still an 80 kg
   * pull-up after the lifter drops to 75, and re-deriving it from the profile
   * would rewrite every past total each time somebody weighed themselves.
   */
  it('snapshots the bodyweight it was given', async () => {
    const session = await sessions.start({ bodyweightKg: 80.5 });
    expect(session.bodyweightKg).toBe(80.5);
  });

  it('records no bodyweight rather than zero when it is not known', async () => {
    // `bodyweight_kg > 0` is a CHECK. A zero would be refused on upload.
    expect((await sessions.start({ bodyweightKg: 0 })).bodyweightKg).toBeNull();
    expect((await sessions.start()).bodyweightKg).toBeNull();
  });

  it('is manual by default and names no routine', async () => {
    const session = await sessions.start();
    expect(session.source).toBe('manual');
    expect(session.routineId).toBeNull();
  });

  it('becomes a routine session when given a routine', async () => {
    const session = await sessions.start({ routineId: 'routine-1' });
    expect(session.source).toBe('routine');
  });

  /**
   * `(source = 'routine') = (routine_id is not null)` is a CHECK. Both halves
   * of the contradiction are refused here rather than on upload.
   */
  it('refuses a routine session with no routine, and the reverse', async () => {
    await expect(sessions.start({ source: 'routine' })).rejects.toThrow(/routine id/);
    await expect(sessions.start({ source: 'manual', routineId: 'r-1' })).rejects.toThrow(
      /routine id/,
    );
  });

  it('finishes a workout', async () => {
    const session = await sessions.start();
    clock = new Date('2026-09-06T11:00:00.000Z');
    await sessions.finish(session.id);

    expect(await sessions.active()).toBeNull();
    expect((await sessions.byId(session.id))?.endedAt?.toISOString()).toBe(
      '2026-09-06T11:00:00.000Z',
    );
  });

  /**
   * `ended_at >= started_at` is a CHECK, and a phone whose clock steps
   * backwards mid-workout is not exotic — it is a timezone change on a flight,
   * or an NTP correction.
   */
  it('never ends a workout before it started', async () => {
    const session = await sessions.start();
    clock = new Date('2026-09-06T09:00:00.000Z');
    await sessions.finish(session.id);

    const finished = await sessions.byId(session.id);
    expect(finished?.endedAt?.getTime()).toBe(finished?.startedAt.getTime());
  });

  it('finishing twice does not move the end time', async () => {
    const session = await sessions.start();
    clock = new Date('2026-09-06T11:00:00.000Z');
    await sessions.finish(session.id);
    clock = new Date('2026-09-06T12:00:00.000Z');
    await sessions.finish(session.id);

    expect((await sessions.byId(session.id))?.endedAt?.toISOString()).toBe(
      '2026-09-06T11:00:00.000Z',
    );
  });

  it('reports the newest unfinished workout as the active one', async () => {
    // Two can exist: an app killed mid-workout on one device and reopened on
    // another produces exactly this, and the newest is the one being stood in.
    await sessions.start();
    clock = new Date('2026-09-06T12:00:00.000Z');
    const later = await sessions.start();
    expect((await sessions.active())?.id).toBe(later.id);
  });

  it('lists finished workouts newest first, and excludes the one in progress', async () => {
    const first = await sessions.start();
    await sessions.finish(first.id);
    clock = new Date('2026-09-07T10:00:00.000Z');
    const second = await sessions.start();
    await sessions.finish(second.id);
    clock = new Date('2026-09-08T10:00:00.000Z');
    await sessions.start();

    expect((await sessions.recent()).map((s) => s.id)).toEqual([second.id, first.id]);
  });
});

describe('exercises in a workout', () => {
  it('appends them in the order they were added', async () => {
    const session = await sessions.start();
    await sessions.addExercise(session.id, 'squat');
    await sessions.addExercise(session.id, 'bench');
    await sessions.addExercise(session.id, 'row');

    expect((await sessions.exercisesFor(session.id)).map((e) => e.exerciseId)).toEqual([
      'squat',
      'bench',
      'row',
    ]);
  });

  it('gives every exercise a non-empty order key', async () => {
    // `length(order_key) > 0` is a CHECK, and an empty key would also make
    // the ordering above meaningless.
    const session = await sessions.start();
    const added = await sessions.addExercise(session.id, 'squat');
    expect(added.orderKey.length).toBeGreaterThan(0);
  });

  it('removes an exercise and every set under it', async () => {
    const session = await sessions.start();
    const exercise = await sessions.addExercise(session.id, 'squat');
    await sessions.addSet(exercise.id, template());
    await sessions.removeExercise(exercise.id);

    expect(await sessions.exercisesFor(session.id)).toEqual([]);
    expect(await sessions.setsFor(exercise.id)).toEqual([]);
  });

  it('restores an undone exercise with all of its sets, in order', async () => {
    const session = await sessions.start();
    const exercise = await sessions.addExercise(session.id, 'squat');
    await sessions.addSet(exercise.id, template({ weightKg: 60 }));
    await sessions.addSet(exercise.id, template({ weightKg: 80 }));
    const before = await sessions.setsFor(exercise.id);

    const removed = await sessions.removeExercise(exercise.id);
    if (removed === null) throw new Error('nothing to restore');
    expect(removed.sets).toHaveLength(2);

    await sessions.restoreExercise(removed);
    expect((await sessions.exercisesFor(session.id)).map((e) => e.id)).toEqual([exercise.id]);
    expect(await sessions.setsFor(exercise.id)).toEqual(before);
  });

  it('puts an undone exercise back in its place in the list', async () => {
    const session = await sessions.start();
    await sessions.addExercise(session.id, 'squat');
    const middle = await sessions.addExercise(session.id, 'bench');
    await sessions.addExercise(session.id, 'row');

    const removed = await sessions.removeExercise(middle.id);
    if (removed === null) throw new Error('nothing to restore');
    await sessions.restoreExercise(removed);

    expect((await sessions.exercisesFor(session.id)).map((e) => e.exerciseId)).toEqual([
      'squat',
      'bench',
      'row',
    ]);
  });

  it('has nothing to hand back for an exercise that was already gone', async () => {
    expect(await sessions.removeExercise('not-an-exercise')).toBeNull();
  });

  /**
   * SQLite has `PRAGMA foreign_keys` off and PowerSync does not cascade, so
   * the children have to be deleted explicitly or they are orphaned locally
   * until a full re-sync.
   */
  it('discards a whole workout without leaving orphans behind', async () => {
    const session = await sessions.start();
    const exercise = await sessions.addExercise(session.id, 'squat');
    await sessions.addSet(exercise.id, template());
    await sessions.discard(session.id);

    expect(await sessions.byId(session.id)).toBeNull();
    expect(await db.dump('session_exercises')).toEqual([]);
    expect(await db.dump('session_sets')).toEqual([]);
  });
});

describe('logging sets', () => {
  let exerciseId: string;

  beforeEach(async () => {
    const session = await sessions.start({ bodyweightKg: 80 });
    exerciseId = (await sessions.addExercise(session.id, 'squat')).id;
  });

  it('adds a set that has not been done yet', async () => {
    const added = await sessions.addSet(exerciseId, template());
    expect(added.isCompleted).toBe(false);
    expect(added.completedAt).toBeNull();
  });

  /**
   * The warm-up case: a ramp is worked out after the working sets are already
   * prefilled, and belongs in front of them. ADR-0079.
   */
  describe('prependSets', () => {
    it('puts a run of sets in front of the ones already there, in order', async () => {
      await sessions.addSet(exerciseId, template({ weightKg: 100, reps: 5 }));

      await sessions.prependSets(exerciseId, [
        { weightKg: 20, reps: 8, loadType: 'external', setType: 'warmup' },
        { weightKg: 40, reps: 5, loadType: 'external', setType: 'warmup' },
        { weightKg: 60, reps: 3, loadType: 'external', setType: 'warmup' },
      ]);

      const sets = await sessions.setsFor(exerciseId);
      expect(sets.map((set) => set.weightKg)).toEqual([20, 40, 60, 100]);
      expect(sets.map((set) => set.setType)).toEqual(['warmup', 'warmup', 'warmup', 'working']);
    });

    it('works on an exercise with nothing logged under it yet', async () => {
      await sessions.prependSets(exerciseId, [
        { weightKg: 20, reps: 8, loadType: 'external', setType: 'warmup' },
      ]);
      expect((await sessions.setsFor(exerciseId)).map((set) => set.weightKg)).toEqual([20]);
    });

    it('writes nothing for an empty ramp', async () => {
      await sessions.addSet(exerciseId, template());
      expect(await sessions.prependSets(exerciseId, [])).toEqual([]);
      expect(await sessions.setsFor(exerciseId)).toHaveLength(1);
    });

    /** None of them is done yet: a ramp is offered, not performed. */
    it('leaves every prepended set unticked', async () => {
      const written = await sessions.prependSets(exerciseId, [
        { weightKg: 20, reps: 8, loadType: 'external', setType: 'warmup' },
      ]);
      expect(written.every((set) => !set.isCompleted)).toBe(true);
    });
  });

  /**
   * `is_completed = (completed_at is not null)` is a CHECK, and it is the one
   * that would hurt most: the set the lifter just did never reaches the
   * server, and nothing on the device says so.
   */
  it('keeps is_completed and completed_at in step, in both directions', async () => {
    const added = await sessions.addSet(exerciseId, template());

    const pending = await rawSet(added.id);
    expect(pending.is_completed).toBe(0);
    expect(pending.completed_at).toBeNull();

    await sessions.completeSet(added.id);
    const done = await rawSet(added.id);
    expect(done.is_completed).toBe(1);
    expect(done.completed_at).not.toBeNull();

    await sessions.uncompleteSet(added.id);
    const undone = await rawSet(added.id);
    expect(undone.is_completed).toBe(0);
    expect(undone.completed_at).toBeNull();
  });

  it('completes a set and its numbers in one call', async () => {
    // The three-second path: correct the reps and tick, without two writes.
    const added = await sessions.addSet(exerciseId, template({ reps: 5 }));
    await sessions.completeSet(added.id, { reps: 7, weightKg: 102.5 });

    const set = await sessions.setById(added.id);
    expect(set?.reps).toBe(7);
    expect(set?.weightKg).toBe(102.5);
    expect(set?.isCompleted).toBe(true);
  });

  /**
   * `load_type <> 'bodyweight' or weight_kg = 0` is a CHECK. Leaving 60 kg
   * behind on a switch to press-ups would also double-count against the
   * session's bodyweight snapshot.
   */
  it('zeroes the weight when a set becomes pure bodyweight', async () => {
    const added = await sessions.addSet(exerciseId, template({ weightKg: 60 }));
    await sessions.updateSet(added.id, { loadType: 'bodyweight' });

    const set = await sessions.setById(added.id);
    expect(set?.loadType).toBe('bodyweight');
    expect(set?.weightKg).toBe(0);
  });

  it('refuses to store a weight on a bodyweight set at insert either', async () => {
    const added = await sessions.addSet(
      exerciseId,
      template({ loadType: 'bodyweight', weightKg: 60 }),
    );
    expect(added.weightKg).toBe(0);
    expect((await rawSet(added.id)).weight_kg).toBe(0);
  });

  it('keeps the added load on a weighted pull-up', async () => {
    // The constraint is about `bodyweight`, not everything bodyweight-derived.
    // Zeroing this would erase the only number that made it a weighted pull-up.
    const added = await sessions.addSet(
      exerciseId,
      template({ loadType: 'bodyweight_plus', weightKg: 20 }),
    );
    expect(added.weightKg).toBe(20);
  });

  it('drops an RPE outside 1–10 rather than storing it', async () => {
    // `rpe between 1 and 10` is a CHECK. Out of range means "not recorded".
    const added = await sessions.addSet(exerciseId, template());
    await sessions.updateSet(added.id, { rpe: 12 });
    expect((await sessions.setById(added.id))?.rpe).toBeNull();

    await sessions.updateSet(added.id, { rpe: 8.5 });
    expect((await sessions.setById(added.id))?.rpe).toBe(8.5);
  });

  it('never stores negative or fractional reps', async () => {
    const added = await sessions.addSet(exerciseId, template({ reps: -3 }));
    expect(added.reps).toBe(0);

    await sessions.updateSet(added.id, { reps: 7.9 });
    expect((await sessions.setById(added.id))?.reps).toBe(7);
  });

  it('never stores a number the server would refuse (ADR-0182)', async () => {
    // 10000 kg overflowed the column: saved here, refused there for good, and
    // the server's older value synced back over the one typed.
    const added = await sessions.addSet(exerciseId, template({ weightKg: 10_000, reps: 2 ** 40 }));
    expect(added.weightKg).toBe(MAX_SET_WEIGHT_KG);
    expect(added.reps).toBe(MAX_SET_REPS);

    await sessions.completeSet(added.id, { weightKg: 9999, reps: 9999 });
    const set = await sessions.setById(added.id);
    expect(set?.weightKg).toBe(MAX_SET_WEIGHT_KG);
    expect(set?.reps).toBe(MAX_SET_REPS);
  });

  it('leaves untouched fields alone on an update', async () => {
    const added = await sessions.addSet(exerciseId, template({ weightKg: 100, reps: 5 }));
    await sessions.updateSet(added.id, { reps: 8 });

    const set = await sessions.setById(added.id);
    expect(set?.weightKg).toBe(100);
    expect(set?.setType).toBe('working');
  });

  it('keeps sets in the order they were added', async () => {
    await sessions.addSet(exerciseId, template({ weightKg: 60 }));
    await sessions.addSet(exerciseId, template({ weightKg: 80 }));
    await sessions.addSet(exerciseId, template({ weightKg: 100 }));

    expect((await sessions.setsFor(exerciseId)).map((s) => s.weightKg)).toEqual([60, 80, 100]);
  });

  it('removes a set', async () => {
    const added = await sessions.addSet(exerciseId, template());
    await sessions.removeSet(added.id);
    expect(await sessions.setById(added.id)).toBeNull();
  });

  /**
   * Undo. Removing is a hard delete rather than a tombstone — a soft-delete
   * column would have to be filtered out of volume, records, the prefill, the
   * review and the generator, and one missed filter counts a set twice
   * forever — so the row itself is what comes back, and the caller holds it
   * for as long as the undo is on screen.
   */
  it('hands back what it deleted, and puts it back exactly', async () => {
    const added = await sessions.addSet(exerciseId, template({ weightKg: 82.5, reps: 6 }));
    await sessions.completeSet(added.id, { weightKg: 82.5, reps: 6 });
    const before = await sessions.setById(added.id);

    const removed = await sessions.removeSet(added.id);
    expect(removed).not.toBeNull();
    expect(await sessions.setById(added.id)).toBeNull();

    if (removed === null) throw new Error('nothing to restore');
    await sessions.restoreSet(removed);
    expect(await sessions.setById(added.id)).toEqual(before);
  });

  it('puts an undone set back where it was, not at the end', async () => {
    const first = await sessions.addSet(exerciseId, template({ weightKg: 60 }));
    const middle = await sessions.addSet(exerciseId, template({ weightKg: 80 }));
    await sessions.addSet(exerciseId, template({ weightKg: 100 }));

    const removed = await sessions.removeSet(middle.id);
    if (removed === null) throw new Error('nothing to restore');
    await sessions.restoreSet(removed);

    // A new order key appended to the end would read 60, 100, 80.
    expect((await sessions.setsFor(exerciseId)).map((set) => set.weightKg)).toEqual([60, 80, 100]);
    expect(first.orderKey.length).toBeGreaterThan(0);
  });

  /**
   * `is_completed = (completed_at is not null)` is a CHECK, and the two are
   * written from the row they were read from precisely so a restore cannot
   * split them. A row that breaks it is accepted here and refused on upload,
   * permanently.
   */
  it('restores a finished set with both halves of the completion pair', async () => {
    const added = await sessions.addSet(exerciseId, template());
    await sessions.completeSet(added.id, { weightKg: 100, reps: 5 });

    const removed = await sessions.removeSet(added.id);
    if (removed === null) throw new Error('nothing to restore');
    await sessions.restoreSet(removed);

    const raw = await rawSet(added.id);
    expect(raw.is_completed).toBe(1);
    expect(raw.completed_at).not.toBeNull();
    expect(raw.user_id).toBe(USER);
  });

  it('has nothing to hand back for a set that was already gone', async () => {
    expect(await sessions.removeSet('not-a-set')).toBeNull();
  });

  it('stamps the owner on every row it writes', async () => {
    // A row with no owner is refused by RLS permanently, discarded by the
    // queue, and stranded on the device with nothing explaining why.
    const added = await sessions.addSet(exerciseId, template());
    expect((await rawSet(added.id)).user_id).toBe(USER);
  });
});

/**
 * Weighted dips, pull-ups and the rest.
 *
 * `bodyweight_plus` has been in the schema from the start and nothing could
 * reach it: a dip is logged as `bodyweight`, which has no weight field. These
 * are the writes the new switch makes, checked against real SQLite.
 */
describe('adding weight to a bodyweight movement', () => {
  let exerciseId: string;

  beforeEach(async () => {
    const session = await sessions.start({ bodyweightKg: 80 });
    exerciseId = (await sessions.addExercise(session.id, 'squat')).id;
  });

  it('turns a bodyweight set into a weighted one and keeps it', async () => {
    const added = await sessions.addSet(
      exerciseId,
      template({ loadType: 'bodyweight', weightKg: 0, reps: 10 }),
    );

    await sessions.completeSet(added.id, { loadType: 'bodyweight_plus', weightKg: 20, reps: 8 });

    const saved = await rawSet(added.id);
    expect(saved.load_type).toBe('bodyweight_plus');
    expect(saved.weight_kg).toBe(20);
    expect(saved.reps).toBe(8);
  });

  /**
   * "Bodyweight only" must take the plates off. A stale 20 left in the field
   * and saved as plain bodyweight would still read as 20 kg added anywhere
   * that trusted the number without its type.
   */
  it('drops the added weight when switched back to bodyweight', async () => {
    const added = await sessions.addSet(
      exerciseId,
      template({ loadType: 'bodyweight_plus', weightKg: 20, reps: 8 }),
    );

    await sessions.updateSet(added.id, { loadType: 'bodyweight', weightKg: 20 });

    const saved = await rawSet(added.id);
    expect(saved.load_type).toBe('bodyweight');
    expect(saved.weight_kg).toBe(0);
  });

  it('is what next week sees, so the next session starts weighted', async () => {
    clock = new Date('2026-09-01T10:00:00.000Z');
    const first = await sessions.start({ bodyweightKg: 80 });
    const dips = await sessions.addExercise(first.id, 'squat');
    const set = await sessions.addSet(dips.id, template({ loadType: 'bodyweight', weightKg: 0 }));
    await sessions.completeSet(set.id, { loadType: 'bodyweight_plus', weightKg: 15, reps: 8 });
    await sessions.finish(first.id);

    const [last] = await sessions.lastPerformance('squat');
    expect(last?.loadType).toBe('bodyweight_plus');
    expect(last?.weightKg).toBe(15);
  });
});

describe('a workout logged afterwards', () => {
  const THURSDAY_NOON = new Date('2026-09-03T12:00:00.000Z');

  it('starts on the day it happened', async () => {
    const session = await sessions.start({ source: 'past', startedAt: THURSDAY_NOON });
    expect(session.source).toBe('past');
    expect(session.startedAt.toISOString()).toBe(THURSDAY_NOON.toISOString());
  });

  it('never starts in the future, which cannot have happened yet', async () => {
    const session = await sessions.start({
      source: 'past',
      startedAt: new Date('2026-09-20T12:00:00.000Z'),
    });
    expect(session.startedAt.toISOString()).toBe(clock.toISOString());
  });

  /**
   * The time of typing is the one time that is certainly wrong. Stamped on the
   * day instead, every set shares one instant — so the duration reads as
   * unknown rather than as however long the typing took.
   */
  it('stamps its sets on the day, not at the moment of typing', async () => {
    const session = await sessions.start({ source: 'past', startedAt: THURSDAY_NOON });
    const entry = await sessions.addExercise(session.id, 'bench');
    const first = await sessions.addSet(entry.id, template());
    const second = await sessions.addSet(entry.id, template());

    await sessions.completeSet(first.id);
    clock = new Date('2026-09-06T10:04:00.000Z');
    await sessions.completeSet(second.id);

    expect((await rawSet(first.id)).completed_at).toBe(THURSDAY_NOON.toISOString());
    expect((await rawSet(second.id)).completed_at).toBe(THURSDAY_NOON.toISOString());
    // The pair the server insists on still moves together.
    expect((await rawSet(second.id)).is_completed).toBe(1);
  });

  it('ends on the day it happened, not when its logging was finished', async () => {
    const session = await sessions.start({ source: 'past', startedAt: THURSDAY_NOON });
    await sessions.finish(session.id);
    expect((await sessions.byId(session.id))?.endedAt?.toISOString()).toBe(
      THURSDAY_NOON.toISOString(),
    );
  });

  describe('given a time afterwards', () => {
    /** 17:30 local on the logged day, whatever zone the tests run in. */
    function evening(): Date {
      const at = new Date(THURSDAY_NOON);
      at.setHours(17, 30, 0, 0);
      return at;
    }

    async function loggedPast(): Promise<{ id: string; sets: string[] }> {
      const session = await sessions.start({ source: 'past', startedAt: THURSDAY_NOON });
      const entry = await sessions.addExercise(session.id, 'bench');
      const warmup = await sessions.addSet(entry.id, template({ setType: 'warmup' }));
      const first = await sessions.addSet(entry.id, template());
      const second = await sessions.addSet(entry.id, template());
      const skipped = await sessions.addSet(entry.id, template());
      for (const set of [warmup, first, second]) await sessions.completeSet(set.id);
      await sessions.finish(session.id);
      return { id: session.id, sets: [warmup.id, first.id, second.id, skipped.id] };
    }

    it('moves the start and end, and spreads the sets across them', async () => {
      const { id, sets } = await loggedPast();
      // Days later, long after the two-hour edit window closed.
      clock = new Date('2026-09-06T10:00:00.000Z');
      await sessions.setPastTime(id, evening(), 56);

      const end = new Date(evening().getTime() + 56 * 60_000).toISOString();
      const session = await sessions.byId(id);
      expect(session?.startedAt.toISOString()).toBe(evening().toISOString());
      expect(session?.endedAt?.toISOString()).toBe(end);
      const [warmup, first, second, skipped] = await Promise.all(sets.map((s) => rawSet(s)));
      expect(first?.completed_at).toBe(evening().toISOString());
      expect(second?.completed_at).toBe(end);
      expect(warmup?.completed_at).toBe(first?.completed_at);
      // A set never done stays not done: the server's CHECK pairs the two.
      expect(skipped?.completed_at).toBeNull();
      expect(skipped?.is_completed).toBe(0);
    });

    it('can be corrected, and keeps the day it was logged on', async () => {
      const { id } = await loggedPast();
      await sessions.setPastTime(id, evening(), 56);
      const morning = new Date(evening());
      morning.setHours(7, 0, 0, 0);
      await sessions.setPastTime(id, morning, 40);
      expect((await sessions.byId(id))?.startedAt.toISOString()).toBe(morning.toISOString());

      const nextDay = new Date(evening());
      nextDay.setDate(nextDay.getDate() + 1);
      await expect(sessions.setPastTime(id, nextDay, 40)).rejects.toThrow(/day/);
    });

    it('refuses a live workout, an open one, and an impossible length', async () => {
      const { id } = await loggedPast();
      await expect(sessions.setPastTime(id, evening(), 0)).rejects.toThrow(/minutes/);
      await expect(sessions.setPastTime(id, evening(), 601)).rejects.toThrow(/minutes/);

      const open = await sessions.start({ source: 'past', startedAt: THURSDAY_NOON });
      await expect(sessions.setPastTime(open.id, evening(), 30)).rejects.toThrow(/finished/);
      await sessions.finish(open.id);

      const live = await sessions.start();
      await sessions.finish(live.id);
      await expect(sessions.setPastTime(live.id, clock, 30)).rejects.toThrow(/afterwards/);
    });
  });

  it('leaves a live workout’s clocks alone', async () => {
    const session = await sessions.start();
    const entry = await sessions.addExercise(session.id, 'bench');
    const set = await sessions.addSet(entry.id, template());
    clock = new Date('2026-09-06T10:30:00.000Z');
    await sessions.completeSet(set.id);
    expect((await rawSet(set.id)).completed_at).toBe('2026-09-06T10:30:00.000Z');
  });
});

describe('lastPerformance', () => {
  async function loggedSession(when: string, sets: readonly SetTemplate[]): Promise<string> {
    clock = new Date(when);
    const session = await sessions.start();
    const exercise = await sessions.addExercise(session.id, 'squat');
    for (const set of sets) {
      const added = await sessions.addSet(exercise.id, set);
      await sessions.completeSet(added.id);
    }
    await sessions.finish(session.id);
    return session.id;
  }

  it('is empty for an exercise never done', async () => {
    expect(await sessions.lastPerformance('squat')).toEqual([]);
  });

  it('returns the sets from the most recent session, not the first', async () => {
    await loggedSession('2026-09-01T10:00:00.000Z', [template({ weightKg: 80 })]);
    await loggedSession('2026-09-05T10:00:00.000Z', [template({ weightKg: 100 })]);

    expect((await sessions.lastPerformance('squat')).map((s) => s.weightKg)).toEqual([100]);
  });

  it('ignores sets that were planned and never done', async () => {
    clock = new Date('2026-09-01T10:00:00.000Z');
    const session = await sessions.start();
    const exercise = await sessions.addExercise(session.id, 'squat');
    const done = await sessions.addSet(exercise.id, template({ weightKg: 80 }));
    await sessions.completeSet(done.id);
    await sessions.addSet(exercise.id, template({ weightKg: 90 }));
    await sessions.finish(session.id);

    expect((await sessions.lastPerformance('squat')).map((s) => s.weightKg)).toEqual([80]);
  });

  it('skips a session where nothing was completed at all', async () => {
    await loggedSession('2026-09-01T10:00:00.000Z', [template({ weightKg: 80 })]);

    clock = new Date('2026-09-05T10:00:00.000Z');
    const abandoned = await sessions.start();
    const exercise = await sessions.addExercise(abandoned.id, 'squat');
    await sessions.addSet(exercise.id, template({ weightKg: 200 }));
    await sessions.finish(abandoned.id);

    expect((await sessions.lastPerformance('squat')).map((s) => s.weightKg)).toEqual([80]);
  });

  /**
   * Without this, opening an exercise you are part-way through returns today's
   * own sets as "last time", and the prefill compares the lifter to themselves
   * ten seconds ago.
   */
  it('excludes the session in progress when asked to', async () => {
    await loggedSession('2026-09-01T10:00:00.000Z', [template({ weightKg: 80 })]);

    clock = new Date('2026-09-06T10:00:00.000Z');
    const today = await sessions.start();
    const exercise = await sessions.addExercise(today.id, 'squat');
    const set = await sessions.addSet(exercise.id, template({ weightKg: 95 }));
    await sessions.completeSet(set.id);

    expect((await sessions.lastPerformance('squat', today.id)).map((s) => s.weightKg)).toEqual([
      80,
    ]);
    expect((await sessions.lastPerformance('squat')).map((s) => s.weightKg)).toEqual([95]);
  });

  it('carries the load type through, so a pull-up prefills as a pull-up', async () => {
    await loggedSession('2026-09-01T10:00:00.000Z', [
      template({ loadType: 'bodyweight_plus', weightKg: 10, reps: 6 }),
    ]);

    const previous = await sessions.lastPerformance('squat');
    expect(previous[0]?.loadType).toBe('bodyweight_plus');
    expect(previous[0]?.weightKg).toBe(10);
  });

  it('does not return another exercise’s history', async () => {
    await loggedSession('2026-09-01T10:00:00.000Z', [template({ weightKg: 80 })]);
    expect(await sessions.lastPerformance('bench')).toEqual([]);
  });
});

describe('when nobody is signed in', () => {
  it('refuses to write rather than writing an ownerless row', async () => {
    const anonymous = new SessionRepository(db, { userId: '' });
    await expect(anonymous.start()).rejects.toThrow(/signed-in user/);
  });
});

describe('supersets', () => {
  it('adds the picked exercises together, sharing one superset', async () => {
    const session = await sessions.start();
    await sessions.addExercise(session.id, 'squat');
    const added = await sessions.addExercises(session.id, ['curl', 'pushdown'], {
      superset: true,
    });

    const listed = await sessions.exercisesFor(session.id);
    expect(listed.map((entry) => entry.exerciseId)).toEqual(['squat', 'curl', 'pushdown']);
    expect(listed[0]?.supersetId).toBeNull();
    expect(added[0]?.supersetId).not.toBeNull();
    expect(listed[1]?.supersetId).toBe(added[0]?.supersetId);
    expect(listed[2]?.supersetId).toBe(added[0]?.supersetId);
  });

  /** One exercise is not a superset; it goes in as an ordinary one. */
  it('adds a single exercise as an ordinary one, switch or no switch', async () => {
    const session = await sessions.start();
    const [only] = await sessions.addExercises(session.id, ['curl'], { superset: true });
    expect(only?.supersetId).toBeNull();
    expect(await sessions.addExercises(session.id, [])).toEqual([]);
  });

  it('ungroups without touching the sets', async () => {
    const session = await sessions.start();
    const [curl, pushdown] = await sessions.addExercises(session.id, ['curl', 'pushdown'], {
      superset: true,
    });
    if (curl === undefined || pushdown === undefined || curl.supersetId === null) {
      throw new Error('setup');
    }
    await sessions.addSet(curl.id, template());

    await sessions.ungroup(session.id, curl.supersetId);
    const listed = await sessions.exercisesFor(session.id);
    expect(listed.map((entry) => entry.supersetId)).toEqual([null, null]);
    expect(await sessions.setsFor(curl.id)).toHaveLength(1);
  });

  /** Undo puts it back in its pair, which is what makes it an undo. */
  it('restores a removed exercise into its superset', async () => {
    const session = await sessions.start();
    const [curl] = await sessions.addExercises(session.id, ['curl', 'pushdown'], {
      superset: true,
    });
    if (curl === undefined) throw new Error('setup');
    const removed = await sessions.removeExercise(curl.id);
    if (removed === null) throw new Error('setup');
    await sessions.restoreExercise(removed);
    const listed = await sessions.exercisesFor(session.id);
    expect(listed[0]?.supersetId).toBe(curl.supersetId);
  });
});

describe('drop sets', () => {
  it('puts a drop directly under its set, ahead of the sets waiting below', async () => {
    const session = await sessions.start();
    const entry = await sessions.addExercise(session.id, 'bench');
    const first = await sessions.addSet(entry.id, template());
    const second = await sessions.addSet(entry.id, template());

    const drop = await sessions.insertSetAfter(
      entry.id,
      first.id,
      template({ weightKg: 80, setType: 'dropset' }),
    );
    const again = await sessions.insertSetAfter(
      entry.id,
      drop?.id ?? '',
      template({ weightKg: 65, setType: 'dropset' }),
    );

    const listed = await sessions.setsFor(entry.id);
    expect(listed.map((set) => set.id)).toEqual([first.id, drop?.id, again?.id, second.id]);
    expect(listed[1]).toMatchObject({ setType: 'dropset', weightKg: 80, isCompleted: false });
    expect(await rawSet(drop?.id ?? '')).toMatchObject({ completed_at: null, is_completed: 0 });
  });

  it('appends when the set it comes off is the last one', async () => {
    const session = await sessions.start();
    const entry = await sessions.addExercise(session.id, 'bench');
    const only = await sessions.addSet(entry.id, template());
    const drop = await sessions.insertSetAfter(entry.id, only.id, template({ setType: 'dropset' }));
    expect((await sessions.setsFor(entry.id)).map((set) => set.id)).toEqual([only.id, drop?.id]);
    expect(await sessions.insertSetAfter(entry.id, 'nowhere', template())).toBeNull();
  });

  it('removes a set with its drops, and puts them all back in place', async () => {
    const session = await sessions.start();
    const entry = await sessions.addExercise(session.id, 'bench');
    const top = await sessions.addSet(entry.id, template());
    const drop = await sessions.insertSetAfter(entry.id, top.id, template({ setType: 'dropset' }));
    const next = await sessions.addSet(entry.id, template());
    await sessions.completeSet(top.id);

    const removed = await sessions.removeSets([top.id, drop?.id ?? '', 'nowhere']);
    expect(removed).toHaveLength(2);
    expect((await sessions.setsFor(entry.id)).map((set) => set.id)).toEqual([next.id]);

    await sessions.restoreSets(removed);
    const listed = await sessions.setsFor(entry.id);
    expect(listed.map((set) => set.id)).toEqual([top.id, drop?.id, next.id]);
    expect(listed[0]?.isCompleted).toBe(true);
  });
});

describe('workout batch read', () => {
  it('returns all owned sets in exercise/set order and isolates other users', async () => {
    const session = await sessions.start();
    const first = await sessions.addExercise(session.id, 'bench');
    const second = await sessions.addExercise(session.id, 'squat');
    const a = await sessions.addSet(first.id, template());
    const b = await sessions.addSet(second.id, template());
    await sessions.completeSet(a.id);
    expect((await sessions.setsForSession(session.id)).map((s) => [s.id, s.isCompleted])).toEqual([
      [a.id, true],
      [b.id, false],
    ]);
    const stranger = new SessionRepository(db, { ...context(), userId: 'other' });
    expect(await stranger.setsForSession(session.id)).toEqual([]);
    expect(await sessions.setsForSession('missing')).toEqual([]);
  });
});
