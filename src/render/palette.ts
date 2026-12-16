/** Engraved-map palette shared by the canvas renderer. */
import type { BuildingKind } from '../sim';

export const PALETTE = {
  water: '#1c3432',
  waterInk: '#c9d8c4',
  land: '#d9c69b',
  landSpeckle: '#b9a272',
  road: '#efe2bf',
  park: '#7f9160',
  parkTree: '#4f6138',
  ink: '#24180e',
  label: '#3b2a18',
  waterLabel: 'rgba(222, 232, 214, 0.55)',
  night: '#0b1018',
  lamplight: '#ffcf6b',
  smoke: '#5d554d',
  toWork: '#f0a32e',
  toHome: '#86c4d6',
  hover: '#f6d27a',
  selected: '#ffe9a8',
} as const;

export const BUILDING_FILL: Record<BuildingKind, string> = {
  residential: '#a1503a',
  commercial: '#c39232',
  factory: '#4d4943',
  power: '#8e3c1d',
};

export const BUILDING_LABEL: Record<BuildingKind, string> = {
  residential: 'Tenement',
  commercial: 'Commerce',
  factory: 'Manufactory',
  power: 'Steam Station',
};

export const BUILDING_PLURAL: Record<BuildingKind, string> = {
  residential: 'Tenements',
  commercial: 'Commercial houses',
  factory: 'Manufactories',
  power: 'Steam stations',
};
