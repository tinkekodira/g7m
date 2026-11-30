/**
 * The two halves every friend screen needs.
 *
 * **Theirs**, from the network (`useRemote`): loading, failed, or here, the
 * same three states `useCatalogue` gives the local database, plus a way to
 * ask again after a write.
 *
 * **Yours**, from this phone (`useMySide`): the profile for units and week
 * start, your best on every lift for the comparisons, and the catalogue's
 * names and muscles to describe their workouts in. Nothing of yours is sent
 * anywhere to be compared — the comparison happens here.
 */
import { t } from '@g7m/i18n';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  DEFAULT_WEEK_START,
  HEAD_TO_HEAD_DEFAULT_SLUG,
  bestLiftsByExercise,
  boardSince,
  tallyWorkouts,
  type BestLift,
  type BoardWorkout,
  type UnitSystem,
  type WeekStart,
} from '@g7m/core';
import { useAuthStore } from '../../auth/auth-store.js';
import { useCatalogue, type QueryState } from '../db/use-catalogue.js';
import type { Movers } from '../../screens/friends-view.js';
import { challengeCards } from '../../screens/challenges-view.js';
import type { Challenge } from './decode.js';

export interface RemoteState<T> extends QueryState<T> {
  readonly reload: () => void;
}

/**
 * The last answer to each question, for the next screen that asks it. ADR-0200.
 *
 * Every friend screen used to open on a skeleton, every time: the answers were
 * kept in the screen, and leaving the tab threw them away. Going back to Friends
 * meant the same spinner and the same round trip as the first visit. Now a
 * screen opens on what it was last shown and asks again behind it, the way
 * every other app's lists behave.
 *
 * Memory only, never storage: it is gone when the app is closed, so nothing of
 * a friend's outlives the session it was fetched in (ADR-0105). Keyed by the
 * account as well as the question, so somebody signing in after you on the
 * same phone is never shown your friends — their keys are different ones.
 */
const remembered = new Map<string, unknown>();
const rememberedSides = new Map<string, MySide>();

/**
 * Run `fetch` while `enabled`, again whenever `key` changes or `reload` is
 * called. Keeps showing the last answer while a reload is in flight, so
 * accepting a request does not blank the screen behind it — including the
 * last answer a previous visit got, which a screen opens on (ADR-0200).
 */
export function useRemote<T>(
  key: string,
  enabled: boolean,
  fetch: () => Promise<T>,
): RemoteState<T> {
  const userId = useAuthStore((s) => s.session?.user.id ?? '');
  const kept = `${userId}\n${key}`;
  const [state, setState] = useState<QueryState<T>>(() => {
    const last = enabled ? (remembered.get(kept) as T | undefined) : undefined;
    return last === undefined
      ? { data: null, error: null, loading: true }
      : { data: last, error: null, loading: false };
  });
  const [round, setRound] = useState(0);
  const fetchRef = useRef(fetch);
  fetchRef.current = fetch;
  const keptRef = useRef(kept);
  keptRef.current = kept;

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    // Taken now: a reply that lands after the key changed belongs to the old one.
    const into = keptRef.current;
    setState((previous) => ({ ...previous, loading: previous.data === null }));
    fetchRef.current().then(
      (data) => {
        remembered.set(into, data);
        if (!cancelled) setState({ data, error: null, loading: false });
      },
      (cause: unknown) => {
        if (cancelled) return;
        console.error('Could not read from the server', cause);
        setState((previous) => ({
          data: previous.data,
          error: cause instanceof Error ? cause.message : t().profile.data.somethingWrong,
          loading: false,
        }));
      },
    );
    return () => {
      cancelled = true;
    };
  }, [key, enabled, round]);

  const reload = useCallback(() => {
    setRound((value) => value + 1);
  }, []);

  return { ...state, reload };
}

export interface MySide {
  /**
   * Whether the profile row is on this phone yet. Right after signing in it
   * may still be on its way down, and "no name" must not be concluded from a
   * row that has not arrived.
   */
  readonly hasProfile: boolean;
  readonly displayName: string | null;
  readonly unitSystem: UnitSystem;
  readonly weekStartsOn: WeekStart;
  readonly bodyweightKg: number | null;
  /** Your best on every lift you have done, by exercise id. */
  readonly bests: ReadonlyMap<string, BestLift>;
  /** The bench press's id, which head-to-head opens on. */
  readonly benchId: string | null;
  readonly movers: Movers;
  /** Every exercise's display name, by id. */
  readonly names: ReadonlyMap<string, string>;
  /** Every exercise's catalogue slug, by id. */
  readonly slugs: ReadonlyMap<string, string>;
}

/** The name friends see, or null if there is none to show them yet. */
export function displayNameOf(
  profile: { readonly displayName?: string | null } | null | undefined,
): string | null {
  const name = profile?.displayName?.trim() ?? '';
  return name === '' ? null : name;
}

/**
 * Yours, as last read, until this visit's read arrives. ADR-0200.
 *
 * Reading it means every set you have logged and the whole catalogue, which on
 * a phone with months of training is the slow half of opening Friends — and
 * every friend card waits for it, because each compares their lifts with yours.
 * The last answer is a moment out of date at worst, and is replaced as soon as
 * the new one is in.
 */
export function useMySide(): QueryState<MySide> {
  const userId = useAuthStore((s) => s.session?.user.id ?? '');
  const live = useLiveMySide();
  if (live.data !== null) {
    rememberedSides.set(userId, live.data);
    return live;
  }
  const last = rememberedSides.get(userId);
  return last !== undefined && live.error === null
    ? { data: last, error: null, loading: false }
    : live;
}

function useLiveMySide(): QueryState<MySide> {
  return useCatalogue('friends-my-side', async (repositories) => {
    const [profile, sets, ids, movers, exercises] = await Promise.all([
      repositories.profile.current(),
      repositories.history.completedSets(),
      repositories.exercises.idsBySlug([HEAD_TO_HEAD_DEFAULT_SLUG]),
      repositories.exercises.primaryMovers(),
      repositories.exercises.list(),
    ]);

    const bests = bestLiftsByExercise(sets);
    return {
      hasProfile: profile !== null,
      displayName: displayNameOf(profile),
      unitSystem: profile?.unitSystem ?? 'metric',
      weekStartsOn: (profile?.weekStartsOn ?? DEFAULT_WEEK_START) as WeekStart,
      bodyweightKg: profile?.bodyweightKg ?? null,
      bests,
      benchId: ids.get(HEAD_TO_HEAD_DEFAULT_SLUG) ?? null,
      movers,
      names: new Map(exercises.map((exercise) => [exercise.id, exercise.name])),
      slugs: new Map(exercises.map((exercise) => [exercise.id, exercise.slug])),
    };
  });
}

/**
 * Your own finished workouts since `since`, tallied on this phone by the rule
 * the server tallies a friend's. Yours come from here rather than from the
 * server so a workout finished in a basement is on the board before it has
 * uploaded.
 */
export function useMyBoard(since: Date): QueryState<readonly BoardWorkout[]> {
  return useCatalogue(`friends-my-board-${since.toISOString()}`, async (repositories) =>
    tallyWorkouts(await repositories.history.boardSets(since)),
  );
}

/** The cards for every challenge, or null while either half is loading. */
export function useChallengeCards(
  challenges: readonly Challenge[] | null,
  unitSystem: UnitSystem,
): ReturnType<typeof challengeCards> | null {
  // The board's history window covers the baseline of every live challenge.
  // Older finished challenges read their saved scores, not local training.
  const since = useMemo(() => boardSince(new Date()), []);
  const mine = useMyBoard(since);
  const [, setClock] = useState(0);
  useEffect(() => {
    const tick = () => setClock((value) => value + 1);
    const timer = globalThis.setInterval(tick, 60_000);
    globalThis.addEventListener('focus', tick);
    return () => {
      clearInterval(timer);
      globalThis.removeEventListener('focus', tick);
    };
  }, []);
  return challenges === null || mine.data === null
    ? null
    : challengeCards(challenges, mine.data, { now: new Date(), unitSystem });
}
