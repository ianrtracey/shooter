import { defineMood } from '../mood';

export default defineMood({
  id: 'sunbleached', name: 'Sunbleached', weight: 1,
  skyTop: '#5d8fd0', skyBottom: '#e6dcc0', fog: 0xe6dcc0, fogDensity: 0.009,
  ambient: [0xa9b6d4, 1.5], sun: [0xfff0cf, 3.4, [0.55, 1, 0.45]],
  palette: { wall: '#dccfb2', wall2: '#c9b994', floor: '#e6dfcd', metal: '#7d838b', accent1: '#d4382a', accent2: '#ebb41c' },
  grade: [1.04, 1.0, 0.95], exposure: 1.05, viewLight: [0xfff0d0, 2.5],
});
