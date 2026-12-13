import { readFileSync } from 'node:fs';
import { CLUE } from './constants.js';
import { combineRegex } from './tools/util.js';

/**
 * @typedef {import('./types.js').Clue} Clue
 * @typedef {import('./types.js').BaseClue} BaseClue
 * @typedef {import('./types.js').Identity} Identity
 * 
 * @typedef JSONVariant
 * @property {number} id
 * @property {string} name
 * @property {string} [recipe]
 * @property {string[]} suits
 * @property {number} [specialRank]
 * @property {boolean} [specialRankAllClueColors]
 * @property {boolean} [specialRankAllClueRanks]
 * @property {boolean} [specialRankNoClueColors]
 * @property {boolean} [specialRankNoClueRanks]
 * @property {boolean} [specialRankDeceptive]
 * @property {boolean} [chimneys]
 * @property {boolean} [funnels]
 * @property {number} [criticalRank]
 * @property {number} [specialRank]
 * @property {number[]} [clueRanks]
 * 
 * @typedef {JSONVariant & { shortForms: string[] }} Variant
 */

const whitish = /White|Gray|Light|Null/;
const rainbowish = /Rainbow|Omni/;
const brownish = /Brown|Muddy|Cocoa|Null/;
const pinkish = /Pink|Omni/;
const dark = /Black|Dark|Gray|Cocoa/;
const prism = /Prism/;
const noColour = combineRegex(whitish, rainbowish, prism);
export const variantRegexes = {whitish, rainbowish, brownish, pinkish, dark, prism, noColour};

// Hanab Live game data, pinned alongside the protocol adapter (see NOTICE.md).
/** @type {JSONVariant[]} */
const variants = JSON.parse(readFileSync(new URL('./data/variants.json', import.meta.url), 'utf8'));
/** @type {{name: string, abbreviation: string, inverted?: boolean}[]} */
const colours = JSON.parse(readFileSync(new URL('./data/suits.json', import.meta.url), 'utf8'));
const invertedSuits = new Set(colours.filter(suit => suit.inverted).map(suit => suit.name));
const liveVariants = new Set([
	'No Variant',
	...[3, 4, 5, 6].map(count => `White (${count} Suits)`),
	...['Rainbow', 'Black', 'Pink', 'Brown', 'Omni', 'Orange']
		.flatMap(name => [5, 6].map(count => `${name} (${count} Suits)`))
]);
// Hanab Live now uses different standard suits for these two White IDs.
const liveWhiteLayouts = new Map([
	[26, { recipe: 'r-y-g-wh', suits: ['Red', 'Yellow', 'Green', 'White'] }],
	[27, { recipe: 'r-y-wh', suits: ['Red', 'Yellow', 'White'] }]
]);

/** @param {string} name */
export function isSupportedLiveVariant(name) {
	return liveVariants.has(name);
}

/** @param {Variant} variant */
export function hasInvertedSuit(variant) {
	return variant.suits.some(suit => invertedSuits.has(suit));
}

/**
 * @param {Variant} variant
 * @param {Identity} card
 */
export function isInverted(variant, card) {
	return invertedSuits.has(variant.suits[card.suitIndex]);
}

/**
 * Returns a variant's properties by its name or Hanab Live ID.
 * @param {string | number} name
 * @returns {Promise<Variant>}
 */
export async function getVariant(name) {
	const variant = variants.find(variant => typeof name === 'number' ? variant.id === name : variant.name === name);

	if (!variant)
		throw new Error(`Unknown Hanab Live variant: ${name}`);
	return { ...variant, shortForms: getShortForms(variant) };
}

/**
 * Resolve live rules by catalog ID, since the server can rename a variant.
 * @param {{ name: string, id?: number, recipe?: string, suits?: string[], stackSize?: number }} advertised
 * @returns {Promise<Variant>}
 */
export async function getLiveVariant({ name, id, recipe, suits, stackSize = 5 }) {
	const local = await getVariant(id ?? name);
	if (!isSupportedLiveVariant(local.name) || stackSize !== 5)
		throw new Error(`Unsupported variant rules for ${name}.`);

	const layout = liveWhiteLayouts.get(local.id);
	const rules = layout && layout.recipe === recipe ? { ...local, ...layout } : local;
	if ((recipe !== undefined && recipe !== rules.recipe) ||
		(suits && (suits.length !== rules.suits.length || suits.some((suit, index) => suit !== rules.suits[index]))))
		throw new Error(`The server's variant catalog differs from the installed rules for ${name}.`);

	return rules === local ? local : { ...rules, shortForms: getShortForms(rules) };
}

/**
 * Edits shortForms to have the correct acryonyms.
 * @param {JSONVariant} variant
 */
function getShortForms(variant) {
	const abbreviations = [];
	for (const suitName of variant.suits) {
		if (['Black', 'Pink', 'Brown'].includes(suitName)) {
			abbreviations.push(['k', 'i', 'n'][['Black', 'Pink', 'Brown'].indexOf(suitName)]);
		} else {
			const abbreviation = colours.find(colour => colour.name === suitName)?.abbreviation ?? suitName.charAt(0);
			if (abbreviations.includes(abbreviation.toLowerCase()))
				abbreviations.push(suitName.toLowerCase().split('').find(char => !abbreviations.includes(char)));
			else
				abbreviations.push(abbreviation.toLowerCase());
		}
	}
	return abbreviations;
}

/** @param {Variant} variant */
export function colourableSuits(variant) {
	return variant.suits.filter(suit => !variantRegexes.noColour.test(suit));
}

/**
 * Returns whether the card would be touched by the clue.
 * @param {Identity} card
 * @param {Variant} variant
 * @param {Omit<Clue, 'target'>} clue
 */
export function cardTouched(card, variant, clue) {
	const { type, value } = clue;
	const { suitIndex, rank } = card;
	const suit = variant.suits[suitIndex];

	const colourableSuits = variant.suits.filter(suit => !variantRegexes.noColour.test(suit));

	if (type === CLUE.COLOUR) {
		if (suitIndex === -1 || variantRegexes.whitish.test(suit))
			return false;

		if (variantRegexes.rainbowish.test(suit))
			return true;

		if (rank === variant.specialRank) {
			if (variant.specialRankAllClueColors)
				return true;
			else if (variant.specialRankNoClueColors)
				return false;
		}

		if (variantRegexes.prism.test(suit))
			return ((rank - 1) % colourableSuits.length) === value;

		return variant.suits[suitIndex] === colourableSuits[value];
	}
	else if (type === CLUE.RANK) {
		if (rank === -1 || variantRegexes.brownish.test(suit))
			return false;

		if (rank === variant.specialRank) {
			if (variant.specialRankAllClueRanks)
				return rank != value;
			if (variant.specialRankNoClueRanks)
				return false;

			if (variant.specialRankDeceptive)
				return (suitIndex % 4) + (variant.specialRank === 1 ? 2 : 1) === value && rank != value;
		}

		if (variantRegexes.pinkish.test(suit))
			return true;

		if (variant.chimneys)
			return rank >= value;

		if (variant.funnels)
			return rank <= value;

		return rank === value;
	}
}

/**
 * Generates a list of clues that would touch the card.
 * @param {Variant} variant
 * @param {number} target
 * @param {Identity} card
 * @param {{ excludeColour?: boolean, excludeRank?: boolean, save?: boolean }} [options] 	Any additional options.
 */
export function direct_clues(variant, target, card, options) {
	const direct_clues = [];

	if (!options?.excludeColour) {
		for (let suitIndex = 0; suitIndex < colourableSuits(variant).length; suitIndex++) {
			const clue = { type: CLUE.COLOUR, value: suitIndex, target };

			if (cardTouched(card, variant, clue))
				direct_clues.push(clue);
		}
	}

	if (!options?.excludeRank) {
		for (let rank = 1; rank <= 5; rank++) {
			const clue = { type: CLUE.RANK, value: rank, target };

			if ((variant.clueRanks?.includes(rank) ?? true) && cardTouched(card, variant, clue))
				direct_clues.push(clue);
		}
	}

	return direct_clues;
}

/**
 * @param {string[]} suits
 */
export function all_identities(suits) {
	const identities = [];

	for (let suitIndex = 0; suitIndex < suits.length; suitIndex++) {
		for (let rank = 1; rank <= 5; rank++)
			identities.push({ suitIndex, rank });
	}
	return identities;
}

/**
 * @param {BaseClue} clue
 * @param {Variant} variant
 */
export function find_possibilities(clue, variant) {
	return all_identities(variant.suits).filter(id => cardTouched(id, variant, clue));
}

/**
 * Returns the total number of cards for an identity.
 * @param {Variant} variant
 * @param {Identity} identity
 */
export function cardCount(variant, { suitIndex, rank }) {
	if (suitIndex === -1 || rank === -1)
		return 4;

	if (variantRegexes.dark.test(variant.suits[suitIndex]))
		return 1;

	if (variant.criticalRank === rank)
		return 1;

	return [3, 2, 2, 2, 1][rank - 1];
}
