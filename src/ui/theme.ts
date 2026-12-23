/**
 * App colours and shared sizes.
 *
 * Colour carries meaning: green is only ever used for real live playback,
 * amber for "not live", red for an open microphone, sign-out and errors, and
 * blue for actions and selected controls.
 */
export const color = {
  bg: '#101113',
  surface: '#1b1d20',
  raised: '#2a2d32',
  line: '#3a3e45',
  text: '#f4f4f2',
  muted: '#aeb3bb',
  accent: '#8ec5ff',
  onAccent: '#0b2239',
  live: '#4ade80',
  warn: '#ffd9a0',
  danger: '#ff9b93',
  talk: '#d92d20',
  /** Backing for the few labels that sit on a picture. */
  scrim: 'rgba(12,13,15,0.78)',
};

/** Smallest comfortable touch target (Material: 48 dp). */
export const TOUCH = 48;
export const GUTTER = 16;
