import { t } from '@g7m/i18n';
import { useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { Button, Chip, KitSlider, Switch, TextField, type KitPosition } from '@g7m/ui';
import type { Exercise, PrimaryMuscle } from '@g7m/db';
import {
  exerciseWeightProgress,
  exercisesByUsage,
  recommendExercises,
  type ExerciseWeightPoint,
  type UnitSystem,
} from '@g7m/core';
import { loadWorkoutRecommendations } from '../lib/db/workout-recommendations.js';
import { ExerciseWeightChart } from '../components/ExerciseWeightChart.js';
import { ExerciseRowsSkeleton } from '../components/ContentSkeletons.js';
import { MuscleFilterRail } from '../components/MuscleFilterRail.js';
import { muscleColorStyle } from '../components/muscle-colors.js';
import { ExerciseIcon } from '../components/ExerciseIcon.js';
import { FavouriteMark } from '../components/Favourite.js';
import { HeaderLink } from '../components/HeaderLink.js';
import { useCatalogue, useWrite } from '../lib/db/use-catalogue.js';
import { addedState, backFromAddingState } from './added-exercise.js';
import { favouritesFirst } from './favourites.js';
import { canConfirm, selectionNumber, toggleSelected } from './superset-picker.js';
import {
  NO_FILTERS,
  hasFilters,
  readFilters,
  toExerciseFilter,
  toggleEquipment,
  writeFilters,
  type LibraryFilters,
} from './library-filters.js';

/**
 * The exercise library.
 *
 * Reads entirely from the device. There is no loading spinner tied to a
 * network request anywhere on this screen, and turning the phone to airplane
 * mode changes nothing about it — which is the point of everything in Phase 2.
 */
export function ExerciseLibraryScreen() {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const { write, busy, error: writeError } = useWrite();
  const filters = readFilters(params);
  const [equipmentOpen, setEquipmentOpen] = useState(filters.equipment.length > 0);
  /**
   * What is in the search box, held here as well as in the URL.
   *
   * The URL is written through the router, which navigates in a transition,
   * and a box that reads its value back from the URL is put back to the old
   * text until that transition lands. On a fast phone nobody sees it. On a
   * budget Android, typing "bench press" left "nhs" in the box: each key
   * arrived while the last one was still being undone. The box shows what
   * was typed; the list follows the URL a moment later.
   */
  const [query, setQuery] = useState(filters.query);

  /**
   * Reached from "Add an exercise" inside a workout.
   *
   * The same screen rather than a second picker: search and filters are the
   * whole reason this list is usable, and maintaining two of them would mean
   * fixing every bug twice.
   */
  const adding = params.get('add') === '1';
  const sessionId = adding ? params.get('session') : null;
  const workoutPath = sessionId === null ? '/workout' : `/workout/${sessionId}`;

  /**
   * The other thing a picked exercise can be added to: a saved routine.
   *
   * The same screen again, for the same reason add mode reuses it — search and
   * the filters are what make this list usable, and a third copy of them would
   * be a third place to fix every bug.
   */
  const routineId = params.get('routine');
  const picking = adding || routineId !== null;

  /**
   * The Superset switch, and what has been picked with it on, in tap order.
   *
   * Off, a tap adds one exercise and goes back, as it always has. On, a tap
   * picks, and Confirm adds the picked exercises together as one superset
   * (ADR-0112). Held here rather than in the URL: the filters above rewrite
   * the URL on every keystroke, and searching for the second exercise must
   * not drop the first.
   */
  const [superset, setSuperset] = useState(false);
  const [picked, setPicked] = useState<readonly Exercise[]>([]);

  /**
   * Replace rather than push.
   *
   * Typing into the search box would otherwise write one history entry per
   * keystroke, and the back button would spend eleven presses spelling
   * "deadlift" backwards before it left the screen.
   */
  const update = (next: LibraryFilters): void => {
    // Every write goes through here, so "Clear filters" empties the box too.
    setQuery(next.query);
    const written = writeFilters(next);
    // Carried across every filter change. Without this, typing one character
    // into the search box drops you out of add mode and back into browsing,
    // which is a maddening thing to have happen mid-workout.
    if (adding) written.set('add', '1');
    if (sessionId !== null) written.set('session', sessionId);
    if (routineId !== null) written.set('routine', routineId);
    setParams(written, { replace: true });
  };

  /**
   * The workout a picked exercise goes into.
   *
   * With none running — the workout finished on another tab, closed as
   * abandoned, or this screen reached by Back after Finish — the pick starts
   * one rather than doing nothing. A tap that silently did nothing was the
   * one answer that could not be right: the lifter asked for this exercise
   * in a workout, and the only workout to put it in is a new one.
   */
  const [gone, setGone] = useState(false);
  const targetSession = async () => {
    const session = await write(async (r) => {
      if (sessionId !== null) return r.sessions.byId(sessionId);
      const { startWorkout } = await import('../lib/db/start-workout.js');
      return (await startWorkout(r, null)).session;
    });
    // A past workout being edited, deleted since on another phone: there is
    // nothing to add to, and saying so beats a button that does nothing.
    setGone(session === null && sessionId !== null);
    return session;
  };

  const addToWorkout = (exercise: Exercise): void => {
    void (async () => {
      const session = await targetSession();
      if (session === null) return;
      const entry = await write((r) => r.sessions.addExercise(session.id, exercise.id));
      // The entry just created, handed back so the workout can scroll to it.
      // It used to be discarded here, and the workout reopened at the top — on
      // the first exercise, four away from the one just chosen.
      if (entry !== null) await navigate(workoutPath, { state: addedState(entry.id) });
    })();
  };

  /**
   * Add to a routine, with the rep range the catalogue already recommends for
   * this lift rather than the column's generic 8–12.
   */
  const addToRoutine = (exercise: Exercise): void => {
    if (routineId === null) return;
    void (async () => {
      await write((r) =>
        r.routines.addExercise(routineId, {
          exerciseId: exercise.id,
          targetRepLow: exercise.defaultRepLow,
          targetRepHigh: exercise.defaultRepHigh,
        }),
      );
      await navigate(`/routines/${routineId}`);
    })();
  };

  const addSuperset = (): void => {
    if (!canConfirm(picked)) return;
    void (async () => {
      if (routineId !== null) {
        await write((r) =>
          r.routines.addExercises(
            routineId,
            picked.map((exercise) => ({
              exerciseId: exercise.id,
              targetRepLow: exercise.defaultRepLow,
              targetRepHigh: exercise.defaultRepHigh,
            })),
            { superset: true },
          ),
        );
        await navigate(`/routines/${routineId}`);
        return;
      }
      const session = await targetSession();
      if (session === null) return;
      const entries = await write((r) =>
        r.sessions.addExercises(
          session.id,
          picked.map((exercise) => exercise.id),
          { superset: true },
        ),
      );
      const first = entries?.[0];
      if (first !== undefined) await navigate(workoutPath, { state: addedState(first.id) });
    })();
  };

  const taxonomy = useCatalogue('taxonomy', async (repositories) => {
    const [groups, equipment] = await Promise.all([
      repositories.muscles.groups(),
      repositories.equipment.list(),
    ]);
    return { groups, equipment };
  });

  const groupIdBySlug = useMemo(
    () => new Map((taxonomy.data?.groups ?? []).map((group) => [group.slug, group.id])),
    [taxonomy.data],
  );
  const equipmentIdBySlug = useMemo(
    () => new Map((taxonomy.data?.equipment ?? []).map((item) => [item.slug, item.id])),
    [taxonomy.data],
  );

  /**
   * The query waits for the taxonomy, because the URL carries slugs and the
   * repository takes ids. Running it early would filter by nothing and then
   * visibly re-filter a moment later.
   */
  const ready = taxonomy.data !== null;
  const criteria = toExerciseFilter(filters, groupIdBySlug, equipmentIdBySlug);
  const key = ready ? `${JSON.stringify(criteria)}|${filters.query}|${String(adding)}` : 'waiting';

  /**
   * The stars come in the same read as the list, so the list is drawn in its
   * final order the first time rather than re-sorted a moment later. Starring
   * on an exercise's page is a write, and every write re-runs this read, so
   * the list is in the new order by the time you come back to it.
   */
  const results = useCatalogue(key, async (repositories) => {
    if (!ready) return null;
    const [exercises, muscles, profile] = await Promise.all([
      repositories.exercises.browse(criteria, filters.query),
      repositories.exercises.primaryMuscles(),
      repositories.profile.current(),
    ]);
    const favourites = new Set(profile?.favouriteExercises ?? []);
    return {
      exercises: adding ? exercises : favouritesFirst(exercises, favourites),
      muscles,
      favourites,
    };
  });

  // Independent of search and filters; refreshed by writes, sync and picker mounts.
  const usage = useCatalogue(`workout-exercise-usage:${String(adding)}`, async (repositories) => {
    if (!adding) return null;
    const to = new Date();
    return repositories.history.exerciseUsage({
      from: new Date(to.getTime() - 90 * 86_400_000),
      to,
    });
  });

  // One history read for the list, independent of search and filter changes.
  // Only while adding to a workout: that is where "how is this lift going?"
  // decides what to do next. Browsing shows it on the exercise's own page.
  const progress = useCatalogue(`library-progress:${String(adding)}`, async (repositories) => {
    if (!adding) return null;
    const [sets, profile] = await Promise.all([
      repositories.history.completedSets(),
      repositories.profile.current(),
    ]);
    return { points: exerciseWeightProgress(sets), unitSystem: profile?.unitSystem ?? 'metric' };
  });

  const recommendationData = useCatalogue(
    `recommendations:${String(adding)}:${sessionId ?? ''}`,
    async (r) => (adding && sessionId === null ? loadWorkoutRecommendations(r) : null),
  );
  const recommended = useMemo(
    () =>
      !adding || recommendationData.data == null
        ? []
        : recommendExercises({
            ...recommendationData.data,
            eligibleIds: new Set((results.data?.exercises ?? []).map((e) => e.id)),
            selectedIds: new Set(picked.map((e) => e.id)),
          }),
    [adding, recommendationData.data, results.data, picked],
  );
  const recommendationIds = new Set(recommended.map((r) => r.exerciseId));
  const exercises = useMemo(() => {
    const ordinary = results.data?.exercises ?? [];
    return adding
      ? exercisesByUsage(
          ordinary,
          usage.data ?? new Map(),
          results.data?.favourites ?? new Set(),
          filters.query,
        )
      : ordinary;
  }, [adding, results.data, usage.data, filters.query]);
  const error =
    writeError ??
    (gone ? t().app.serverErrors.gone : null) ??
    taxonomy.error ??
    results.error ??
    progress.error ??
    recommendationData.error ??
    usage.error;
  const loading =
    results.data === null ||
    taxonomy.loading ||
    (adding && (progress.loading || progress.data === null)) ||
    (adding && recommendationData.loading) ||
    (adding && (usage.loading || usage.data === null)) ||
    !ready;

  return (
    <main className="mx-auto flex min-h-full max-w-2xl flex-col gap-4 px-4 pt-safe-top pb-safe-bottom">
      <header className="flex items-baseline justify-between gap-4 pt-6 pb-2">
        <h1 className="text-2xl font-semibold text-primary">
          {picking ? t().library.addExercise : t().library.exercises}
        </h1>
        <HeaderLink
          to={adding ? workoutPath : routineId !== null ? `/routines/${routineId}` : '/'}
          state={adding ? backFromAddingState() : undefined}
        >
          {picking ? t().common.back : t().common.home}
        </HeaderLink>
      </header>

      {picking && (
        <section className="rounded-card bg-surface">
          {/* The padding is on the switch, not the card, so the whole card is
              the tap target. Both descriptions are kept to one line at 320px,
              so the card does not change height when it is flipped. */}
          <Switch
            className="rounded-card p-4"
            label={t().library.superset}
            description={superset ? t().library.supersetOn : t().library.supersetOff}
            checked={superset}
            onChange={(on) => {
              setSuperset(on);
              if (!on) setPicked([]);
            }}
          />
        </section>
      )}

      <TextField
        label={t().library.search}
        type="search"
        inputMode="search"
        autoCapitalize="none"
        autoCorrect="off"
        placeholder={t().library.searchPlaceholder}
        value={query}
        onChange={(event) => {
          update({ ...filters, query: event.target.value });
        }}
      />

      {/* Above the muscle chips, because it is the coarser question — where
          you are training decides most of the list before any muscle does. */}
      <KitSlider
        value={filters.kit ?? 'both'}
        onChange={(position: KitPosition) => {
          update({ ...filters, kit: position === 'both' ? null : position });
        }}
      />

      <MuscleFilterRail
        groups={taxonomy.data?.groups ?? []}
        muscleGroup={filters.muscleGroup}
        cardio={filters.cardio}
        onChange={(muscleGroup, cardio) => {
          update({ ...filters, muscleGroup, cardio });
        }}
      />

      <section className="rounded-card bg-surface">
        <button
          type="button"
          className="flex min-h-tap w-full items-center justify-between px-4 text-left"
          aria-expanded={equipmentOpen}
          onClick={() => {
            setEquipmentOpen((open) => !open);
          }}
        >
          <span className="text-sm font-medium text-primary">
            {t().library.equipment}
            {filters.equipment.length > 0 && (
              <span className="text-secondary">
                {t().library.selected(filters.equipment.length)}
              </span>
            )}
          </span>
          <span aria-hidden className="text-muted">
            {equipmentOpen ? '−' : '+'}
          </span>
        </button>

        {equipmentOpen && (
          <div className="flex flex-wrap gap-2 px-4 pb-4">
            {(taxonomy.data?.equipment ?? []).map((item) => (
              <Chip
                key={item.id}
                selected={filters.equipment.includes(item.slug)}
                onClick={() => {
                  update(toggleEquipment(filters, item.slug));
                }}
              >
                {item.name}
              </Chip>
            ))}
            {/* Says what selecting nothing means, because the alternative
                reading — "show me exercises needing no equipment" — is a real
                one, and the list would look broken to anyone holding it. */}
            <p className="mt-1 w-full text-xs text-muted">{t().library.equipmentHint}</p>
          </div>
        )}
      </section>

      {error !== null ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : loading ? (
        <ExerciseRowsSkeleton charts={adding} />
      ) : (
        <>
          <p className="text-sm text-secondary" aria-live="polite">
            {t().library.count(exercises.length)}
          </p>
          {adding && (filters.query.trim() !== '' || (usage.data?.size ?? 0) > 0) && (
            <p className="-mt-2 text-xs text-muted">
              {filters.query.trim() !== '' ? t().library.bestMatches : t().library.mostUsed}
            </p>
          )}
          {adding && exercises.length > 0 && (
            <p className="-mt-2 text-xs text-muted">{t().library.chartKey}</p>
          )}

          {exercises.length === 0 ? (
            <EmptyLibrary
              filtered={hasFilters(filters)}
              onClear={() => {
                update(NO_FILTERS);
              }}
            />
          ) : (
            <ul className="flex flex-col gap-2 pb-6">
              {exercises.map((exercise) => (
                <li key={exercise.id}>
                  <ExerciseRow
                    exercise={exercise}
                    muscle={results.data?.muscles.get(exercise.id) ?? null}
                    favourite={results.data?.favourites.has(exercise.slug) ?? false}
                    recommended={recommendationIds.has(exercise.id)}
                    onAdd={
                      superset
                        ? () => {
                            setPicked((current) => toggleSelected(current, exercise));
                          }
                        : adding
                          ? () => {
                              addToWorkout(exercise);
                            }
                          : routineId !== null
                            ? () => {
                                addToRoutine(exercise);
                              }
                            : null
                    }
                    picked={superset ? selectionNumber(picked, exercise.id) : null}
                    // A treadmill has no sets to alternate with anything.
                    busy={busy || (superset && exercise.cardioKind !== null)}
                    selecting={superset}
                    progress={adding ? (progress.data?.points.get(exercise.id) ?? []) : null}
                    unitSystem={progress.data?.unitSystem ?? 'metric'}
                  />
                </li>
              ))}
            </ul>
          )}
        </>
      )}

      {/* Floating, so it is there whichever exercise was picked last, however
          far down the list. Room is left under the list for it. */}
      {superset && canConfirm(picked) && (
        <div className="pb-safe-bottom fixed inset-x-0 bottom-0 z-40 border-t border-subtle bg-elevated">
          <div className="mx-auto flex max-w-2xl items-center justify-between gap-4 px-4 py-3">
            <p className="min-w-0 truncate text-sm text-secondary">
              {picked.map((exercise) => exercise.name).join(' + ')}
            </p>
            <Button disabled={busy} onClick={addSuperset} className="shrink-0">
              {t().library.confirm(picked.length)}
            </Button>
          </div>
        </div>
      )}
      {superset && canConfirm(picked) && <div aria-hidden className="h-20" />}
    </main>
  );
}

function ExerciseRow({
  exercise,
  muscle,
  favourite,
  recommended,
  onAdd,
  busy,
  picked = null,
  selecting = false,
  progress,
  unitSystem,
}: {
  readonly exercise: Exercise;
  readonly muscle: PrimaryMuscle | null;
  readonly favourite: boolean;
  readonly recommended: boolean;
  /** Non-null while picking an exercise for a workout in progress. */
  readonly onAdd: (() => void) | null;
  readonly busy: boolean;
  /** Its place in the superset being picked, or null when it is not in it. */
  readonly picked?: number | null;
  /** Taps pick rather than add, so the row says whether it is picked. */
  readonly selecting?: boolean;
  /** Recent weights, shown while adding to a workout; null hides the chart. */
  readonly progress: readonly ExerciseWeightPoint[] | null;
  readonly unitSystem: UnitSystem;
}) {
  const detail = (
    exercise.cardioKind !== null
      ? [t().library.cardio]
      : [
          muscle?.name ?? null,
          exercise.mechanic === 'compound' ? t().library.compound : t().library.isolation,
        ]
  )
    .filter((part): part is string => part !== null)
    .join(' · ');

  const group = exercise.cardioKind === null ? (muscle?.groupSlug ?? null) : null;
  const tint = muscleColorStyle(group);

  const body = (
    <>
      <ExerciseIcon slug={exercise.slug} className="browse-exercise-icon" />
      {/* `min-w-0` so a long name wraps inside its own column rather than
          growing the row and pushing the square off the left edge. The two
          lines are untouched; they have only moved right. */}
      <span className="browse-exercise-copy flex min-w-0 flex-col">
        <span className="text-base font-medium text-primary">
          {exercise.name}
          {favourite && <FavouriteMark />}
          {recommended && (
            <span className="ml-2 inline-block text-xs font-normal text-muted">
              {t().library.recommended}
            </span>
          )}
        </span>
        <span className="text-sm text-secondary">{detail}</span>
      </span>
    </>
  );

  // A button, not a link, when the tap adds rather than navigates. The
  // difference matters to a screen reader and to anyone who long-presses
  // expecting "open in new tab" to mean something.
  if (onAdd !== null) {
    return (
      <button
        type="button"
        disabled={busy}
        onClick={onAdd}
        {...(selecting ? { 'aria-pressed': picked !== null } : {})}
        style={tint}
        className={`browse-exercise-row muscle-wash min-h-tap w-full rounded-card text-left active:bg-elevated disabled:opacity-60 ${
          progress !== null ? 'browse-exercise-progress' : 'flex items-center gap-3 px-4 py-3'
        } ${picked !== null ? 'bg-accent-subtle ring-2 ring-accent' : 'bg-surface'}`}
      >
        {body}
        {/* The order it will be done in, which is the order it was picked.
            In the chart's column when there is one, so the row keeps its shape. */}
        {picked !== null ? (
          <span
            aria-hidden
            className="numeric ml-auto flex size-8 shrink-0 items-center justify-center justify-self-end rounded-full bg-accent text-sm font-semibold text-on-accent"
          >
            {picked}
          </span>
        ) : (
          progress !== null && (
            <ExerciseWeightChart
              points={progress}
              unitSystem={unitSystem}
              cardio={exercise.cardioKind !== null}
              decorative
            />
          )
        )}
      </button>
    );
  }

  return (
    <Link
      to={`/exercises/${exercise.slug}`}
      style={tint}
      className="browse-exercise-row muscle-wash flex min-h-tap items-center gap-3 rounded-card bg-surface px-4 py-3 active:bg-elevated"
    >
      {body}
    </Link>
  );
}

/**
 * Two different empty states, because they have different causes and only one
 * of them has an action.
 *
 * An empty catalogue on a fresh install means sync has not delivered it yet —
 * telling that person to "try a different search" would be nonsense.
 */
function EmptyLibrary({
  filtered,
  onClear,
}: {
  readonly filtered: boolean;
  readonly onClear: () => void;
}) {
  if (!filtered) {
    return <p className="max-w-prose py-6 text-sm text-secondary">{t().library.noneOnDevice}</p>;
  }
  return (
    <div className="flex flex-col items-start gap-3 py-6">
      <p className="max-w-prose text-sm text-secondary">{t().library.noMatch}</p>
      <button
        type="button"
        onClick={onClear}
        className="min-h-tap text-sm text-accent underline-offset-4 hover:underline"
      >
        {t().library.clearFilters}
      </button>
    </div>
  );
}
