/**
 * Switches for the app-lock feature. Change a value here instead of hunting
 * through the code.
 */
export const FEATURES = {
  /** Lock the app again when the student comes back to it after leaving. */
  relockOnReturn: true,
  /** How long the app must have been in the background before it locks again (ms). */
  relockAfterMs: 30_000,
} as const;