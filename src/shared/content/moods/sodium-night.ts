import { defineMood } from '../mood';

export default defineMood({
  id: 'sodium-night', name: 'Sodium Night', weight: 1,
  skyTop: '#060b14', skyBottom: '#1d3a44', fog: 0x1d3a44, fogDensity: 0.017,
  ambient: [0x3a5580, 2.6], sun: [0x6f90c8, 1.5, [-0.4, 1, 0.5]],
  palette: { wall: '#676d76', wall2: '#4a4f58', floor: '#3a4049', metal: '#2c3036', accent1: '#d0581c', accent2: '#19b3ad' },
  grade: [0.98, 1.0, 1.08], exposure: 1.6, viewLight: [0xff9a4a, 2],
});
