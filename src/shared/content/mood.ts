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
  grade: [number, number, number]; // per channel multiply in the post pass
  exposure: number; // brightness before tone mapping
  viewLight: [number, number]; // viewmodel key light color, intensity
  /** Optional finishing: everything here has a sensible default. */
  sky?: {
    horizon?: string; // color band at the horizon (defaults to skyBottom)
    sunDisc?: number; // 0 hides the sun disc (night), 1 = normal size
    clouds?: number; // 0..1 cloud cover
    stars?: number; // 0..1
    glow?: string; // halo color around the sun / moon
  };
  /** Image-based lighting strength (sky reflections and fill). */
  envIntensity?: number;
  /** Practical lights on the perimeter walls: color and intensity (omit for none). */
  lamps?: [number, number];
  /** Post: bloom strength, contrast, saturation, vignette. */
  look?: { bloom?: number; contrast?: number; saturation?: number; vignette?: number };
}
export const defineMood = (m: MoodDef) => m;
