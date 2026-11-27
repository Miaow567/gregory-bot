import { ACTION, CLUE } from '../../../constants.js';
import { colourableSuits, hasInvertedSuit, isInverted } from '../../../variants.js';

/** @typedef {import('../../h-group.js').default} Game */
/** @typedef {import('../../../basics/Action.ts').ClueAction} ClueAction */
/** @typedef {import('../../../basics/Action.ts').PerformAction} PerformAction */

/**
 * @param {import('../../../variants.js').Variant} variant
 * @param {import('../../../types.js').BaseClue} clue
 */
export function orangeColour(variant, clue) {
	return clue.type === CLUE.COLOUR && colourableSuits(variant)[clue.value] === 'Orange';
}

/**
 * Translate the team's intended action using the acting seat's own reasoning.
 * A normal discard on an unidentified chop can accidentally play an Orange.
 * @param {Game} game
 * @param {PerformAction} move
 * @param {number} [seat]
 * @returns {PerformAction}
 */
export function orangeRequest(game, move, seat = game.state.ourPlayerIndex) {
	const { state } = game;
	if (!hasInvertedSuit(state.variant) || move.request !== undefined ||
		(move.type !== ACTION.PLAY && move.type !== ACTION.DISCARD))
		return move;

	const thought = game.players[seat].thoughts[move.target];
	const possibilities = thought?.possibilities;
	const inverted = possibilities?.length > 0 && possibilities.every(id => isInverted(state.variant, id));
	return { ...move, request: (move.type === ACTION.PLAY) !== inverted ? 'play' : 'discard' };
}

/**
 * A new Orange colour clue on chop prevents the recipient from blindly
 * discarding an Orange. Single 2 and 5 saves normally use their ranks.
 * @param {Game} game
 * @param {ClueAction} action
 * @param {number} focus
 */
export function orangeFixIds(game, action, focus) {
	const { state, common } = game;
	const { clue, list } = action;
	if (!orangeColour(state.variant, clue) || !state.deck[focus].newly_clued)
		return;

	const possible = common.thoughts[focus].possible;
	const many = list.filter(order => state.deck[order].newly_clued).length > 1;
	const orange = possible.filter(id => isInverted(state.variant, id));
	const ids = possible.intersect(orange.filter(id => state.isBasicTrash(id) || many && id.rank >= 2 ||
		id.rank === 3 || id.rank === 4 || id.rank === 2 && state.baseCount(id) > 0));

	// If a teammate uses the colour for a known 2 or 5, retain the legal identity.
	return ids.length > 0 ? ids : possible.intersect(orange);
}

/**
 * @param {Game} game
 * @param {import('../advanced/clue-context.js').ClueContext} ctx
 */
export function orangeTrashReading(game, ctx) {
	const { state } = game;
	if (!hasInvertedSuit(state.variant) || ctx.clue.type !== CLUE.RANK)
		return false;
	const ordinary = ctx.ids.filter(id => id.rank === ctx.clue.value && !isInverted(state.variant, id));
	return ordinary.length > 0 && ordinary.every(id => state.isBasicTrash(id));
}

/**
 * Prevent an immediate discard strike when a teammate would discard an
 * unmarked Orange. Let an immediately playable Orange go to the discard pile.
 * @param {Game} game
 * @returns {PerformAction | undefined}
 */
export function urgentOrangeSave(game) {
	const { state, common, me } = game;
	if (!hasInvertedSuit(state.variant) || state.clue_tokens === 0)
		return;
	const target = state.nextPlayerIndex(state.ourPlayerIndex);
	const hand = state.hands[target];
	const chop = common.chop(hand);
	if (chop === undefined || common.thinksLoaded(state, target))
		return;
	const card = state.deck[chop];
	if (!isInverted(state.variant, card) || state.isPlayable(card))
		return;

	const colour = colourableSuits(state.variant).indexOf(state.variant.suits[card.suitIndex]);
	const newOrange = hand.filter(order => state.deck[order].suitIndex === card.suitIndex && !state.deck[order].clued);
	const existingCopy = state.hands.some((cards, seat) => seat !== state.ourPlayerIndex && cards.some(order =>
		order !== chop && state.deck[order].matches(card) && common.chop(cards) !== order));
	const preferRank = newOrange.length === 1 && (card.rank === 5 ||
		(card.rank === 2 && !state.isBasicTrash(card) && !existingCopy &&
		 (state.isCritical(card) || !state.ourHand.some(order => me.thoughts[order].possible.has(card)))));
	if (preferRank) {
		const rank = { type: CLUE.RANK, value: card.rank };
		if (state.clueTouched(hand, rank).includes(chop))
			return { type: ACTION.RANK, value: card.rank, target };
	}
	if (colour !== -1)
		return { type: ACTION.COLOUR, value: colour, target };
}
