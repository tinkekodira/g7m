/**
 * Workouts: starting one, filling it with exercises, logging sets into it.
 *
 * The first repository in this codebase that writes, and the rules are
 * different from reading because of where a mistake surfaces. SQLite enforces
 * none of the CHECK constraints Postgres does, so a malformed row is accepted
 * happily on the device and rejected **on upload, permanently** — the queue
 * classifies a 23xxx as a discard (`upload-outcome.ts`), which means the row is
 * dropped server-side and left sitting on the phone with nothing to explain it.
 *
 * There are five such constraints on these three tables, and every one of them
 * is enforced here as well:
 *
 *   · `is_completed = (completed_at is not null)` — the pair must move together
 *   · `load_type <> 'bodyweight' or weight_kg = 0`
 *   · `(source = 'routine') = (routine_id is not null)`
 *   · `ended_at is null or ended_at >= started_at`
 *   · `length(order_key) > 0`
 *
 * Everything multi-row runs in a transaction, and not only for atomicity:
 * PowerSync stamps everything written inside one transaction with the same
 * `transactionId`, so a session and its first exercise travel up together
 * rather than arriving split either side of a lost connection.
 */
import {
  EMPTY_BOUT,
  MAX_PAST_WORKOUT_MINUTES,
  canEditWorkout,
  pastWorkoutStamps,
  validPastWorkoutMinutes,
  clampSetReps,
  clampSetWeightKg,
  initialOrderKeys,
  isTopSet,
  orderKeyBetween,
  orderKeysBetween,
  type Bout,
  type LoadType,
  type SetTemplate,
  type SetType,
} from '@g7m/core';
import {
  resolveContext,
  toTimestamp,
  type RepositoryContext,
  type SqlValue,
  type WritableDatabase,
} from './database.js';
import { GymRepository } from './gyms.js';
import { gymScopeSql } from './gym-scope.js';
import { instant } from './instants.js';
import {
  readBoolean,
  readDate,
  readEnum,
  readNumber,
  readOptionalNumber,
  readOptionalString,
  readRequiredDate,
  readString,
  writeBoolean,
  type RawRow,
} from './rows.js';

/**
 * Where a session came from.
 *
 * `past` is a workout logged after it happened, from the calendar — started on
 * its own day, and with nothing live about it: no clock, no rest timer, and
 * sets that are stamped on that day rather than at the moment of typing. See
 * ADR-0061 and the migration that allows it.
 */
export const SESSION_SOURCES = ['manual', 'generated', 'routine', 'past'] as const;
export type SessionSource = (typeof SESSION_SOURCES)[number];

const SET_TYPE_VALUES = ['warmup', 'working', 'dropset', 'failure', 'amrap'] as const;
const LOAD_TYPE_VALUES = ['external', 'bodyweight', 'bodyweight_plus', 'assisted'] as const;

export interface WorkoutSession {
  readonly id: string;
  readonly userId: string;
  readonly name: string | null;
  readonly startedAt: Date;
  /** Null while the workout is in progress. */
  readonly endedAt: Date | null;
  readonly notes: string | null;
  readonly source: SessionSource;
  readonly routineId: string | null;
  /** Snapshot, so a pull-up logged at 80 kg stays an 80 kg pull-up. */
  readonly bodyweightKg: number | null;
  /** Where it happened. Null for anybody with one gym. ADR-0178. */
  readonly gymId: string | null;
}

export interface SessionExercise {
  readonly id: string;
  readonly sessionId: string;
  readonly exerciseId: string;
  readonly orderKey: string;
  readonly notes: string | null;
  /**
   * Shared by the exercises done as one superset, null for straight sets.
   * Which ones are grouped is worked out from this and the order
   * (`workoutUnits` in core), so a group whose partner is gone reads as an
   * ordinary exercise without anybody having to tidy it up. ADR-0112.
   */
  readonly supersetId: string | null;
}

export interface SessionSet {
  readonly id: string;
  readonly sessionExerciseId: string;
  readonly orderKey: string;
  readonly setType: SetType;
  readonly loadType: LoadType;
  readonly weightKg: number;
  readonly reps: number;
  readonly rpe: number | null;
  readonly isCompleted: boolean;
  readonly completedAt: Date | null;
  /**
   * A cardio bout's numbers, all null on a strength set. A bout is a set whose
   * exercise has a `cardioKind`; its weight and reps stay at zero, which is
   * what keeps it out of volume, records and the 1RM. ADR-0069.
   */
  readonly bout: Bout;
}

export interface StartSessionInput {
  readonly name?: string | null;
  readonly source?: SessionSource;
  readonly routineId?: string | null;
  /** From the profile, at the moment the workout begins. */
  readonly bodyweightKg?: number | null;
  /**
   * When it started, for a workout logged afterwards. Now, when omitted.
   *
   * Never in the future: a workout that has not happened cannot be logged, and
   * one dated ahead would sit at the top of every list until its day came.
   */
  readonly startedAt?: Date;
  /**
   * Where it happens. ADR-0178.
   *
   * Omitted means "wherever they usually train": the last gym used, for
   * somebody who has said they train at more than one, and none otherwise.
   * Every way of starting a workout gets that for free, and only the start
   * dialog, which asks, passes one. Null means no gym.
   */
  readonly gymId?: string | null;
}

/**
 * A deleted set, and everything needed to put it back.
 *
 * Undo without a soft-delete column. A tombstone would have to be filtered out
 * of every query that touches `session_sets` — volume, records, the prefill,
 * the review, the generator — and one missed filter is a set that silently
 * counts twice forever. Holding the row in memory for the few seconds an undo
 * is on screen costs nothing and cannot leak into a query.
 *
 * `createdAt` is carried separately because `SessionSet` does not expose it and
 * should not: nothing reads it except the ordering this restores.
 */
export interface RemovedSet {
  readonly set: SessionSet;
  readonly createdAt: Date;
}

/** A deleted exercise and every set that went with it. */
export interface RemovedExercise {
  readonly exercise: SessionExercise;
  readonly createdAt: Date;
  readonly sets: readonly RemovedSet[];
}

/** What a caller may change about a logged set. Omitted means unchanged. */
export interface SetChanges {
  readonly setType?: SetType;
  readonly loadType?: LoadType;
  readonly weightKg?: number;
  readonly reps?: number;
  readonly rpe?: number | null;
  /** Merged into the bout: a field left out keeps its value, a null clears it. */
  readonly bout?: Partial<Bout>;
}

function toSession(row: RawRow): WorkoutSession {
  return {
    id: readString(row, 'id', ''),
    userId: readString(row, 'user_id', ''),
    name: readOptionalString(row, 'name'),
    // A session with no start is not a session. The epoch is a visibly wrong
    // date rather than an invalid one, which is easier to notice and to fix.
    startedAt: readRequiredDate(row, 'started_at', new Date(0)),
    endedAt: readDate(row, 'ended_at'),
    notes: readOptionalString(row, 'notes'),
    source: readEnum(row, 'source', SESSION_SOURCES, 'manual'),
    routineId: readOptionalString(row, 'routine_id'),
    bodyweightKg: readOptionalNumber(row, 'bodyweight_kg'),
    gymId: readOptionalString(row, 'gym_id'),
  };
}

function toSessionExercise(row: RawRow): SessionExercise {
  return {
    id: readString(row, 'id', ''),
    sessionId: readString(row, 'session_id', ''),
    exerciseId: readString(row, 'exercise_id', ''),
    orderKey: readString(row, 'order_key', ''),
    notes: readOptionalString(row, 'notes'),
    supersetId: readOptionalString(row, 'superset_id'),
  };
}

function toSessionSet(row: RawRow): SessionSet {
  return {
    id: readString(row, 'id', ''),
    sessionExerciseId: readString(row, 'session_exercise_id', ''),
    orderKey: readString(row, 'order_key', ''),
    setType: readEnum(row, 'set_type', SET_TYPE_VALUES, 'working'),
    // The default is the dangerous one to get wrong: a row that lost its load
    // type should read as an external lift, because guessing `bodyweight`
    // would silently credit the lifter's whole mass to a dumbbell curl.
    loadType: readEnum(row, 'load_type', LOAD_TYPE_VALUES, 'external'),
    weightKg: readNumber(row, 'weight_kg', 0),
    reps: readNumber(row, 'reps', 0),
    rpe: readOptionalNumber(row, 'rpe'),
    isCompleted: readBoolean(row, 'is_completed'),
    completedAt: readDate(row, 'completed_at'),
    bout: readBout(row),
  };
}

/** A row's bout columns, cleaned the way every bout is. Shared with history. */
export function readBout(row: RawRow): Bout {
  return cleanBout({
    durationSeconds: readOptionalNumber(row, 'duration_seconds'),
    distanceM: readOptionalNumber(row, 'distance_m'),
    speedKmh: readOptionalNumber(row, 'speed_kmh'),
    inclinePercent: readOptionalNumber(row, 'incline_percent'),
    resistanceLevel: readOptionalNumber(row, 'resistance_level'),
    avgWatts: readOptionalNumber(row, 'avg_watts'),
    floors: readOptionalNumber(row, 'floors'),
    caloriesKcal: readOptionalNumber(row, 'calories_kcal'),
  });
}

export class SessionRepository {
  constructor(
    private readonly db: WritableDatabase,
    private readonly context: RepositoryContext,
  ) {}

  /**
   * The workout in progress, if there is one.
   *
   * "In progress" is `ended_at is null`. Ordered by start descending and
   * limited to one because nothing stops two unfinished sessions existing —
   * an app killed mid-workout on one device and reopened on another produces
   * exactly that, and the newest is the one the lifter is standing in.
   */
  async active(): Promise<WorkoutSession | null> {
    const { userId } = resolveContext(this.context);
    const row = await this.db.getOptional<RawRow>(
      `SELECT * FROM workout_sessions
        WHERE user_id = ? AND ended_at IS NULL
        ORDER BY ${instant('started_at')} DESC, id DESC
        LIMIT 1`,
      [userId],
    );
    return row === null ? null : toSession(row);
  }

  async byId(id: string): Promise<WorkoutSession | null> {
    const { userId } = resolveContext(this.context);
    const row = await this.db.getOptional<RawRow>(
      'SELECT * FROM workout_sessions WHERE id = ? AND user_id = ?',
      [id, userId],
    );
    return row === null ? null : toSession(row);
  }

  /** Local correction policy: checked again on every mutation, including picker/undo. */
  async assertEditable(sessionId: string): Promise<void> {
    const session = await this.byId(sessionId);
    if (session === null) throw new Error(`No session ${sessionId} on this device.`);
    const { now } = resolveContext(this.context);
    if (session.endedAt !== null && !canEditWorkout(session.endedAt, now())) {
      throw new Error('This workout can only be edited for 24 hours after completion.');
    }
  }

  private async assertExerciseEditable(sessionExerciseId: string): Promise<void> {
    const { userId } = resolveContext(this.context);
    const row = await this.db.getOptional<RawRow>(
      'SELECT session_id FROM session_exercises WHERE id = ? AND user_id = ?',
      [sessionExerciseId, userId],
    );
    if (row === null) throw new Error(`No exercise ${sessionExerciseId} on this device.`);
    await this.assertEditable(readString(row, 'session_id', ''));
  }

  private async assertSetEditable(setId: string): Promise<void> {
    const set = await this.setById(setId);
    if (set === null) throw new Error(`No set ${setId} on this device.`);
    await this.assertExerciseEditable(set.sessionExerciseId);
  }

  /** Finished workouts, newest first. The history screen's list. */
  async recent(limit = 30): Promise<WorkoutSession[]> {
    const { userId } = resolveContext(this.context);
    const rows = await this.db.getAll<RawRow>(
      `SELECT * FROM workout_sessions
        WHERE user_id = ? AND ended_at IS NOT NULL
        ORDER BY ${instant('started_at')} DESC, id DESC
        LIMIT ?`,
      [userId, Math.max(1, Math.trunc(limit))],
    );
    return rows.map(toSession);
  }

  /**
   * Begin a workout.
   *
   * `bodyweightKg` is snapshotted rather than referenced. A pull-up logged at
   * 80 kg is still an 80 kg pull-up after the lifter drops to 75, and deriving
   * it from the profile later would rewrite every past total each time somebody
   * weighed themselves.
   */
  async start(input: StartSessionInput = {}): Promise<WorkoutSession> {
    const { userId, newId, now } = resolveContext(this.context);
    const id = newId();
    const created = now();
    const at = toTimestamp(created);
    const startedAt =
      input.startedAt === undefined || !(input.startedAt < created)
        ? at
        : toTimestamp(input.startedAt);

    // `(source = 'routine') = (routine_id is not null)` is a CHECK. A session
    // claiming to come from a routine it cannot name, or naming one while
    // calling itself manual, is refused on upload and lost.
    const routineId = input.routineId ?? null;
    const source: SessionSource = input.source ?? (routineId === null ? 'manual' : 'routine');
    if ((source === 'routine') !== (routineId !== null)) {
      throw new Error(
        `A session with source "${source}" ${routineId === null ? 'needs' : 'must not have'} a routine id.`,
      );
    }

    await this.db.execute(
      `INSERT INTO workout_sessions
         (id, user_id, name, started_at, ended_at, notes, source, routine_id,
          generation_metadata, bodyweight_kg, gym_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, NULL, NULL, ?, ?, NULL, ?, ?, ?, ?)`,
      [
        id,
        userId,
        emptyToNull(input.name ?? null),
        startedAt,
        source,
        routineId,
        positiveOrNull(input.bodyweightKg ?? null),
        input.gymId === undefined ? await this.usualGym() : emptyToNull(input.gymId),
        at,
        at,
      ],
    );

    const started = await this.byId(id);
    if (started === null) throw new Error('The session was written but could not be read back.');
    return started;
  }

  /**
   * End a workout.
   *
   * Clamped to at or after the start, because `ended_at >= started_at` is a
   * CHECK and a device clock that stepped backwards mid-session would
   * otherwise produce a row the server refuses for ever.
   */
  async finish(
    sessionId: string,
    options: {
      /**
       * When it actually ended, for a workout nobody tapped Finish on.
       *
       * The app closes an abandoned session at its last ticked set rather than
       * at the moment it noticed (ADR-0077), so an hour of a phone on a bench
       * does not become an hour of training. Clamped to the start, like the
       * clock is, because the CHECK in Postgres refuses anything earlier.
       */
      readonly endedAt?: Date;
    } = {},
  ): Promise<void> {
    const { userId, now } = resolveContext(this.context);
    const session = await this.byId(sessionId);
    if (session === null) throw new Error(`No session ${sessionId} on this device.`);
    if (session.endedAt !== null) return;

    // A past workout ends on the day it happened, not days later when its
    // logging is finished: an end date is a claim about the workout.
    const asked = options.endedAt ?? now();
    const endedAt =
      session.source === 'past'
        ? session.startedAt
        : new Date(Math.max(asked.getTime(), session.startedAt.getTime()));
    const at = toTimestamp(endedAt);
    await this.db.execute(
      'UPDATE workout_sessions SET ended_at = ?, updated_at = ? WHERE id = ? AND user_id = ?',
      [at, toTimestamp(now()), sessionId, userId],
    );
  }

  /**
   * When a workout logged afterwards happened, and how long it took.
   *
   * Only for a finished `past` workout, and allowed after the two-hour edit
   * window: that window guards what was lifted, and a past workout's window
   * closed on the day it happened, before anyone could say what time it was.
   * The day stays the day it was logged on. The completed sets are re-stamped
   * across the window (`pastWorkoutStamps`), which is how every duration
   * reader, here and on the server, learns the length without a new column.
   */
  async setPastTime(sessionId: string, startedAt: Date, minutes: number): Promise<void> {
    const { userId, now } = resolveContext(this.context);
    const session = await this.byId(sessionId);
    if (session === null) throw new Error(`No session ${sessionId} on this device.`);
    if (session.source !== 'past' || session.endedAt === null) {
      throw new Error('Only a finished workout logged afterwards takes a time.');
    }
    if (!validPastWorkoutMinutes(minutes)) {
      throw new Error(`A workout takes 1 to ${String(MAX_PAST_WORKOUT_MINUTES)} minutes.`);
    }
    const before = session.startedAt;
    if (
      Number.isNaN(startedAt.getTime()) ||
      startedAt.getFullYear() !== before.getFullYear() ||
      startedAt.getMonth() !== before.getMonth() ||
      startedAt.getDate() !== before.getDate()
    ) {
      throw new Error('A past workout keeps the day it was logged on.');
    }

    const rows = await this.db.getAll<RawRow>(
      `SELECT ss.id, ss.set_type, ss.duration_seconds
         FROM session_sets ss
         JOIN session_exercises se ON se.id = ss.session_exercise_id
        WHERE se.session_id = ? AND ss.user_id = ? AND ss.is_completed = 1
        ORDER BY se.order_key ASC, ss.order_key ASC`,
      [sessionId, userId],
    );
    const stamps = pastWorkoutStamps(
      rows.map((row) => ({
        setType: readString(row, 'set_type', 'working'),
        durationSeconds: readOptionalNumber(row, 'duration_seconds'),
      })),
      startedAt,
      minutes,
    );
    const at = toTimestamp(now());
    await this.db.writeTransaction(async (tx) => {
      await tx.execute(
        `UPDATE workout_sessions SET started_at = ?, ended_at = ?, updated_at = ?
          WHERE id = ? AND user_id = ?`,
        [
          toTimestamp(startedAt),
          toTimestamp(new Date(startedAt.getTime() + minutes * 60_000)),
          at,
          sessionId,
          userId,
        ],
      );
      for (const [index, row] of rows.entries()) {
        const stamp = stamps[index];
        if (stamp === undefined) continue;
        await tx.execute(
          'UPDATE session_sets SET completed_at = ?, updated_at = ? WHERE id = ? AND user_id = ?',
          [toTimestamp(stamp), at, readString(row, 'id', ''), userId],
        );
      }
    });
  }

  /**
   * Record what the lifter weighs, for this workout.
   *
   * Needed mid-session as well as at the start: the app only asks once a
   * bodyweight exercise is actually logged, so the snapshot is often written
   * after the workout has begun. Every set in it is then measurable, including
   * the ones already done.
   */
  async setBodyweight(sessionId: string, bodyweightKg: number | null): Promise<void> {
    await this.assertEditable(sessionId);
    const { userId, now } = resolveContext(this.context);
    await this.db.execute(
      'UPDATE workout_sessions SET bodyweight_kg = ?, updated_at = ? WHERE id = ? AND user_id = ?',
      [positiveOrNull(bodyweightKg), toTimestamp(now()), sessionId, userId],
    );
  }

  /** The gym a workout started without one is at. See `StartSessionInput.gymId`. */
  private async usualGym(): Promise<string | null> {
    const { userId } = resolveContext(this.context);
    const profile = await this.db.getOptional<RawRow>(
      'SELECT multiple_gyms FROM profiles WHERE user_id = ?',
      [userId],
    );
    if (profile === null || !readBoolean(profile, 'multiple_gyms')) return null;
    return new GymRepository(this.db, this.context).lastUsed();
  }

  /**
   * Say which gym a workout was at, or that it was at none.
   *
   * For the lifter who started at the wrong one. Under the same correction
   * window as every other edit, because which gym it was decides which
   * history a machine lift is compared with.
   */
  async setGym(sessionId: string, gymId: string | null): Promise<void> {
    await this.assertEditable(sessionId);
    const { userId, now } = resolveContext(this.context);
    await this.db.execute(
      'UPDATE workout_sessions SET gym_id = ?, updated_at = ? WHERE id = ? AND user_id = ?',
      [emptyToNull(gymId), toTimestamp(now()), sessionId, userId],
    );
  }

  /** Abandon a workout and everything in it. */
  async discard(sessionId: string): Promise<void> {
    const { userId } = resolveContext(this.context);
    // Explicit rather than relying on the cascade: the foreign keys exist in
    // Postgres, and SQLite has `PRAGMA foreign_keys` off, so the children would
    // be orphaned locally and only vanish after a full re-sync.
    await this.db.writeTransaction(async (tx) => {
      await tx.execute(
        `DELETE FROM session_sets
          WHERE user_id = ?
            AND session_exercise_id IN (SELECT id FROM session_exercises WHERE session_id = ?)`,
        [userId, sessionId],
      );
      await tx.execute('DELETE FROM session_exercises WHERE session_id = ? AND user_id = ?', [
        sessionId,
        userId,
      ]);
      await tx.execute('DELETE FROM workout_sessions WHERE id = ? AND user_id = ?', [
        sessionId,
        userId,
      ]);
    });
  }

  async exercisesFor(sessionId: string): Promise<SessionExercise[]> {
    const { userId } = resolveContext(this.context);
    const rows = await this.db.getAll<RawRow>(
      `SELECT * FROM session_exercises
        WHERE session_id = ? AND user_id = ?
        ORDER BY order_key ASC, id ASC`,
      [sessionId, userId],
    );
    return rows.map(toSessionExercise);
  }

  /** Add an exercise to the end of a workout. */
  async addExercise(sessionId: string, exerciseId: string): Promise<SessionExercise> {
    const [entry] = await this.addExercises(sessionId, [exerciseId]);
    if (entry === undefined) throw new Error('No exercise was added.');
    return entry;
  }

  /**
   * Add exercises to the end of a workout, in the order given.
   *
   * With `superset`, they share one new superset id: the picker's "Superset"
   * switch, a routine's superset started, a friend's copied, the coach's pair.
   * Only two or more make a superset — one exercise on its own is added as an
   * ordinary one rather than as a group nobody could see.
   *
   * One transaction, so the group arrives on the server whole: half a
   * superset uploaded either side of a lost connection would read, on another
   * phone, as one ordinary exercise and then, a moment later, as a pair.
   */
  async addExercises(
    sessionId: string,
    exerciseIds: readonly string[],
    options: { readonly superset?: boolean } = {},
  ): Promise<SessionExercise[]> {
    await this.assertEditable(sessionId);
    if (exerciseIds.length === 0) return [];
    const { userId, newId, now } = resolveContext(this.context);
    const existing = await this.exercisesFor(sessionId);
    const keys = orderKeysBetween(existing.at(-1)?.orderKey ?? null, null, exerciseIds.length);
    const supersetId = options.superset === true && exerciseIds.length >= 2 ? newId() : null;

    const at = toTimestamp(now());
    const written: SessionExercise[] = exerciseIds.map((exerciseId, index) => ({
      id: newId(),
      sessionId,
      exerciseId,
      orderKey: keys[index] ?? 'a0',
      notes: null,
      supersetId,
    }));

    await this.db.writeTransaction(async (tx) => {
      for (const entry of written) {
        await tx.execute(
          `INSERT INTO session_exercises
             (id, user_id, session_id, exercise_id, order_key, notes, superset_id,
              created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, NULL, ?, ?, ?)`,
          [entry.id, userId, sessionId, entry.exerciseId, entry.orderKey, supersetId, at, at],
        );
      }
    });

    return written;
  }

  /**
   * Split a superset back into ordinary exercises. Their sets are untouched;
   * only the grouping goes.
   */
  async ungroup(sessionId: string, supersetId: string): Promise<void> {
    await this.assertEditable(sessionId);
    const { userId, now } = resolveContext(this.context);
    await this.db.execute(
      `UPDATE session_exercises SET superset_id = NULL, updated_at = ?
        WHERE session_id = ? AND superset_id = ? AND user_id = ?`,
      [toTimestamp(now()), sessionId, supersetId, userId],
    );
  }

  /**
   * Remove an exercise and every set logged under it.
   *
   * Returns what was deleted, so the caller can offer an undo. Null means
   * there was nothing there — a second tap on a button that had already
   * fired, which should not then restore a phantom.
   */
  async removeExercise(sessionExerciseId: string): Promise<RemovedExercise | null> {
    const { userId } = resolveContext(this.context);

    const [exerciseRow, setRows] = await Promise.all([
      this.db.getOptional<RawRow>('SELECT * FROM session_exercises WHERE id = ? AND user_id = ?', [
        sessionExerciseId,
        userId,
      ]),
      this.db.getAll<RawRow>(
        `SELECT * FROM session_sets
          WHERE session_exercise_id = ? AND user_id = ?
          ORDER BY order_key ASC, id ASC`,
        [sessionExerciseId, userId],
      ),
    ]);
    if (exerciseRow === null) return null;
    await this.assertEditable(readString(exerciseRow, 'session_id', ''));

    await this.db.writeTransaction(async (tx) => {
      await tx.execute('DELETE FROM session_sets WHERE session_exercise_id = ? AND user_id = ?', [
        sessionExerciseId,
        userId,
      ]);
      await tx.execute('DELETE FROM session_exercises WHERE id = ? AND user_id = ?', [
        sessionExerciseId,
        userId,
      ]);
    });

    return {
      exercise: toSessionExercise(exerciseRow),
      createdAt: readRequiredDate(exerciseRow, 'created_at', new Date(0)),
      sets: setRows.map(toRemovedSet),
    };
  }

  /**
   * Put back an exercise and its sets, exactly as they were.
   *
   * Same ids and same order keys, so the exercise reappears where it was in
   * the list rather than at the end — which is the difference between an undo
   * and a re-add. One transaction, because a restored exercise with none of
   * its sets is a worse state than the deletion was.
   */
  async restoreExercise(removed: RemovedExercise): Promise<void> {
    await this.assertEditable(removed.exercise.sessionId);
    const { userId, now } = resolveContext(this.context);
    const at = toTimestamp(now());

    await this.db.writeTransaction(async (tx) => {
      await tx.execute(
        `INSERT INTO session_exercises
           (id, user_id, session_id, exercise_id, order_key, notes, superset_id,
            created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          removed.exercise.id,
          userId,
          removed.exercise.sessionId,
          removed.exercise.exerciseId,
          removed.exercise.orderKey,
          removed.exercise.notes,
          // Back in its superset, which is what makes this an undo: the pair
          // it was taken out of reads as a pair again.
          removed.exercise.supersetId,
          toTimestamp(removed.createdAt),
          at,
        ],
      );
      for (const set of removed.sets) {
        await tx.execute(INSERT_SET, setValues(set, userId, at));
      }
    });
  }

  /** All rows of one owned workout, ordered for recap and picker batch reads. */
  async setsForSession(sessionId: string): Promise<SessionSet[]> {
    const { userId } = resolveContext(this.context);
    const rows = await this.db.getAll<RawRow>(
      `SELECT ss.* FROM session_sets ss
         JOIN session_exercises se ON se.id = ss.session_exercise_id
         JOIN workout_sessions ws ON ws.id = se.session_id
        WHERE ws.id = ? AND ws.user_id = ? AND ss.user_id = ?
        ORDER BY se.order_key ASC, ss.order_key ASC, ss.id ASC`,
      [sessionId, userId, userId],
    );
    return rows.map(toSessionSet);
  }

  async setsFor(sessionExerciseId: string): Promise<SessionSet[]> {
    const { userId } = resolveContext(this.context);
    const rows = await this.db.getAll<RawRow>(
      `SELECT * FROM session_sets
        WHERE session_exercise_id = ? AND user_id = ?
        ORDER BY order_key ASC, id ASC`,
      [sessionExerciseId, userId],
    );
    return rows.map(toSessionSet);
  }

  /**
   * Add a set, not yet done.
   *
   * The row exists before the lifter performs it — that is what makes the
   * logger a checklist rather than a form — so it is written with
   * `is_completed = 0` and no `completed_at`, which is the only combination
   * the paired CHECK allows for an unfinished set.
   */
  async addSet(
    sessionExerciseId: string,
    template: SetTemplate & { readonly bout?: Partial<Bout> },
  ): Promise<SessionSet> {
    await this.assertExerciseEditable(sessionExerciseId);
    const { userId, newId, now } = resolveContext(this.context);
    const existing = await this.setsFor(sessionExerciseId);
    const last = existing.at(-1);
    const orderKey =
      last === undefined ? (initialOrderKeys(1)[0] ?? 'a0') : orderKeyBetween(last.orderKey, null);

    const at = toTimestamp(now());
    const set: SessionSet = {
      id: newId(),
      sessionExerciseId,
      orderKey,
      setType: template.setType,
      loadType: template.loadType,
      weightKg: weightFor(template.loadType, template.weightKg),
      reps: clampSetReps(template.reps),
      rpe: null,
      isCompleted: false,
      completedAt: null,
      bout: cleanBout({ ...EMPTY_BOUT, ...template.bout }),
    };

    await this.db.execute(INSERT_SET, setValues({ set, createdAt: now() }, userId, at));
    return set;
  }

  /**
   * Add a set directly after another one: a drop, under the set it came off.
   *
   * `addSet` appends, which would put a drop after any sets already waiting
   * below — and a drop belongs to the nearest top set above it (ADR-0112), so
   * an appended one would hang from the wrong set. The key goes between the
   * set and whatever follows it.
   */
  async insertSetAfter(
    sessionExerciseId: string,
    afterSetId: string,
    template: SetTemplate,
  ): Promise<SessionSet | null> {
    await this.assertExerciseEditable(sessionExerciseId);
    const { userId, newId, now } = resolveContext(this.context);
    const existing = await this.setsFor(sessionExerciseId);
    const index = existing.findIndex((entry) => entry.id === afterSetId);
    const after = existing[index];
    if (after === undefined) return null;
    // The first set that sorts strictly later. A tie on the key — two devices
    // minting the same one — is skipped, and the new set lands after it.
    const next = existing.slice(index + 1).find((entry) => entry.orderKey > after.orderKey);

    const at = toTimestamp(now());
    const set: SessionSet = {
      id: newId(),
      sessionExerciseId,
      orderKey: orderKeyBetween(after.orderKey, next?.orderKey ?? null),
      setType: template.setType,
      loadType: template.loadType,
      weightKg: weightFor(template.loadType, template.weightKg),
      reps: clampSetReps(template.reps),
      rpe: null,
      isCompleted: false,
      completedAt: null,
      bout: cleanBout({ ...EMPTY_BOUT }),
    };

    await this.db.execute(INSERT_SET, setValues({ set, createdAt: now() }, userId, at));
    return set;
  }

  /**
   * Put a run of sets in front of the ones already there.
   *
   * `addSet` appends, which is right for every set a lifter adds by hand and
   * wrong for the one case that arrives as a block: a warm-up ramp is written
   * after the working sets have been prefilled, and belongs before them. Doing
   * it by appending and then rewriting every order key would be four writes to
   * express one decision, and would collide with another device's reordering.
   *
   * One call rather than a loop of `addSet`, because the keys have to be
   * bisected against each other as well as against the first working set —
   * `orderKeysBetween` is exactly that, and a loop would put every warm-up at
   * the same position.
   */
  async prependSets(
    sessionExerciseId: string,
    templates: readonly SetTemplate[],
  ): Promise<SessionSet[]> {
    await this.assertExerciseEditable(sessionExerciseId);
    if (templates.length === 0) return [];
    const { userId, newId, now } = resolveContext(this.context);

    const existing = await this.setsFor(sessionExerciseId);
    const first = existing[0]?.orderKey ?? null;
    const keys = orderKeysBetween(null, first, templates.length);

    const at = toTimestamp(now());
    const written: SessionSet[] = [];

    for (const [index, template] of templates.entries()) {
      const set: SessionSet = {
        id: newId(),
        sessionExerciseId,
        orderKey: keys[index] ?? orderKeyBetween(null, first),
        setType: template.setType,
        loadType: template.loadType,
        weightKg: weightFor(template.loadType, template.weightKg),
        reps: clampSetReps(template.reps),
        rpe: null,
        isCompleted: false,
        completedAt: null,
        bout: cleanBout({ ...EMPTY_BOUT }),
      };
      await this.db.execute(INSERT_SET, setValues({ set, createdAt: now() }, userId, at));
      written.push(set);
    }

    return written;
  }

  /**
   * Change a set's numbers.
   *
   * Changing the load type to `bodyweight` zeroes the weight in the same
   * statement. `load_type <> 'bodyweight' or weight_kg = 0` is a CHECK, and
   * leaving 60 kg behind on a switch to press-ups would double-count against
   * the session's bodyweight snapshot — and then be refused on upload anyway.
   */
  async updateSet(setId: string, changes: SetChanges): Promise<void> {
    await this.assertSetEditable(setId);
    const { userId, now } = resolveContext(this.context);
    const current = await this.setById(setId);
    if (current === null) throw new Error(`No set ${setId} on this device.`);

    const loadType = changes.loadType ?? current.loadType;
    const weightKg = weightFor(loadType, changes.weightKg ?? current.weightKg);
    const bout = cleanBout({ ...current.bout, ...changes.bout });

    await this.db.execute(
      `UPDATE session_sets
          SET set_type = ?, load_type = ?, weight_kg = ?, reps = ?, rpe = ?,
              ${BOUT_COLUMNS.map((column) => `${column} = ?`).join(', ')},
              updated_at = ?
        WHERE id = ? AND user_id = ?`,
      [
        changes.setType ?? current.setType,
        loadType,
        weightKg,
        clampSetReps(changes.reps ?? current.reps),
        changes.rpe === undefined ? current.rpe : clampRpe(changes.rpe),
        ...boutValues(bout),
        toTimestamp(now()),
        setId,
        userId,
      ],
    );
  }

  /**
   * Mark a set done. The one write the whole app is timed on.
   *
   * `is_completed` and `completed_at` are written together, always. They are a
   * CHECK — `is_completed = (completed_at is not null)` — so setting one
   * without the other produces a row rejected on upload, which for the logger
   * means the set the lifter just did never reaches the server.
   */
  async completeSet(setId: string, changes: SetChanges = {}): Promise<void> {
    await this.assertSetEditable(setId);
    const { userId, now } = resolveContext(this.context);
    if (Object.keys(changes).length > 0) await this.updateSet(setId, changes);

    const at = toTimestamp(now());
    await this.db.execute(
      `UPDATE session_sets
          SET is_completed = ?, completed_at = ?, updated_at = ?
        WHERE id = ? AND user_id = ?`,
      [writeBoolean(true), await this.completionTime(setId, userId, at), at, setId, userId],
    );
  }

  /**
   * When a set is recorded as done.
   *
   * Now, for a live workout. For one logged afterwards, the moment its session
   * started: the day is known and the minute is not, and the time somebody sat
   * typing it in three days later is the one time that is certainly wrong.
   * Every set of a past workout then shares one instant, which is what makes
   * its duration read as unknown (`trainingMinutes` needs a minute between the
   * first set and the last) instead of as however long the typing took.
   */
  private async completionTime(setId: string, userId: string, now: string): Promise<string> {
    const row = await this.db.getOptional<RawRow>(
      `SELECT ws.source, ws.started_at, ws.ended_at, ss.completed_at
         FROM session_sets ss
         JOIN session_exercises se ON se.id = ss.session_exercise_id
         JOIN workout_sessions ws ON ws.id = se.session_id
        WHERE ss.id = ? AND ss.user_id = ?`,
      [setId, userId],
    );
    if (row === null) return now;
    // A correction preserves an existing tick; a forgotten set belongs inside
    // the saved workout, never in the hours spent correcting it afterwards.
    const completed = readDate(row, 'completed_at');
    if (completed !== null) return toTimestamp(completed);
    if (readString(row, 'source', '') === 'past') return readString(row, 'started_at', now);
    return readDate(row, 'ended_at') === null ? now : readString(row, 'ended_at', now);
  }

  /** Undo a completion — a mis-tap, which happens with a bar in one hand. */
  async uncompleteSet(setId: string): Promise<void> {
    await this.assertSetEditable(setId);
    const { userId, now } = resolveContext(this.context);
    await this.db.execute(
      `UPDATE session_sets
          SET is_completed = ?, completed_at = NULL, updated_at = ?
        WHERE id = ? AND user_id = ?`,
      [writeBoolean(false), toTimestamp(now()), setId, userId],
    );
  }

  /** Delete a set, and hand back what it takes to put it back. */
  async removeSet(setId: string): Promise<RemovedSet | null> {
    const { userId } = resolveContext(this.context);
    const row = await this.db.getOptional<RawRow>(
      'SELECT * FROM session_sets WHERE id = ? AND user_id = ?',
      [setId, userId],
    );
    if (row === null) return null;
    await this.assertSetEditable(setId);

    await this.db.execute('DELETE FROM session_sets WHERE id = ? AND user_id = ?', [setId, userId]);
    return toRemovedSet(row);
  }

  /**
   * Delete several sets at once — a set and the drops hanging from it — and
   * hand back what it takes to put them all back with one undo.
   */
  async removeSets(setIds: readonly string[]): Promise<RemovedSet[]> {
    for (const setId of setIds) {
      if ((await this.setById(setId)) !== null) await this.assertSetEditable(setId);
    }
    const { userId } = resolveContext(this.context);
    const removed: RemovedSet[] = [];
    await this.db.writeTransaction(async (tx) => {
      for (const setId of setIds) {
        const row = await tx.getOptional<RawRow>(
          'SELECT * FROM session_sets WHERE id = ? AND user_id = ?',
          [setId, userId],
        );
        if (row === null) continue;
        await tx.execute('DELETE FROM session_sets WHERE id = ? AND user_id = ?', [setId, userId]);
        removed.push(toRemovedSet(row));
      }
    });
    return removed;
  }

  /** Put back sets taken by `removeSets`, together. */
  async restoreSets(removed: readonly RemovedSet[]): Promise<void> {
    for (const entry of removed) await this.assertExerciseEditable(entry.set.sessionExerciseId);
    const { userId, now } = resolveContext(this.context);
    const at = toTimestamp(now());
    await this.db.writeTransaction(async (tx) => {
      for (const entry of removed) await tx.execute(INSERT_SET, setValues(entry, userId, at));
    });
  }

  /**
   * Put a set back where it was.
   *
   * The original order key is reused rather than a new one appended, so an
   * undone middle set returns to the middle. `is_completed` and `completed_at`
   * are written from the same row they were read from, which is the only way
   * to be sure the paired CHECK still holds.
   */
  async restoreSet(removed: RemovedSet): Promise<void> {
    await this.assertExerciseEditable(removed.set.sessionExerciseId);
    const { userId, now } = resolveContext(this.context);
    await this.db.execute(INSERT_SET, setValues(removed, userId, toTimestamp(now())));
  }

  async setById(setId: string): Promise<SessionSet | null> {
    const { userId } = resolveContext(this.context);
    const row = await this.db.getOptional<RawRow>(
      'SELECT * FROM session_sets WHERE id = ? AND user_id = ?',
      [setId, userId],
    );
    return row === null ? null : toSessionSet(row);
  }

  /**
   * The sets from the last time this exercise was trained.
   *
   * The query `prefill.ts` is built on, and the one that runs every time an
   * exercise is opened — hence the `history` index on
   * `(exercise_id, created_at)` in the local schema.
   *
   * `excludeSessionId` is the session in progress. Without it, opening an
   * exercise you are part-way through returns today's own sets as "last time"
   * and the prefill compares the lifter to themselves ten seconds ago.
   */
  async lastPerformance(
    exerciseId: string,
    excludeSessionId: string | null = null,
  ): Promise<SetTemplate[]> {
    // At this workout's gym, for a machine at one of several (ADR-0179): the
    // same machine elsewhere weighs differently, and its numbers would prefill
    // the wrong load. Nothing from there means nothing to prefill.
    const scope =
      excludeSessionId === null ? null : await this.gymScopeFor(excludeSessionId, exerciseId);
    const found = await this.latestPerformance(exerciseId, excludeSessionId, { at: scope });
    return found?.sets ?? [];
  }

  /**
   * The last time a machine was done at another gym, for a workout where it
   * has no history at this one.
   *
   * Not a prefill — the weights are another machine's — but a fair hint at
   * where to start: "At Iron Works: 100 kg × 8". Null for a lift compared
   * everywhere, or one never done anywhere else.
   */
  async lastPerformanceElsewhere(
    exerciseId: string,
    sessionId: string,
  ): Promise<{ readonly gymName: string | null; readonly sets: SetTemplate[] } | null> {
    const scope = await this.gymScopeFor(sessionId, exerciseId);
    if (scope === null) return null;
    return this.latestPerformance(exerciseId, sessionId, { notAt: scope });
  }

  /**
   * The gym a lift in this workout is compared within, or null when it is
   * compared everywhere. See `gym-scope.ts`.
   */
  async gymScopeFor(sessionId: string, exerciseId: string): Promise<string | null> {
    const { userId } = resolveContext(this.context);
    const row = await this.db.getOptional<RawRow>(
      `SELECT ${gymScopeSql('ws', '?')} AS gym_scope
         FROM workout_sessions ws WHERE ws.id = ? AND ws.user_id = ?`,
      [exerciseId, sessionId, userId],
    );
    return row === null ? null : readOptionalString(row, 'gym_scope');
  }

  /**
   * Fill the sets not done yet from this gym's history, after the workout
   * moved gym (ADR-0179).
   *
   * Only machines and cables, and only sets not ticked: what was lifted stays
   * what was lifted. A set with nothing to go on at the new gym loses its
   * weight rather than keeping the other machine's, and keeps its reps.
   * Warm-ups and drops are left alone; they follow the working sets.
   */
  async refillForGym(sessionId: string): Promise<void> {
    await this.assertEditable(sessionId);
    const { userId, now } = resolveContext(this.context);
    const at = toTimestamp(now());
    for (const entry of await this.exercisesFor(sessionId)) {
      if ((await this.gymScopeFor(sessionId, entry.exerciseId)) === null) continue;
      const previous = (await this.lastPerformance(entry.exerciseId, sessionId)).filter(isTopSet);
      const sets = (await this.setsFor(entry.id)).filter(isTopSet);
      for (const [index, set] of sets.entries()) {
        if (set.isCompleted) continue;
        const from = previous[index] ?? previous.at(-1) ?? null;
        await this.db.execute(
          'UPDATE session_sets SET weight_kg = ?, reps = ?, updated_at = ? WHERE id = ? AND user_id = ?',
          [from?.weightKg ?? 0, from?.reps ?? set.reps, at, set.id, userId],
        );
      }
    }
  }

  /** The latest completed sets of an exercise, at one gym or away from one. */
  private async latestPerformance(
    exerciseId: string,
    excludeSessionId: string | null,
    gym: { readonly at?: string | null; readonly notAt?: string },
  ): Promise<{ readonly gymName: string | null; readonly sets: SetTemplate[] } | null> {
    const { userId } = resolveContext(this.context);
    const at = gym.at ?? null;
    const notAt = gym.notAt ?? null;

    const previous = await this.db.getOptional<RawRow>(
      `SELECT se.id AS session_exercise_id, g.name AS gym_name
         FROM session_exercises se
         JOIN workout_sessions ws ON ws.id = se.session_id
         LEFT JOIN gyms g ON g.id = ws.gym_id
        WHERE se.exercise_id = ?
          AND se.user_id = ?
          AND (? IS NULL OR se.session_id <> ?)
          AND (? IS NULL OR ws.gym_id = ?)
          AND (? IS NULL OR ws.gym_id IS NULL OR ws.gym_id <> ?)
          AND EXISTS (
            SELECT 1 FROM session_sets ss
             WHERE ss.session_exercise_id = se.id AND ss.is_completed = 1
          )
        ORDER BY ${instant('ws.started_at')} DESC, ws.id DESC
        LIMIT 1`,
      [exerciseId, userId, excludeSessionId, excludeSessionId, at, at, notAt, notAt],
    );
    if (previous === null) return null;

    const sets = await this.setsFor(readString(previous, 'session_exercise_id', ''));
    // Only what was actually done. A planned set the lifter skipped is not a
    // thing to prefill this week's session from.
    return {
      gymName: readOptionalString(previous, 'gym_name'),
      sets: sets
        .filter((set) => set.isCompleted)
        .map((set) => ({
          weightKg: set.weightKg,
          reps: set.reps,
          loadType: set.loadType,
          setType: set.setType,
        })),
    };
  }
}

function toRemovedSet(row: RawRow): RemovedSet {
  return {
    set: toSessionSet(row),
    createdAt: readRequiredDate(row, 'created_at', new Date(0)),
  };
}

/**
 * The one INSERT for `session_sets`, shared by `addSet` and the restores.
 *
 * Two copies of a thirteen-column insert is how one of them ends up missing
 * `load_type` and writing a bodyweight set as an external lift.
 */
/** The bout's columns, in the order `boutValues` gives them. */
const BOUT_COLUMNS = [
  'duration_seconds',
  'distance_m',
  'speed_kmh',
  'incline_percent',
  'resistance_level',
  'avg_watts',
  'floors',
  'calories_kcal',
] as const;

const INSERT_SET = `INSERT INTO session_sets
     (id, user_id, session_exercise_id, order_key, set_type, load_type,
      weight_kg, reps, rpe, is_completed, completed_at, created_at, updated_at,
      ${BOUT_COLUMNS.join(', ')})
   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ${BOUT_COLUMNS.map(() => '?').join(', ')})`;

function setValues(removed: RemovedSet, userId: string, updatedAt: string): SqlValue[] {
  const { set } = removed;
  return [
    set.id,
    userId,
    set.sessionExerciseId,
    set.orderKey,
    set.setType,
    set.loadType,
    weightFor(set.loadType, set.weightKg),
    clampSetReps(set.reps),
    clampRpe(set.rpe),
    writeBoolean(set.isCompleted),
    // Written from the row it was read from, so the pair cannot drift apart.
    set.completedAt === null ? null : toTimestamp(set.completedAt),
    toTimestamp(removed.createdAt),
    updatedAt,
    ...boutValues(cleanBout(set.bout)),
  ];
}

function boutValues(bout: Bout): SqlValue[] {
  return [
    bout.durationSeconds,
    bout.distanceM,
    bout.speedKmh,
    bout.inclinePercent,
    bout.resistanceLevel,
    bout.avgWatts,
    bout.floors,
    bout.caloriesKcal,
  ];
}

/**
 * A bout the server will accept.
 *
 * Every column has a range CHECK in Postgres, and a value outside it is
 * refused on upload and then discarded — the bout gone from everywhere but
 * this phone. So out of range reads as "not recorded", the same rule as RPE:
 * a typo loses one number, not the whole bout.
 */
function cleanBout(bout: Bout): Bout {
  return {
    durationSeconds: within(bout.durationSeconds, 0, 86400, 0),
    distanceM: within(bout.distanceM, 0, 1_000_000, 0),
    speedKmh: within(bout.speedKmh, 0, 50, 1),
    inclinePercent: within(bout.inclinePercent, -10, 40, 1),
    resistanceLevel: within(bout.resistanceLevel, 0, 100, 1),
    avgWatts: within(bout.avgWatts, 0, 3000, 0),
    floors: within(bout.floors, 0, 10_000, 0),
    caloriesKcal: within(bout.caloriesKcal, 0, 20_000, 0),
  };
}

/** Rounded to `decimals`, or null when missing or outside `min`–`max`. */
function within(value: number | null, min: number, max: number, decimals: number): number | null {
  if (value === null || !Number.isFinite(value)) return null;
  const factor = 10 ** decimals;
  const rounded = Math.round(value * factor) / factor;
  return rounded < min || rounded > max ? null : rounded;
}

/**
 * A pure bodyweight set carries no external load, by definition and by CHECK.
 * Anything else is capped at what the server stores (ADR-0182): a weight it
 * refuses is a set that never syncs and is then overwritten from the server.
 */
function weightFor(loadType: LoadType, weightKg: number): number {
  if (loadType === 'bodyweight') return 0;
  return clampSetWeightKg(weightKg);
}

/** `rpe between 1 and 10` is a CHECK. Out of range means "not recorded". */
function clampRpe(rpe: number | null): number | null {
  if (rpe === null || !Number.isFinite(rpe)) return null;
  if (rpe < 1 || rpe > 10) return null;
  return Math.round(rpe * 10) / 10;
}

function emptyToNull(value: string | null): string | null {
  const trimmed = value?.trim() ?? '';
  return trimmed === '' ? null : trimmed;
}

function positiveOrNull(value: number | null): number | null {
  if (value === null || !Number.isFinite(value) || value <= 0) return null;
  return Math.round(value * 100) / 100;
}
