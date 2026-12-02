/**
 * The questions asked once, when an account is new.
 *
 * All of this was already askable on the You screen, and asking there is the
 * wrong time: the generator needs an age, a height and an activity level to
 * pick a starting weight, and the greeting needs a name. A user who never
 * opens You gets defaults chosen for a person who does not exist.
 *
 * Kept apart from the screen because the ordering rules are the part worth
 * testing and the part that silently rots. A flow that loses its place when
 * somebody closes the app halfway through is not visibly broken — it just
 * asks them their name again.
 */
import type { Locale } from '@g7m/i18n';
import {
  MAX_AGE,
  MIN_AGE,
  ageFrom,
  type ActivityLevel,
  type Sex,
  type TrainingGoal,
} from '@g7m/core';

/**
 * In order, and the order is deliberate.
 *
 * Language first, because every other question is asked in it — somebody who
 * reads no English cannot answer "What should we call you?". It starts on the
 * phone's own language, so for most people it is one tap on Continue. ADR-0181.
 *
 * Name next because it is the one question that is not about a body, and
 * being asked your height by something that does not know your name is a form.
 * Goal then workout recommendations: what they train for, and whether they
 * want the app to suggest what to train.
 */
export const ONBOARDING_STEPS = [
  'language',
  'name',
  'dob',
  'sex',
  'height',
  'weight',
  'activity',
  'country',
  'goal',
  'guidance',
] as const;

export type OnboardingStep = (typeof ONBOARDING_STEPS)[number];

/** What has been answered so far, from the profile and the latest metrics. */
export interface OnboardingAnswers {
  /** Null until picked here or in Settings: the device's own is in use. */
  readonly language: Locale | null;
  readonly displayName: string | null;
  readonly birthDate: Date | null;
  readonly sex: Sex | null;
  readonly heightCm: number | null;
  readonly weightKg: number | null;
  readonly activityLevel: ActivityLevel | null;
  readonly country: string | null;
  readonly goal: TrainingGoal | null;
  readonly workoutRecommendations: boolean | null;
}

export const NO_ANSWERS: OnboardingAnswers = {
  language: null,
  displayName: null,
  birthDate: null,
  sex: null,
  heightCm: null,
  weightKg: null,
  activityLevel: null,
  country: null,
  goal: null,
  workoutRecommendations: null,
};

/**
 * Whether a step may be left unanswered.
 *
 * Only the country, which exists to pick the language of one greeting. Somebody
 * who would rather not say gets English, which is what they would have got by
 * answering wrongly anyway — so making it compulsory buys nothing and asks a
 * question some people do not want to answer.
 */
export function isOptional(step: OnboardingStep): boolean {
  return step === 'country';
}

/** Whether this step already has an answer. */
export function isAnswered(step: OnboardingStep, answers: OnboardingAnswers): boolean {
  switch (step) {
    case 'language':
      return answers.language !== null;
    case 'name':
      return answers.displayName !== null && answers.displayName.trim() !== '';
    case 'dob':
      return answers.birthDate !== null;
    case 'sex':
      return answers.sex !== null;
    case 'height':
      return answers.heightCm !== null;
    case 'weight':
      return answers.weightKg !== null;
    case 'activity':
      return answers.activityLevel !== null;
    case 'country':
      return answers.country !== null;
    case 'goal':
      return answers.goal !== null;
    case 'guidance':
      return answers.workoutRecommendations !== null;
  }
}

/**
 * Where to pick the flow back up.
 *
 * Null when every question that has to be answered has been, which is what
 * lets the last screen offer to finish rather than asking again. The optional
 * one never holds this up: skipping the country is an answer.
 */
export function firstUnanswered(answers: OnboardingAnswers): OnboardingStep | null {
  return ONBOARDING_STEPS.find((step) => !isOptional(step) && !isAnswered(step, answers)) ?? null;
}

/** A step from the URL, or the first one when the URL says something else. */
export function readStep(raw: string | undefined): OnboardingStep {
  const match = ONBOARDING_STEPS.find((step) => step === raw);
  return match ?? ONBOARDING_STEPS[0];
}

/**
 * The questions this account is asked, in order: every one, or every one but
 * the name when Apple has already given it.
 *
 * Apple's review rejects an app that asks a Sign in with Apple user for
 * something Apple supplied, and a name typed into a box the person already
 * filled in on Apple's sheet is the plainest case of it. Skipped rather than
 * shown filled in, so the count says nine and Back steps over it. ADR-0201.
 */
export function welcomeSteps(nameFromSignIn: boolean): readonly OnboardingStep[] {
  return nameFromSignIn ? ONBOARDING_STEPS.filter((step) => step !== 'name') : ONBOARDING_STEPS;
}

/**
 * The step after this one, or null at the end of the flow.
 *
 * Walks the full order and takes the next step still asked, so even a step
 * that is not asked (a URL typed by hand) leads on to the right place.
 */
export function nextStep(
  step: OnboardingStep,
  steps: readonly OnboardingStep[] = ONBOARDING_STEPS,
): OnboardingStep | null {
  const after = ONBOARDING_STEPS.slice(ONBOARDING_STEPS.indexOf(step) + 1);
  return after.find((candidate) => steps.includes(candidate)) ?? null;
}

/** The step before this one, or null at the start. */
export function previousStep(
  step: OnboardingStep,
  steps: readonly OnboardingStep[] = ONBOARDING_STEPS,
): OnboardingStep | null {
  const before = ONBOARDING_STEPS.slice(0, Math.max(ONBOARDING_STEPS.indexOf(step), 0));
  return before.reverse().find((candidate) => steps.includes(candidate)) ?? null;
}

/** One-based position among the steps asked, and how many are asked. */
export function progressOf(
  step: OnboardingStep,
  steps: readonly OnboardingStep[] = ONBOARDING_STEPS,
): { position: number; total: number } {
  const index = ONBOARDING_STEPS.indexOf(step);
  const earlier = steps.filter((candidate) => ONBOARDING_STEPS.indexOf(candidate) < index);
  return { position: earlier.length + 1, total: steps.length };
}

/**
 * Whether a date of birth belongs to somebody this app will train.
 *
 * Both screens ask for the date itself, and they used to disagree — the
 * welcome flow asked an age and the You screen asked a year, so answering 26
 * in one place and reading 2000 in the other left somebody working out whether
 * the app agreed with itself. A date settles that, and it is the only version
 * of the fact that could ever wish anyone a happy birthday.
 */
export function isUsableBirthDate(birthDate: Date | null, now: Date): boolean {
  const age = ageFrom(birthDate, now);
  return age !== null && age >= MIN_AGE && age <= MAX_AGE;
}

/**
 * The lightest and heaviest weights, in kilograms, this will take as a
 * bodyweight.
 *
 * Wide on purpose. The point is to catch a slip — a missing digit, grams, a
 * height typed into the weight box — without ever telling a real person their
 * real weight is wrong. The column itself holds anything under a tonne.
 */
export const MIN_BODYWEIGHT_KG = 25;
export const MAX_BODYWEIGHT_KG = 400;

/**
 * Whether a weight belongs to a person.
 *
 * Asked at signup because two things run on it from the first session: a
 * pull-up or a dip is measured against it, and the weekly weigh-in needs a
 * first reading to be a trend from. It was the one number the flow forgot.
 */
export function isUsableBodyweight(kg: number): boolean {
  return Number.isFinite(kg) && kg >= MIN_BODYWEIGHT_KG && kg <= MAX_BODYWEIGHT_KG;
}
