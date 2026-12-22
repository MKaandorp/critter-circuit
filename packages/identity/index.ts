/**
 * Gives every critter and course a recognizable identity, e.g. "a Mosswump
 * named Pipkin" on "Crooked Ridge". The species is derived from the creature's
 * code; the individual's name and colour from its brain; the name of a course
 * from the course's code. Everything is derived, so nothing is stored in
 * URLs and simulation results are unaffected.
 *
 * Changing the word lists or the hashing renames every existing critter or course.
 */
import {
	canonicalCreature,
	canonicalWorld,
	type CreatureDef,
	type WorldDef
} from '../challenges/index.ts';
import { hash64 } from '../shared/math.ts';

export interface CritterIdentity {
	species: string;
	name: string;
	/** "a Mosswump named Pipkin" */
	title: string;
	/** Colour of the root body. */
	color: string;
	/** One colour per body, in body order. */
	colors: string[];
}

const SPECIES_STARTS =
	'Acorn Bog Bramble Bumble Cinder Clover Cobble Copper Dapple Dune Ember Fluff Frost Fuzz Gloom Honey Juniper Marsh Meadow Mire Moss Mud Nettle Pickle Puddle Ripple Rust Snuffle Thistle Thunder Velvet Willow Wobble'.split(
		' '
	);
const SPECIES_ENDINGS =
	'beetle bop doodle drake gloop gob grub hog imp ling loper mite moth mutt newt nook pup shrew skink snout toad wock wump wyrm'.split(
		' '
	);

const STARTS =
	'Bon Bram Bub Dab Dob Fen Fern Fid Fiz Glim Gum Hob Hum Jam Jin Kip Lum Mar Mim Min Mop Mun Nib Nim Nod Pip Pom Quib Rob Rum Sprig Tam Tib Tum Twig Wim Wob Zig Zum'.split(
		' '
	);
const ENDINGS =
	'bean bell bert bit bo bug by kin let ley nut puff ric socks ster sy toes ton wick wig'.split(
		' '
	);

const COURSE_STARTS =
	'Ancient Biscuit Breezy Bright Broken Cheery Chilly Crooked Crumbly Dizzy Dusty Eager Echo Fabled Foggy Forgotten Giddy Golden Grand Grumpy Hasty Hidden Howling Humble Hushed Jolly Lazy Lonely Lucky Marble Merry Midnight Misty Mossy Muddy Noisy Old Peppery Proud Quiet Restless Rowdy Rusty Secret Silver Sleepy Soggy Stormy Sunny Tangled Tiny Topsy Twilight Twisted Wandering Whispering Wild Windy Wonky Yonder'.split(
		' '
	);
/** What a course is known for; the first one that applies counts. */
const COURSE_KINDS: [(w: WorldDef) => boolean, string][] = [
	[(w) => w.ground.gaps.length > 0, 'Canyon Chasm Gap Gorge Gulch Hop Leap Ravine'],
	[(w) => has(w, 'steps'), 'Ladder Landing Stairs Stairway Steps Temple Terrace Tower'],
	[(w) => has(w, 'ramp'), 'Climb Crest Heights Hill Peak Ridge Rise Slope'],
	[(w) => w.ground.friction < 0.5, 'Drift Glide Ice Lake Rink Skid Slide Slip'],
	[(w) => has(w, 'scatter'), 'Crumble Gravel Jumble Moraine Pebbles Rubble Scramble Shingle'],
	[(w) => w.obstacles.length > 0, 'Alley Corridor Crossing Lane Maze Passage Run Trail'],
	[() => true, 'Dash Field Flats Green Meadow Mile Plain Sprint']
];

function has(world: WorldDef, type: WorldDef['obstacles'][number]['type']): boolean {
	return world.obstacles.some((o) => o.type === type);
}

/** Spreads small input differences over all bits (murmur3 finalizer). */
function mix(h: number): number {
	h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
	h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
	return (h ^ (h >>> 16)) >>> 0;
}

function combine(hash: number, starts: string[], endings: string[]): string {
	const pick = hash % (starts.length * endings.length);
	return starts[Math.floor(pick / endings.length)] + endings[pick % endings.length];
}

/** Species name derived from the creature's code, so identical creatures share a species. */
export function speciesName(creature: CreatureDef): string {
	const code = canonicalCreature(creature);
	return combine(mix(parseInt(hash64(code).slice(0, 8), 16)), SPECIES_STARTS, SPECIES_ENDINGS);
}

/** Course name derived from its code; the last word hints at what is on the course. */
export function courseName(world: WorldDef): string {
	const hash = mix(parseInt(hash64(canonicalWorld(world)).slice(0, 8), 16));
	const places = COURSE_KINDS.find(([applies]) => applies(world))![1].split(' ');
	const pick = hash % (COURSE_STARTS.length * places.length);
	return `${COURSE_STARTS[Math.floor(pick / places.length)]} ${places[pick % places.length]}`;
}

export function critterIdentity(creature: CreatureDef, brain: string): CritterIdentity {
	// Surrounding whitespace is easily lost when copying a brain around.
	const hash = hash64(brain.trim());
	const nameHash = mix(parseInt(hash.slice(0, 8), 16));
	const colorHash = mix(parseInt(hash.slice(8, 16), 16));

	const name = combine(nameHash, STARTS, ENDINGS);
	const species = speciesName(creature);
	const article = /^[aeiou]/i.test(species) ? 'an' : 'a';

	// Skip greens (85-165 degrees), which disappear against the grass.
	const hue = (165 + (colorHash / 4294967296) * 280) % 360;
	const palette = creature.bodies.map((b) => toHsl(b.color));
	const turn = hue - palette[0][0];
	// Turn the whole palette, so the species keeps its own light and dark parts.
	const colors = palette.map(([h, s, l]) => fromHsl(h + turn, Math.max(s, 0.4), l));

	return { species, name, title: `${article} ${species} named ${name}`, color: colors[0], colors };
}

function toHsl(hex: string): [number, number, number] {
	const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
	const max = Math.max(r, g, b);
	const min = Math.min(r, g, b);
	const l = (max + min) / 2;
	const d = max - min;
	if (d === 0) return [0, 0, l];
	const s = d / (1 - Math.abs(2 * l - 1));
	const h = max === r ? (g - b) / d : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
	return [h * 60, s, l];
}

function fromHsl(h: number, s: number, l: number): string {
	const a = s * Math.min(l, 1 - l);
	const channel = (n: number) => {
		const k = (((n + h / 30) % 12) + 12) % 12;
		const value = l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
		return Math.round(value * 255)
			.toString(16)
			.padStart(2, '0');
	};
	return `#${channel(0)}${channel(8)}${channel(4)}`;
}
