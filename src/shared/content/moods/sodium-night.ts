import { defineMood } from '../mood';

export default defineMood({
  id: 'sodium-night', name: 'Sodium Night', weight: 1,
  skyTop: '#03060d', skyBottom: '#16303a', fog: 0x15262e, fogDensity: 0.016,
  ambient: [0x5a6f96, 1.1], sun: [0x8aa6d8, 1.2, [-0.4, 1, 0.5]],
  palette: { wall: '#6d727b', wall2: '#4c515a', floor: '#3c424b', metal: '#30353c', accent1: '#d0581c', accent2: '#19b3ad' },
  grade: [1.0, 1.0, 1.05], exposure: 1.5, viewLight: [0xffa45a, 2],
  sky: { horizon: '#24485a', sunDisc: 0.6, clouds: 0.25, stars: 1, glow: '#9fc2ff' },
  envIntensity: 0.55,
  lamps: [0xffa14a, 22],
  look: { bloom: 0.09, contrast: 1.06, saturation: 1.1, vignette: 0.4 },
});
