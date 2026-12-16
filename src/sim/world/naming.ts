/**
 * Period-flavoured names and addresses for generated buildings and roads.
 * All names are fictional.
 */
import type { Rng } from '../core/rng';
import type { BuildingKind } from '../core/types';

const SURNAMES = [
  'Abernathy', 'Ashcombe', 'Blackwood', 'Brannigan', 'Brightwater', 'Castellan', 'Cogsworth',
  'Delacroix', 'Dunmore', 'Eckhart', 'Esposito', 'Fairweather', 'Finchley', 'Fitzgerald',
  'Gallagher', 'Greenhalgh', 'Halloran', 'Hargreave', 'Ironside', 'Jessop', 'Kaminski',
  'Kowalczyk', 'Lindqvist', 'Lombardi', 'Marchetti', 'Moreau', 'Mulcahy', 'Novak',
  "O'Rourke", 'Pemberton', 'Petrakis', 'Quill', 'Ravensworth', 'Rosenthal', 'Schreiber',
  'Sorensen', 'Steinmetz', 'Thackeray', 'Tolliver', 'Underhill', 'Van Tassel', 'Vasquez',
  'Wexley', 'Whitlock', 'Yardley', 'Zimmerman',
];

const RESIDENTIAL = ['Tenement', 'Buildings', 'Flats', 'Court', 'Row', 'Lodging House'];
const COMMERCIAL = [
  'Dry Goods', 'Mercantile Exchange', 'Department Store', 'Savings Bank', 'Chemist',
  'Telegraph Office', 'Hotel', 'Chop House', 'Printing House', 'Haberdashery',
  'Clockmakers', 'Instrument Makers', 'Coffee Exchange', 'Insurance Company',
];
const FACTORY = [
  'Ironworks', 'Foundry', 'Boilerworks', 'Gearworks', 'Brass Works', 'Textile Mill',
  'Sugar Refinery', 'Brewery', 'Rope Walk', 'Locomotive Shop', 'Pneumatic Works', 'Rivet Works',
  'Valve & Gauge Co.', 'Piston Works',
];

export function buildingName(kind: BuildingKind, rng: Rng, powerIndex: number): string {
  switch (kind) {
    case 'power':
      return `Steam Station No. ${powerIndex}`;
    case 'residential':
      return `${rng.pick(SURNAMES)} ${rng.pick(RESIDENTIAL)}`;
    case 'commercial':
      return `${rng.pick(SURNAMES)} ${rng.pick(COMMERCIAL)}`;
    case 'factory':
      return `${rng.pick(SURNAMES)} ${rng.pick(FACTORY)}`;
  }
}

const AVENUE_NAMES = [
  'First Avenue', 'Second Avenue', 'Third Avenue', 'Lexington Avenue', 'Fifth Avenue',
  'Sixth Avenue', 'Seventh Avenue', 'Eighth Avenue', 'Ninth Avenue', 'Tenth Avenue',
  'Eleventh Avenue', 'Twelfth Avenue',
];

const DOWNTOWN_STREETS = [
  'Battery Place', 'Whitehall Street', 'Pearl Street', 'Wall Street', 'Fulton Street',
  'Chambers Street', 'Canal Street', 'Houston Street',
];

function ordinal(n: number): string {
  const mod100 = n % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${n}th`;
  switch (n % 10) {
    case 1: return `${n}st`;
    case 2: return `${n}nd`;
    case 3: return `${n}rd`;
    default: return `${n}th`;
  }
}

/**
 * Names avenues relative to the central avenue ("Fifth Avenue"), numbering
 * eastwards down and westwards up, as in Manhattan.
 */
export function avenueName(x: number, centerX: number, spacing: number): string {
  const k = Math.round((x - centerX) / spacing);
  const i = 4 - k;
  return AVENUE_NAMES[i] ?? `Avenue ${String.fromCharCode(65 + Math.abs(k))}`;
}

/** Names a street by its rank counted from the southern tip (0 = southernmost). */
export function streetName(rankFromSouth: number, eastSide: boolean): string {
  const historic = DOWNTOWN_STREETS[rankFromSouth];
  if (historic) return historic;
  const n = rankFromSouth - DOWNTOWN_STREETS.length + 1;
  return `${eastSide ? 'East' : 'West'} ${ordinal(n)} Street`;
}
