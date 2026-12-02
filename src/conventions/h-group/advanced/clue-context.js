import { CLUE } from '../../../constants.js';
import { determine_focus, stall_severity } from '../hanabi-logic.js';
import { isInverted, variantRegexes } from '../../../variants.js';
import { CLUE_INTERP } from '../h-constants.js';
import { brownChopReading } from '../variants/colour-tempo.js';
import { directPlayClue, finessePositions, followingPlayers, knownDuplicate, literalIds, publicPlays, safeOrders, same, useful, visibleIdentity } from './table.js';

/** @typedef {import('../../h-group.js').default} Game */
/** @typedef {import('../../../types.js').Identity} Identity */
/** @typedef {import('../../../basics/Action.ts').ClueAction} ClueAction */

/**
 * @param {Game} game
 * @param {ClueAction} action
 * @param {number} [observer]
 */
export function clueContext(game, action, observer = game.state.ourPlayerIndex) {
	const { state, common } = game;
	const { giver, target, list, clue } = action;
	const hand = state.hands[target];
	const result = determine_focus(game, hand, common, list, giver, target, clue);
	const fresh = hand.filter(o => list.includes(o) && !state.deck[o].clued);
	const positions = state.hands.map((_, seat) => finessePositions(game, seat));
	const ids = literalIds(game, target, result.focus, action);
	const focusId = visibleIdentity(game, observer, result.focus);
	const next = state.nextPlayerIndex(giver);
	const second = state.nextPlayerIndex(next);
	const chop = common.chop(hand, state);
	const assumedOnes = clue.type === CLUE.RANK && clue.value === 1 && fresh.includes(result.focus) && state.includesVariant(variantRegexes.pinkish);
	/**
	 * @param {Identity[]} candidates
	 * @param {number} seat
	 */
	const knowsTrash = (candidates, seat) => {
		const possible = assumedOnes ? candidates.filter(id => id.rank === 1) : candidates;
		return possible.length > 0 && possible.every(id => state.isBasicTrash(id) || knownDuplicate(game, seat, id, [result.focus]));
	};
	const knownTrash = knowsTrash(ids, target);
	const sharedTrash = knownTrash && knowsTrash(literalIds(game, target, result.focus, action, giver), giver);
	const repeated = fresh.length === 0 && list.every(o => state.deck[o].clues.some(c => c.type === clue.type && c.value === clue.value));
	const filledIn = list.some(o => state.deck[o].clued && !state.deck[o].clues.some(c => c.type === clue.type && c.value === clue.value));
	const chopMove = fresh.length === 0 ? [] :
		hand.slice(hand.indexOf(fresh.at(-1)) + 1).filter(o => !list.includes(o) && !common.thoughts[o].saved);

	// A repeated clue can still convey information as stacks and connections change.
	const noInformation = repeated && !result.positional && !state.isPlayable(focusId ?? { suitIndex: -1, rank: -1 }) &&
		!ids.some(id => common.thoughts[result.focus].possibilities.has(id) && state.isPlayable(id));
	const rank5 = clue.type === CLUE.RANK && clue.value === 5;
	const lowScore = state.score < 2 * state.variant.suits.length;
	return { ...result, action, observer, giver, target, hand, list, clue, fresh, focusId, ids, chopOrder: chop,
		chopMove, positions, next, second, knownTrash, sharedTrash, noInformation, rank5, lowScore, repeated, filledIn,
		brownSave: brownChopReading(game, action, result) === CLUE_INTERP.SAVE,
		severity: stall_severity(state, common, giver) };
}

/** @typedef {ReturnType<typeof clueContext>} ClueContext */

/**
 * @param {Game} game
 * @param {ClueContext} ctx
 * @param {number} seat
 * @param {number} order
 */
export function playableSlot(game, ctx, seat, order) {
	if (order === undefined || !game.state.hands[seat].includes(order))
		return false;
	const id = visibleIdentity(game, ctx.observer, order);
	const playable = id => game.state.isPlayable(id) && !isInverted(game.state.variant, id);
	return id ? playable(id) : game.common.thoughts[order].possible.some(playable);
}

/**
 * @param {Game} game
 * @param {ClueContext} ctx
 * @param {number} seat
 * @param {number} [offset]
 */
export function blindStep(game, ctx, seat, offset = 0) {
	const order = ctx.positions[seat][offset];
	if (playableSlot(game, ctx, seat, order))
		return { seat, order, immediate: true };
}

/**
 * Count practical alternatives to a 5 stall from the point of view of the
 * player evaluating it. A sole 2 save can be blocked by the Visible Rule.
 * @param {Game} game
 * @param {ClueContext} ctx
 */
export function stallAlternatives(game, ctx) {
	const { state, common } = game;
	const plays = [];
	const saves = [];
	for (const seat of followingPlayers(state, ctx.giver)) {
		for (const order of state.hands[seat]) {
			const id = visibleIdentity(game, ctx.observer, order);
			if (!id || common.thoughts[order].saved || !useful(game, ctx.observer, order))
				continue;
			if (state.isPlayable(id) && directPlayClue(game, ctx.observer, seat, order)) {
				plays.push({ seat, order });
				continue;
			}
			if (order === common.chop(state.hands[seat]) && (state.isCritical(id) || id.rank === 2) &&
				!state.hands.some((hand, other) => other !== ctx.giver && hand.some(o => o !== order &&
					same(visibleIdentity(game, ctx.observer, o), id))))
				saves.push({ seat, order, id });
		}
	}

	const occupied = publicPlays(game, ctx.giver).length > 0 || safeOrders(game, ctx.giver).length > 0;
	const onlyTwoSave = !occupied && plays.length === 0 && saves.length === 1 && saves[0].id.rank === 2;
	const soleFinessePosition = plays.length === 1 && saves.length === 0 && ctx.positions[plays[0].seat][0] === plays[0].order;
	const canStall = ctx.severity > 1 || (state.early_game && !occupied &&
		(onlyTwoSave || (plays.length === 0 && saves.length === 0) || soleFinessePosition));
	return { canStall, onlyTwoSave, saves };
}
