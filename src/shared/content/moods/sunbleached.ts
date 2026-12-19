import { defineMood } from '../mood';

export default defineMood({
  id: 'sunbleached', name: 'Sunbleached', weight: 1,
  skyTop: '#3f7cc8', skyBottom: '#e9dfc4', fog: 0xdcd6c6, fogDensity: 0.007,
  ambient: [0xa9b6d4, 0.8], sun: [0xfff0cf, 3.6, [0.55, 1, 0.45]],
  palette: { wall: '#dccfb2', wall2: '#c9b994', floor: '#d6cdb6', metal: '#7d838b', accent1: '#d4382a', accent2: '#d9a521' },
  grade: [1.03, 1.0, 0.96], exposure: 0.82, viewLight: [0xfff0d0, 2.5],
  sky: { horizon: '#f3ead6', sunDisc: 1, clouds: 0.45, stars: 0, glow: '#fff1d0' },
  envIntensity: 0.6,
  look: { bloom: 0.05, contrast: 1.05, saturation: 1.06, vignette: 0.28 },
});
