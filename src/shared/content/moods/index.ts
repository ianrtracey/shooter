/** Mood registry. A new mood is one file: colors, fog and light. */
import type { MoodDef } from '../mood';
import sodiumNight from './sodium-night';
import sunbleached from './sunbleached';

export const MOODS: MoodDef[] = [sodiumNight, sunbleached];
export const MOOD_BY_ID: Record<string, MoodDef> = Object.fromEntries(MOODS.map((m) => [m.id, m]));
