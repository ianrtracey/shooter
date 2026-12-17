/** Weapon registry. To add a gun: create a file next to this one and add it to the list. */
import type { WeaponDef } from '../weapon';
import pipsqueak from './pipsqueak';
import scattercan from './scattercan';
import arcLance from './arc-lance';
import rattler from './rattler';

export const WEAPONS: WeaponDef[] = [pipsqueak, scattercan, rattler, arcLance];
export const WEAPON_BY_ID: Record<string, WeaponDef> = Object.fromEntries(WEAPONS.map((w) => [w.id, w]));
export const SIDEARM = 'pipsqueak';
