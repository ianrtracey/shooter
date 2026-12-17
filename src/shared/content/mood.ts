/** A mood is a lighting and color look applied to any generated map. */
export interface MoodDef {
  id: string;
  name: string;
  weight: number;
  skyTop: string; skyBottom: string;
  fog: number; fogDensity: number;
  ambient: [number, number]; // color, intensity
  sun: [number, number, [number, number, number]]; // color, intensity, direction
  palette: { wall: string; wall2: string; floor: string; metal: string; accent1: string; accent2: string };
  grade: [number, number, number]; // per channel multiply in the retro pass
  exposure: number; // brightness before tone mapping
  viewLight: [number, number]; // viewmodel key light color, intensity
}
export const defineMood = (m: MoodDef) => m;
