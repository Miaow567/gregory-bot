import { CLUE } from '../../../constants.js';
import { LEVEL } from '../h-constants.js';
import { cardTouched, colourableSuits } from '../../../variants.js';
import { connectionRoute, literalIds, knownDuplicate, publicIdentity, same, visibleIdentity } from './table.js';

/** @typedef {import('../../h-group.js').default} Game */
/** @typedef {import('../../../basics/Action.ts').ClueAction} ClueAction */

/**
 * Context overrides ordinary focus only when the previous focus is ruled out.
 * Rank self-finesses still use the normal rank focus.
 * @param {Game} game
 * @param {ClueAction} action
 * @param {number} chop
 */
export function invertedFocus(game, action, chop) {
	const { state, common } = game;
	const { clue, list, target, giver } = action;
	if (game.level < LEVEL.CONTEXT || clue.type !== CLUE.COLOUR || !list.includes(chop))
		return;

	// A multi-touch Black clue can be a save for a nonplayable Black
	// card on chop. The holder must keep that reading too.
	if (colourableSuits(state.variant)[clue.value] === 'Black' && list.length > 1 &&
		common.thoughts[chop].possible.some(id => cardTouched(id, state.variant, clue) && state.isCritical(id)))
		return;

	const hand = state.hands[target];
	const alternative = hand.find(o => o !== chop && list.includes(o) && !state.deck[o].clued);
	if (alternative === undefined)
		return;

	const canPlay = order => common.thoughts[order].possible.some(id =>
		state.isPlayable(id) && cardTouched(id, state.variant, clue));
	if (canPlay(chop) || !canPlay(alternative))
		return;

	const observer = state.ourPlayerIndex;
	const alternateIdentity = visibleIdentity(game, observer, alternative);
	const chopIdentity = visibleIdentity(game, observer, chop);
	if (alternateIdentity && !state.isPlayable(alternateIdentity))
		return;
	if (chopIdentity && (state.isCritical(chopIdentity) ||
		!alternateIdentity && connectionRoute(game, chopIdentity, { giver, target, list, observer }) !== undefined))
		return;

	return alternative;
}

/**
 * @param {Game} game
 * @param {ClueAction} action
 */
export function staleOnes(game, action) {
	const { state } = game;
	const { clue, list, giver, target } = action;
	const early = game.advanced.earlyDiscard;
	if (game.level < LEVEL.CONTEXT || clue.type !== CLUE.RANK || clue.value !== 1 ||
		!early || early.seat === target || early.turn + 1 !== state.turn_count ||
		state.nextPlayerIndex(early.seat) !== giver || list.length !== 2 ||
		list.some(o => state.deck[o].clued || !early.hands[target].includes(o)))
		return;

	const [newer, older] = state.hands[target].filter(o => list.includes(o));
	const observer = state.ourPlayerIndex;
	const next = visibleIdentity(game, observer, newer);
	const stale = visibleIdentity(game, observer, older);
	if (next && !state.isPlayable(next))
		return;
	if (stale && !state.isBasicTrash(stale) && !same(stale, next) && !knownDuplicate(game, observer, stale, [older]))
		return;

	const nextIds = literalIds(game, target, newer, action).filter(id => id.rank === 1 && state.isPlayable(id));
	const trashIds = literalIds(game, target, older, action).filter(id => state.isBasicTrash(id) ||
		nextIds.some(other => same(id, other)) || knownDuplicate(game, target, id, [older]));
	if (nextIds.length && trashIds.length)
		return { newer, older, nextIds, trashIds };
}

/**
 * A save that risks duplicating a clued card belongs to the teammate with the
 * fewest such matches. Compare the remaining literal choices on a tie.
 * @param {Game} game
 * @param {number} player
 * @param {import('../../../types.js').Identity} id
 */
export function duplicationRisk(game, player, id) {
	const { state, common } = game;
	const candidates = state.hands[player].filter(o =>
		common.thoughts[o].clued && common.thoughts[o].possibilities.has(id));
	const specificity = candidates.reduce((total, o) => {
		const possible = common.thoughts[o].possibilities;
		const population = possible.reduce((count, other) => count +
			Math.max(0, state.cardCount(other) - state.baseCount(other)), 0);
		return total + 1 / Math.max(1, population);
	}, 0);
	return candidates.length + specificity / (state.handSize + 1);
}

/**
 * @param {Game} game
 * @param {number} player
 * @param {import('../../../types.js').Identity} id
 */
export function knownCopyInHand(game, player, id) {
	return game.state.hands[player].find(order => same(publicIdentity(game, order), id));
}
