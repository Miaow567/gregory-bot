import { CARD_STATUS } from '../../../basics/Card.js';
import { CLUE } from '../../../constants.js';
import { cardTouched } from '../../../variants.js';

/** @typedef {import('../../h-group.js').default} Game */
/** @typedef {import('../../../types.js').Identity} Identity */
/** @typedef {import('../../../basics/Action.ts').ClueAction} ClueAction */

/**
 * @param {Identity | undefined} a
 * @param {Identity | undefined} b
 */
export function same(a, b) {
	return a !== undefined && b !== undefined && a.suitIndex === b.suitIndex && a.rank === b.rank;
}

/**
 * @param {Game} game
 * @param {number} order
 */
export function publicIdentity(game, order) {
	return game.common.thoughts[order]?.identity({ infer: true, symmetric: true })?.raw();
}

/**
 * What a particular observer can see. In simulations, neither the observer's hand
 * nor the local player's still-hidden cards can be read from the deck.
 * @param {Game} game
 * @param {number} observer
 * @param {number} order
 */
export function visibleIdentity(game, observer, order) {
	return game.state.hands[observer].includes(order) || game.state.ourHand.includes(order)
		? publicIdentity(game, order)
		: game.state.deck[order]?.identity()?.raw();
}

/**
 * @param {Game} game
 * @param {number} player
 * @param {number[]} [exclude]
 */
export function finessePositions({ state, common }, player, exclude = []) {
	return state.hands[player].filter(order => {
		const card = common.thoughts[order];
		return !exclude.includes(order) && !card.touched && card.status !== CARD_STATUS.MAYBE_F &&
			card.status !== CARD_STATUS.MAYBE_BLUFFED && !card.trash && !card.blind_playing;
	});
}

/**
 * @param {Game['state']} state
 * @param {number} giver
 */
export function followingPlayers(state, giver) {
	return Array.from({ length: state.numPlayers - 1 }, (_, i) => (giver + i + 1) % state.numPlayers);
}

/**
 * @param {Game} game
 * @param {number} player
 */
export function safeOrders(game, player) {
	return game.state.hands[player].filter(order => {
		const card = game.common.thoughts[order];
		return card.trash || (card.saved && card.possibilities.length > 0 &&
			card.possibilities.every(id => game.state.isBasicTrash(id)));
	});
}

/**
 * @param {Game} game
 * @param {number} player
 */
export function publicPlays(game, player) {
	return game.common.thinksPlayables(game.state, player);
}

/**
 * @param {Game} game
 * @param {number} target
 * @param {number} order
 * @param {ClueAction} action
 * @param {number} [observer] Hide this player's unknown cards as well as the target's.
 */
export function literalIds(game, target, order, action, observer = target) {
	const { state, common } = game;
	const touched = action.list.includes(order);
	const visible = state.hands.flatMap((hand, seat) => seat === target ? [] : hand.map(o => visibleIdentity(game, observer, o)));
	return common.thoughts[order].possible.filter(id =>
		cardTouched(id, state.variant, action.clue) === touched &&
		state.baseCount(id) + visible.filter(other => same(other, id)).length < state.cardCount(id)).map(id => id.raw());
}

/**
 * @param {Game} game
 * @param {number} observer
 * @param {Identity} id
 * @param {number[]} [excluded]
 */
export function knownDuplicate(game, observer, id, excluded = []) {
	return game.state.hands.some(hand => hand.some(order => !excluded.includes(order) &&
		game.common.thoughts[order].saved && same(visibleIdentity(game, observer, order), id)));
}

/**
 * @param {Game} game
 * @param {number} observer
 * @param {number} order
 */
export function useful(game, observer, order) {
	const id = visibleIdentity(game, observer, order);
	return id !== undefined && !game.state.isBasicTrash(id) && !knownDuplicate(game, observer, id, [order]);
}

/**
 * Look for a conventional direct play with safe side touches. A rank two or
 * rank five save has to be distinguished from a direct play on chop.
 * @param {Game} game
 * @param {number} observer
 * @param {number} target
 * @param {number} order
 * @param {boolean} [assumePlayable] The card may become playable after the signal.
 */
export function directPlayClue(game, observer, target, order, assumePlayable = false) {
	const { state, common } = game;
	const id = visibleIdentity(game, observer, order);
	if (!id || (!assumePlayable && !state.isPlayable(id)) || knownDuplicate(game, observer, id, [order]))
		return;

	const hand = state.hands[target];
	const chop = common.chop(hand, state);
	for (const clue of state.allValidClues(target)) {
		const list = state.clueTouched(hand, clue);
		if (!list.includes(order))
			continue;
		const fresh = hand.filter(o => list.includes(o) && !state.deck[o].clued);
		const focus = list.includes(chop) ? chop : fresh[0] ?? hand.find(o => list.includes(o));
		if (focus !== order || fresh.some(o => !useful(game, observer, o)))
			continue;
		if (chop === order && clue.type === CLUE.RANK && (clue.value === 2 || clue.value === 5))
			continue;
		if (game.level >= 19 && clue.type === CLUE.RANK && clue.value === 5 && state.score < 2 * state.variant.suits.length)
			continue;
		return /** @type {const} */ ({ type: 'clue', clue, giver: observer, target, list });
	}
}

/**
 * Find a playable path to a visible focus. Actual cards in other hands have
 * to match. An observer may account for a card in their own hand through
 * literal possibilities, with the same finesse-position restrictions.
 * @param {Game} game
 * @param {Identity} focus
 * @param {{giver: number, target: number, list: number[], observer: number, forward?: boolean, allowOwn?: boolean, visibleOnly?: boolean}} options
 * @returns {{seat: number, order: number, id: Identity, blind: boolean, known: boolean}[] | undefined}
 */
export function connectionRoute(game, focus, { giver, target, list, observer, forward = false, allowOwn = true, visibleOnly = false }) {
	const { state, common } = game;
	if (state.isBasicTrash(focus))
		return;
	const seats = followingPlayers(state, giver);
	if (!forward)
		seats.push(giver);
	const targetIndex = seats.indexOf(target);
	const used = new Set(list);
	const route = [];
	const missing = state.playableAway(focus);

	function connect(rank, lastIndex) {
		if (rank === focus.rank)
			return route.slice();

		const id = { suitIndex: focus.suitIndex, rank };
		const candidates = [];
		for (const [index, seat] of seats.entries()) {
			if (forward && index >= targetIndex)
				continue;
			const first = finessePositions(game, seat, [...used])[0];
			for (const order of state.hands[seat]) {
				if (used.has(order))
					continue;
				const card = common.thoughts[order];
				const known = publicIdentity(game, order);
				if (seat === giver && (!allowOwn || !same(known, id)))
					continue;
				const visible = visibleIdentity(game, observer, order);
				if (visibleOnly && visible === undefined && !same(known, id))
					continue;
				if (visible === undefined ? !card.possible.has(id) : !same(visible, id))
					continue;
				const prompt = card.clued && game.common.find_prompt(state, seat, id, [...used]) === order;
				const blind = !same(known, id) && !prompt;
				if (blind && first !== order)
					continue;
				if (forward && route.some(step => step.seat === seat && step.blind) && blind)
					continue;
				if (forward && index < lastIndex)
					continue;
				candidates.push({ seat, order, id, blind, known: same(known, id), index });
			}
		}
		candidates.sort((a, b) => Number(a.blind) - Number(b.blind) || Number(b.known) - Number(a.known) || a.index - b.index);
		for (const { index, ...step } of candidates) {
			used.add(step.order);
			route.push(step);
			const result = connect(rank + 1, index);
			if (result)
				return result;
			route.pop();
			used.delete(step.order);
		}
	}

	return missing === 0 ? [] : connect(focus.rank - missing, -1);
}

/**
 * Count remaining ranks that would require a blind slot if the missing
 * connections were all in the reacting player's hand. Clued prompts count
 * as zero, including prompts elsewhere with time to play.
 * @param {Game} game
 * @param {Identity} focus
 * @param {number} observer
 * @param {number} [focusOrder]
 * @param {number[]} [clueList]
 */
export function blindBurden(game, focus, observer, focusOrder, clueList = []) {
	let blind = 0;
	for (let rank = game.state.play_stacks[focus.suitIndex] + 1; rank < focus.rank; rank++) {
		const wanted = { suitIndex: focus.suitIndex, rank };
		const accounted = game.state.hands.some((hand, seat) => hand.some(order =>
			order !== focusOrder && same(visibleIdentity(game, observer, order), wanted) &&
			(game.common.thoughts[order].saved || (game.level >= 20 && clueList.includes(order)) ||
				(seat !== observer && finessePositions(game, seat)[0] === order))));
		if (!accounted)
			blind++;
	}
	return blind;
}
