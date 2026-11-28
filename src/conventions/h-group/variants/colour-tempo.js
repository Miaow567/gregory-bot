import { CLUE } from '../../../constants.js';
import { colourableSuits, cardTouched } from '../../../variants.js';
import { CLUE_INTERP, FOCUS_INTERP, LEVEL } from '../h-constants.js';
import { is_trash_clue } from '../clue-interpretation/interpret-cm.js';

/** @typedef {import('../../h-group.js').default} Game */
/** @typedef {import('../../../basics/Action.ts').ClueAction} ClueAction */
/** @typedef {import('../../../types.js').FocusResult} FocusResult */

/**
 * The default reading of a Brown colour clue focused on chop.
 * @param {Game} game
 * @param {ClueAction} action
 * @param {FocusResult} focus
 */
export function brownChopReading({ state, common }, { clue, target }, { chop, focus_interp }) {
	if (!chop || focus_interp !== FOCUS_INTERP.NORMAL || clue.type !== CLUE.COLOUR ||
		colourableSuits(state.variant)[clue.value] !== 'Brown')
		return;

	// The Always Loaded Principle requires an action the table already knows about.
	return common.thinksLoaded(state, target, { assume: false, symmetric: true }) ? CLUE_INTERP.PLAY : CLUE_INTERP.SAVE;
}

/**
 * @param {Game} game
 * @param {ClueAction} action
 */
export function brownDoubleClue(game, action) {
	const { state, common } = game;
	const { target, giver, list, clue } = action;
	const colour = colourableSuits(state.variant)[clue.value];
	if (clue.type !== CLUE.COLOUR || colour !== 'Brown' || list.length < 2 ||
		list.some(order => !state.deck[order].clued))
		return;

	// Only clues from this round, between the recipient's previous and next turn.
	const sinceTarget = (state.numPlayers + giver - target) % state.numPlayers;
	const start = Math.max(0, state.turn_count - sinceTarget + 1);
	const previous = state.actionList.slice(start, state.turn_count).flat().filter((event) =>
		event.type === 'clue' && event.target === target && event.clue.type === clue.type && event.clue.value === clue.value);
	const first = previous[0];
	if (previous.length !== 1 || first.type !== 'clue' || !first.list.every(order => list.includes(order)))
		return;

	const suitIndex = state.variant.suits.indexOf(colour);
	const orders = state.hands[target].filter(order => list.includes(order)).reverse();
	if (common.thoughts[orders[0]].chop_when_first_clued)
		orders.push(orders.shift());
	if (orders.every((order, offset) =>
		common.thoughts[order].possible.has({ suitIndex, rank: state.play_stacks[suitIndex] + 1 + offset })))
		return { suitIndex, orders, previous: first };
}

/**
 * @param {Game} game
 * @param {ClueAction} action
 */
export function brownPosition(game, action) {
	const { state, common } = game;
	const { target, giver, list, clue } = action;
	const suitIndex = state.variant.suits.indexOf('Brown');
	if (suitIndex === -1 || game.level < LEVEL.TEMPO_CLUES || clue.type !== CLUE.RANK)
		return;

	const hand = state.hands[target];
	const order = hand[clue.value - 1];
	const brown = hand.filter(o => state.deck[o].clued && common.thoughts[o].possible.every(id => id.suitIndex === suitIndex));
	const identity = { suitIndex, rank: state.play_stacks[suitIndex] + 1 };
	if (brown.length < 2 || brown.at(-1) === order || !brown.includes(order) ||
		!common.thoughts[order].possible.has(identity) || !state.isPlayable(identity))
		return;

	const chop = common.chop(hand, state);
	const oldestNew = hand.findLastIndex(o => list.includes(o) && !state.deck[o].clued);
	const trashPush = list.includes(chop) && hand.slice(0, hand.indexOf(chop)).some(o =>
		!list.includes(o) && common.thoughts[o].status === undefined);
	if (trashPush || (oldestNew >= 0 && hand.slice(oldestNew + 1).some(o => !common.thoughts[o].saved)) ||
		!list.every(o => is_trash_clue(game, giver, clue, target, o, common)))
		return;

	return { suitIndex, orders: [order] };
}

/**
 * @param {Game} game
 * @param {ClueAction} action
 */
export function omniMudClue(game, action) {
	const { state, common } = game;
	const { target, giver, list, clue } = action;
	const suitIndex = state.variant.suits.indexOf('Omni');
	if (suitIndex === -1 || game.level < LEVEL.TEMPO_CLUES || clue.type !== CLUE.COLOUR ||
		list.some(order => !state.deck[order].clued && !is_trash_clue(game, giver, clue, target, order, common)))
		return;

	const hand = state.hands[target];
	const identity = { suitIndex, rank: state.play_stacks[suitIndex] + 1 };
	const orders = hand.filter(order => list.includes(order) && state.deck[order].clued &&
		common.thoughts[order].possible.has(identity) &&
		common.thoughts[order].possible.every(id => id.suitIndex === suitIndex || !cardTouched(id, state.variant, clue)))
		.reverse();
	if (orders.length === 0 || !state.isPlayable(identity))
		return;

	const offset = (colourableSuits(state.variant).length - 1 - clue.value) % orders.length;
	return { suitIndex, orders: [orders[offset]] };
}
