/** How long after its completion a workout stays open to corrections. ADR-0203. */
export const WORKOUT_EDIT_WINDOW_MS = 24 * 60 * 60 * 1000;

/** Corrections never reopen a workout or extend its original completion time. */
export function canEditWorkout(endedAt: Date | null, now: Date): boolean {
  if (endedAt === null) return false;
  const elapsed = now.getTime() - endedAt.getTime();
  return elapsed >= 0 && elapsed < WORKOUT_EDIT_WINDOW_MS;
}
