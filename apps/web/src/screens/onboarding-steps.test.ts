import { describe, expect, it } from 'vitest';
import {
  NO_ANSWERS,
  ONBOARDING_STEPS,
  MAX_BODYWEIGHT_KG,
  MIN_BODYWEIGHT_KG,
  isUsableBirthDate,
  isUsableBodyweight,
  firstUnanswered,
  isAnswered,
  isOptional,
  nextStep,
  previousStep,
  progressOf,
  readStep,
  welcomeSteps,
  type OnboardingAnswers,
} from './onboarding-steps.js';

const EVERYTHING: OnboardingAnswers = {
  language: 'de',
  displayName: 'Tin',
  birthDate: new Date(Date.UTC(2000, 5, 15)),
  sex: 'male',
  heightCm: 183,
  weightKg: 82.5,
  activityLevel: 'moderate',
  country: 'HR',
  goal: 'build_muscle',
  workoutRecommendations: true,
};

describe('the order of the flow', () => {
  /** Every other question is asked in it. ADR-0181. */
  it('asks for the language first, then a name before it asks for a body', () => {
    expect(ONBOARDING_STEPS[0]).toBe('language');
    expect(ONBOARDING_STEPS[1]).toBe('name');
  });

  it('finishes with the choice of workout recommendations, after the goal', () => {
    expect(nextStep('goal')).toBe('guidance');
    expect(ONBOARDING_STEPS.at(-1)).toBe('guidance');
  });

  it('walks forwards and back without falling off either end', () => {
    expect(previousStep('language')).toBeNull();
    expect(nextStep('language')).toBe('name');
    expect(previousStep('name')).toBe('language');
    expect(nextStep('name')).toBe('dob');
    expect(previousStep('dob')).toBe('name');
    expect(nextStep('guidance')).toBeNull();
  });

  /** The number the flow forgot: bodyweight, asked straight after height. */
  it('asks for a weight, after the height', () => {
    expect(nextStep('height')).toBe('weight');
    expect(nextStep('weight')).toBe('activity');
    expect(ONBOARDING_STEPS).toHaveLength(10);
  });

  it('counts from one, so "1 of 10" is the first question', () => {
    expect(progressOf('language')).toEqual({ position: 1, total: ONBOARDING_STEPS.length });
    expect(progressOf('guidance').position).toBe(ONBOARDING_STEPS.length);
  });
});

describe('readStep', () => {
  it('takes a step out of the URL', () => {
    expect(readStep('height')).toBe('height');
  });

  /**
   * A hand-edited hash is not an error worth a screen. Anything unrecognised
   * starts at the beginning, which is where somebody with no answers belongs
   * anyway.
   */
  it('starts at the beginning for anything it does not recognise', () => {
    expect(readStep(undefined)).toBe('language');
    expect(readStep('')).toBe('language');
    expect(readStep('favourite-colour')).toBe('language');
  });
});

describe('isAnswered', () => {
  it('counts opting out as an answer and resumes an unanswered preference', () => {
    expect(isAnswered('guidance', { ...EVERYTHING, workoutRecommendations: false })).toBe(true);
    expect(firstUnanswered({ ...EVERYTHING, workoutRecommendations: null })).toBe('guidance');
    expect(firstUnanswered({ ...EVERYTHING, workoutRecommendations: false })).toBeNull();
  });
  it('is true for every step once everything has been given', () => {
    for (const step of ONBOARDING_STEPS) {
      expect(isAnswered(step, EVERYTHING), step).toBe(true);
    }
  });

  it('is false for every step when nothing has', () => {
    for (const step of ONBOARDING_STEPS) {
      expect(isAnswered(step, NO_ANSWERS), step).toBe(false);
    }
  });

  /** A name of spaces is not a name; it would greet somebody as "Welcome, ". */
  it('does not count whitespace as a name', () => {
    expect(isAnswered('name', { ...NO_ANSWERS, displayName: '   ' })).toBe(false);
  });
});

describe('firstUnanswered', () => {
  it('is where somebody who closed the app halfway through picks up', () => {
    expect(firstUnanswered(NO_ANSWERS)).toBe('language');
    expect(firstUnanswered({ ...NO_ANSWERS, language: 'en', displayName: 'Tin' })).toBe('dob');
    expect(
      firstUnanswered({
        ...NO_ANSWERS,
        language: 'en',
        displayName: 'Tin',
        birthDate: new Date(Date.UTC(2000, 5, 15)),
      }),
    ).toBe('sex');
  });

  it('stops at the weight for somebody who answered everything before it', () => {
    expect(firstUnanswered({ ...EVERYTHING, weightKg: null })).toBe('weight');
  });

  it('is null once every question that has to be answered has been', () => {
    expect(firstUnanswered(EVERYTHING)).toBeNull();
  });

  /**
   * The country picks the language of one greeting, and not saying is a fine
   * answer — it means English. Holding the flow open for it would make a
   * question some people would rather not answer compulsory for no gain.
   */
  it('does not hold the flow open for the optional question', () => {
    expect(isOptional('country')).toBe(true);
    expect(firstUnanswered({ ...EVERYTHING, country: null })).toBeNull();
  });

  it('treats every other question as required', () => {
    for (const step of ONBOARDING_STEPS) {
      if (step === 'country') continue;
      expect(isOptional(step), step).toBe(false);
    }
  });
});

describe('isUsableBirthDate', () => {
  const now = new Date('2026-09-10T00:00:00.000Z');

  it('accepts somebody this app will train', () => {
    expect(isUsableBirthDate(new Date(Date.UTC(2000, 5, 15)), now)).toBe(true);
  });

  /**
   * False rather than a clamp, so the screen can say so. A wrong answer here
   * sets the starting weights for somebody who does not exist, and the row it
   * writes looks perfectly valid afterwards.
   */
  it('refuses a date that does not belong to a lifter', () => {
    expect(isUsableBirthDate(null, now)).toBe(false);
    expect(isUsableBirthDate(new Date(Date.UTC(2020, 0, 1)), now)).toBe(false);
    expect(isUsableBirthDate(new Date(Date.UTC(1890, 0, 1)), now)).toBe(false);
    expect(isUsableBirthDate(new Date(Date.UTC(2030, 0, 1)), now)).toBe(false);
  });

  /** The boundary is an age, so it moves with the birthday and not the year. */
  it('counts the birthday, not the year', () => {
    const thirteenTomorrow = new Date(Date.UTC(2013, 8, 11));
    expect(isUsableBirthDate(thirteenTomorrow, now)).toBe(false);
    expect(isUsableBirthDate(new Date(Date.UTC(2013, 8, 10)), now)).toBe(true);
  });
});

describe('isUsableBodyweight', () => {
  it('accepts a person', () => {
    for (const kg of [45, 82.5, 140]) expect(isUsableBodyweight(kg), String(kg)).toBe(true);
    expect(isUsableBodyweight(MIN_BODYWEIGHT_KG)).toBe(true);
    expect(isUsableBodyweight(MAX_BODYWEIGHT_KG)).toBe(true);
  });

  /** A missing digit, grams, or a height in the wrong box. */
  it('catches a slip rather than a real weight', () => {
    for (const kg of [0, 8.2, 825, 82_500, -80, Number.NaN]) {
      expect(isUsableBodyweight(kg), String(kg)).toBe(false);
    }
  });
});

describe('a name Apple already gave', () => {
  const steps = welcomeSteps(true);

  it('is not asked for again', () => {
    expect(steps).not.toContain('name');
    expect(steps).toHaveLength(ONBOARDING_STEPS.length - 1);
    expect(welcomeSteps(false)).toEqual(ONBOARDING_STEPS);
  });

  it('is stepped over going forward and back', () => {
    expect(nextStep('language', steps)).toBe('dob');
    expect(previousStep('dob', steps)).toBe('language');
    expect(previousStep('language', steps)).toBeNull();
    expect(nextStep('guidance', steps)).toBeNull();
  });

  it('is left out of the count', () => {
    expect(progressOf('language', steps)).toEqual({ position: 1, total: steps.length });
    expect(progressOf('dob', steps)).toEqual({ position: 2, total: steps.length });
    expect(progressOf('guidance', steps).position).toBe(steps.length);
  });

  it('still leads on from its own URL, typed by hand', () => {
    expect(nextStep('name', steps)).toBe('dob');
    expect(previousStep('name', steps)).toBe('language');
  });
});
