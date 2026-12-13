/**
 * Scroll timeline of the White Gallery tour, shared by the 3D scene and the captions.
 * `p` is the scroll progress through the section, from 0 (top) to 1 (end).
 */

export type ChapterId = 'overview' | 'plan' | 'approach' | 'entrance' | 'spine' | 'lounge' | 'return' | 'finale';

export const CHAPTERS: { id: ChapterId; from: number; to: number; rail: string }[] = [
  { id: 'overview', from: 0, to: 0.12, rail: 'Pavilhão' },
  { id: 'plan', from: 0.12, to: 0.25, rail: 'Planta' },
  { id: 'approach', from: 0.25, to: 0.36, rail: 'Entrada' },
  { id: 'entrance', from: 0.36, to: 0.48, rail: 'Hall' },
  { id: 'spine', from: 0.48, to: 0.575, rail: 'Galeria' },
  { id: 'lounge', from: 0.575, to: 0.73, rail: 'Lounge' },
  { id: 'return', from: 0.73, to: 0.85, rail: 'Private Lounge' },
  { id: 'finale', from: 0.85, to: 1, rail: 'Planta do lounge' },
];

/** Cuts between scene modes happen at the peak of a short fade. */
export const CUT_IN = 0.36; // overview → interior
export const CUT_ISO = 0.85; // interior → isolated lounge
const FADE_W = 0.022;

export const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const smooth = (t: number) => {
  const x = clamp(t);
  return x * x * (3 - 2 * x);
};

/** Opacity and colour of the full-screen fade over the canvas. */
export function fadeAt(p: number): { alpha: number; color: string } {
  const a = clamp(1 - Math.abs(p - CUT_IN) / FADE_W);
  const b = clamp(1 - Math.abs(p - CUT_ISO) / FADE_W);
  return a >= b ? { alpha: smooth(a), color: '#f4f2ee' } : { alpha: smooth(b), color: '#171612' };
}

/** Opacity of a chapter caption: fades in after the chapter starts, out before it ends. */
export function captionAt(p: number, i: number): number {
  const c = CHAPTERS[i];
  const edge = 0.018;
  const first = i === 0;
  const last = i === CHAPTERS.length - 1;
  const fin = first ? 1 : smooth((p - c.from - 0.004) / edge);
  const fout = last ? 1 : smooth((c.to - 0.004 - p) / edge);
  return clamp(Math.min(fin, fout));
}

export function chapterIndexAt(p: number): number {
  const i = CHAPTERS.findIndex((c) => p < c.to);
  return i < 0 ? CHAPTERS.length - 1 : i;
}
