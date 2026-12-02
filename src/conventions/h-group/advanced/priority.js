import { ACTION, CLUE } from '../../../constants.js';
import { CARD_STATUS } from '../../../basics/Card.js';
import { cardTouched, variantRegexes } from '../../../variants.js';
import { LEVEL } from '../h-constants.js';
import { determine_focus } from '../hanabi-logic.js';
import { order_1s } from '../action-helper.js';
import { directPlayClue, finessePositions, followingPlayers, publicIdentity, publicPlays, same, visibleIdentity } from './table.js';

/** @typedef {import('../../h-group.js').default} Game */
/** @typedef {import('../../../types.js').Identity} Identity */
/** @typedef {import('../../../basics/Action.ts').PerformAction} PerformAction */
/** @typedef {import('../../../basics/Action.ts').PlayAction} PlayAction */
/** @typedef {import('../../../basics/Action.ts').ClueAction} ClueAction */
/**
 * @typedef {{turn: number, giver: number, seat: number, order: number, id: Identity, kind: string, prompted?: number[],
   loadBy?: number, load?: ClueAction, layered?: boolean}} Priority */

const successor = id => ({ suitIndex: id.suitIndex, rank: id.rank + 1 });

/**
 * @param {Game} game
 * @param {number} owner
 * @param {Identity} id
 */
function priorityClass(game, owner, id) {
	const { state, common } = game;
	const next = successor(id);
	if (id.rank < state.max_ranks[id.suitIndex]) {
		const team = followingPlayers(state, owner).flatMap(seat => state.hands[seat]);
		if (team.some(o => common.thoughts[o].blind_playing && same(publicIdentity(game, o), next)))
			return 1;
		if (team.some(o => common.thoughts[o].saved && same(publicIdentity(game, o), next)))
			return 2;
		if (state.hands[owner].some(o => common.thoughts[o].saved && same(publicIdentity(game, o), next)))
			return 3;
	}
	return id.rank === 5 ? 4 : 5;
}

/**
 * @param {Game} game
 * @param {number} player
 * @param {number} order
 */
function blindPriority(game, player, order) {
	const card = game.common.thoughts[order];
	if (card.status === CARD_STATUS.GD || card.status === CARD_STATUS.CM ||
		game.advanced.elimination.some(n => n.seat === player && n.orders.length === 1 && n.orders[0] === order))
		return false;
	return card.blind_playing || card.status === CARD_STATUS.MAYBE_BLUFFED || card.status === CARD_STATUS.F_MAYBE_BLUFF;
}

/**
 * @param {Game} game
 * @param {number} player
 * @param {number} a
 * @param {Identity} aid
 * @param {number} b
 * @param {Identity} bid
 */
function compare(game, player, a, aid, b, bid) {
	const aBlind = blindPriority(game, player, a), bBlind = blindPriority(game, player, b);
	if (aBlind || bBlind)
	{return Number(bBlind) - Number(aBlind) ||
			game.common.thoughts[a].finesse_index - game.common.thoughts[b].finesse_index;}

	const ac = priorityClass(game, player, aid), bc = priorityClass(game, player, bid);
	const endOfOwnChain = id => id.rank === 4 || (id.rank === 3 &&
		[4, 5].every(rank => game.state.hands[player].some(o => same(publicIdentity(game, o), { suitIndex: id.suitIndex, rank }))));
	if (ac === 3 && bid.rank === 5 && endOfOwnChain(aid))
		return 1;
	if (bc === 3 && aid.rank === 5 && endOfOwnChain(bid))
		return -1;
	if (ac === bc && ac <= 2)
		return 0;
	if (ac !== bc)
		return ac - bc;
	if (aid.rank === bid.rank) {
		const ones = order_1s(game.state, game.common, [a, b]);
		if (ones.length === 2)
			return ones[0] === a ? -1 : 1;
		const aSave = game.common.thoughts[a].chop_when_first_clued;
		const bSave = game.common.thoughts[b].chop_when_first_clued;
		if (aSave !== bSave)
			return Number(bSave) - Number(aSave);
	}
	return aid.rank - bid.rank || b - a;
}

/**
 * Playing out of the conventional order of clued 1s already sends an Order
 * Chop Move. It cannot also promise a Priority connection.
 * @param {Game} game
 * @param {number} player
 * @param {number} order
 */
function isOrderChopMove(game, player, order) {
	const { state, common } = game;
	return !state.includesVariant(variantRegexes.pinkish) && order_1s(state, common, state.hands[player]).indexOf(order) > 0;
}

/**
 * @param {Game} game
 * @param {number} order
 */
function publicPlayableIds(game, order) {
	const { state, common } = game;
	const possibilities = common.thoughts[order].possibilities;
	return possibilities.every(id => state.isPlayable(id)) ? possibilities.array : [];
}

/**
 * @param {Game} game
 * @param {number} giver
 * @param {number} order
 */
function trustAlternative(game, giver, order) {
	const { state, common } = game;
	const card = common.thoughts[order];
	// An inferred identity on an incidental touch may only be apparent to
	// the observer. Trust requires an alternative the giver can know to play.
	const playable = publicPlayableIds(game, order);
	return playable.length > 0 && (card.focused || card.possible.every(id => state.isPlayable(id))) &&
		playable.every(id => priorityClass(game, giver, id) <= 2);
}

/**
 * @param {Game} game
 * @param {number} player
 * @param {number} order
 * @param {Identity} id
 */
function strongerPublicPlay(game, player, order, id) {
	return publicPlays(game, player).find(other => other !== order && (() => {
		const possibilities = publicPlayableIds(game, other);
		return possibilities.length > 0 && possibilities.every(candidate =>
			compare(game, player, other, candidate, order, id) < 0);
	})());
}

/**
 * @param {Game} game
 * @param {number} player
 */
function canPauseLayer(game, player) {
	const last = game.last_actions[player];
	return last?.type === 'play' && game.common.waiting_connections.some(wc =>
		wc.connections.slice(0, wc.conn_index).some(step => step.hidden && step.reacting === player && step.order === last.order) &&
		wc.connections.slice(wc.conn_index).some(step => step.reacting === player && step.type === 'finesse'));
}

/**
 * Locate a target of Priority using the observer's own perspective.
 * The play order is public, but a possible prompt or finesse is private
 * to the holder until their play or a Load Clue demonstrates it.
 * @param {Game} game
 * @param {number} observer
 * @param {number} giver
 * @param {Identity} id
 * @returns {Omit<Priority, 'turn' | 'giver' | 'id'> | undefined}
 */
function targetOfPriority(game, observer, giver, id) {
	const { state, common } = game;
	const next = state.nextPlayerIndex(giver);
	const seats = followingPlayers(state, giver);
	for (const seat of seats) {
		const matches = state.hands[seat].filter(order => same(visibleIdentity(game, observer, order), id));
		for (const order of matches) {
			const thought = common.thoughts[order];
			const clued = common.find_clued(state, seat, id);
			if (thought.clued && clued.includes(order) && !same(publicIdentity(game, order), id)) {
				if (clued[0] !== order) {
					const preempted = clued.slice(0, clued.indexOf(order));
					if (preempted.some(o => {
						const candidate = visibleIdentity(game, observer, o);
						return candidate && !state.isPlayable(candidate);
					}))
						continue;
				}
				return { seat, order: clued[0], kind: 'priority prompt', prompted: clued };
			}
			if (thought.saved && same(publicIdentity(game, order), id))
				continue;
			const positions = finessePositions(game, seat);
			if (positions[0] === order)
				return { seat, order, kind: 'priority finesse' };
			const index = positions.indexOf(order);
			if (seat !== next && index > 0 && positions.slice(0, index).every(o => {
				const candidate = visibleIdentity(game, observer, o);
				return candidate && state.isPlayable(candidate);
			}))
				return { seat, order: positions[0], kind: 'layered priority finesse', layered: true };

			const loadBy = seats.find(seatBetween => seatBetween !== observer && seats.indexOf(seatBetween) < seats.indexOf(seat)) ??
				seats.find(seatBetween => seats.indexOf(seatBetween) < seats.indexOf(seat));
			const load = loadBy !== undefined ? directPlayClue(game, loadBy, seat, order, true) : undefined;
			if (load)
				return { seat, order, kind: 'load clue', loadBy, load };
			return;
		}
	}

	if (observer === giver) {
		const order = finessePositions(game, next)[0];
		const bluff = visibleIdentity(game, observer, order);
		// The cluer cannot assert that the connecting card isn't hidden in
		// their own hand. Other players can nevertheless see a true connector.
		if (bluff && (state.isPlayable(bluff) || same(bluff, id)) &&
			!state.hands[giver].some(o => common.thoughts[o].possible.has(id)))
			return { seat: next, order, kind: 'priority bluff' };
		return;
	}

	const prompts = common.find_clued(state, observer, id);
	if (observer !== giver && prompts.length)
		return { seat: observer, order: prompts[0], kind: 'priority prompt', prompted: prompts };

	const order = finessePositions(game, observer)[0];
	if (order !== undefined && common.thoughts[order].possible.has(id))
		return { seat: observer, order, kind: observer === next ? 'priority finesse or bluff' : 'priority finesse' };
}

/**
 * @param {Game} game
 * @param {PlayAction} action
 */
export function receivePriority(game, action) {
	const { state } = game;
	const { playerIndex: giver, order, suitIndex, rank } = action;
	if (game.level < LEVEL.PRIORITY || rank >= state.max_ranks[suitIndex] || state.inEndgame() ||
		blindPriority(game, giver, order) || isOrderChopMove(game, giver, order))
		return;
	const playables = publicPlays(game, giver);
	if (!playables.includes(order) || playables.length < 2 ||
		(playables.some(o => blindPriority(game, giver, o)) && !canPauseLayer(game, giver)))
		return;

	const played = { suitIndex, rank };
	const known = publicIdentity(game, order);
	const stronger = strongerPublicPlay(game, giver, order, played);
	if (stronger === undefined)
		return;
	// Trust requires a visible cost. A mere difference in rank or hand order
	// doesn't make a play of an unknown card an intentional signal.
	const trust = !same(known, played) && publicPlayableIds(game, order).length > 1 &&
		publicPlayableIds(game, order).every(id => priorityClass(game, giver, id) > 2) &&
		trustAlternative(game, giver, stronger);
	if (!same(known, played) && !trust)
		return;

	const id = successor(played);
	const response = targetOfPriority(game, state.ourPlayerIndex, giver, id);
	if (!response)
		return;
	if (trust && response.kind === 'load clue')
		return;
	const kind = trust ? response.kind.replace('priority', 'trust') : response.kind;
	const priority = { ...response, kind, turn: state.turn_count, giver, id };
	game.advanced = { ...game.advanced, priority: [...game.advanced.priority, priority] };
}

/**
 * @param {Game} game
 * @param {ClueAction} action
 */
export function loadClue(game, action) {
	const { state, common } = game;
	for (const priority of game.advanced.priority) {
		if (priority.seat !== action.target || priority.giver === action.giver ||
			state.turn_count > priority.turn + state.numPlayers)
			continue;
		if (!priority.kind.includes('finesse') && priority.kind !== 'load clue')
			continue;
		const { focus } = determine_focus(game, state.hands[action.target], common, action.list, action.giver, action.target, action.clue);
		if (!action.list.includes(focus) || (focus === priority.order && priority.kind !== 'load clue') ||
			!cardTouched(priority.id, state.variant, action.clue) ||
			!common.thoughts[focus].possible.has(priority.id) ||
			(priority.load && !action.list.includes(priority.order)))
			continue;
		const visible = visibleIdentity(game, state.ourPlayerIndex, focus);
		if (visible && !same(visible, priority.id))
			continue;
		game.advanced = { ...game.advanced, priority: game.advanced.priority.filter(p => p !== priority) };
		return { focus, plan: { kind: 'load clue', steps: [], effects: [{ order: focus, ids: [priority.id], play: true, unlock: true }] } };
	}
}

/**
 * @param {Game} game
 * @param {ClueAction | PlayAction | import('../../../basics/Action.ts').DiscardAction} action
 */
export function resolvePriority(game, action) {
	const { state } = game;
	const actor = action.type === 'clue' ? action.giver : action.playerIndex;
	const signals = [];
	for (const p of game.advanced.priority) {
		if (state.turn_count <= p.turn) {
			signals.push(p);
			continue;
		}
		if (state.turn_count > p.turn + 2 * state.numPlayers)
			continue;
		if (actor !== p.seat) {
			const next = state.nextPlayerIndex(p.giver);
			if (actor === next && state.turn_count === p.turn + 1 &&
				(action.type === 'play' || action.type === 'discard' && action.failed) &&
				action.order === finessePositions(game, actor)[0])
				continue;
			signals.push(p);
			continue;
		}
		if (action.type !== 'play' || p.order !== action.order)
			continue;
		if (same(p.id, action))
			continue;

		// A prompt can run through multiple matching clued cards. Layered
		// finesses may continue with the old second position after a draw.
		const nextOrder = p.prompted?.find(order => order !== action.order && state.hands[p.seat].includes(order)) ??
			(p.layered ? finessePositions(game, p.seat, [action.order])[0] : undefined);
		if (nextOrder !== undefined && game.common.thoughts[nextOrder].possible.has(p.id))
			signals.push({ ...p, order: nextOrder, prompted: p.prompted?.filter(o => o !== action.order) });
	}
	game.advanced = { ...game.advanced, priority: signals };
}

/**
 * @param {Game} game
 * @returns {PerformAction | undefined}
 */
export function requiredPriorityAction(game) {
	if (game.level < LEVEL.PRIORITY)
		return;
	const { state, me, common } = game;
	for (const p of game.advanced.priority) {
		const elapsed = state.turn_count - p.turn;
		if (elapsed <= 0 || elapsed > 2 * state.numPlayers)
			continue;
		if (elapsed <= state.numPlayers && p.loadBy === state.ourPlayerIndex && p.load && state.clue_tokens > 0 && state.isPlayable(p.id) &&
			state.hands[p.seat].includes(p.order)) {
			const { clue } = p.load;
			const hand = state.hands[p.seat];
			const list = state.clueTouched(hand, clue);
			if (list.includes(p.order) && determine_focus(game, hand, common, list, p.loadBy, p.seat, clue).focus === p.order)
				return { type: clue.type === CLUE.RANK ? ACTION.RANK : ACTION.COLOUR, value: clue.value, target: p.seat };
		}

		if (p.seat !== state.ourPlayerIndex || !state.ourHand.includes(p.order) || p.kind.includes('load clue'))
			continue;
		const possible = me.thoughts[p.order].possible;
		if (state.isPlayable(p.id) && (possible.has(p.id) || (p.layered && possible.some(id => state.isPlayable(id)))))
			return { type: ACTION.PLAY, target: p.order };
	}
}

/**
 * @param {Game} game
 * @param {PerformAction} fallback
 * @param {boolean} [pendingFinesse]
 * @returns {PerformAction | undefined}
 */
export function choosePriorityPlay(game, fallback, pendingFinesse = false) {
	const { state, me } = game;
	const us = state.ourPlayerIndex;
	if (game.level < LEVEL.PRIORITY || fallback.type !== ACTION.PLAY ||
		state.inEndgame() || isOrderChopMove(game, us, fallback.target) ||
		((pendingFinesse || blindPriority(game, us, fallback.target)) && !canPauseLayer(game, us)))
		return;

	const playables = me.thinksPlayables(state, us);
	if (playables.length < 2 || (playables.some(o => blindPriority(game, us, o)) && !canPauseLayer(game, us)))
		return;

	for (const order of playables) {
		if (isOrderChopMove(game, us, order))
			continue;
		const known = publicIdentity(game, order);
		const self = me.thoughts[order].identity({ infer: true, symmetric: true })?.raw();
		const id = known ?? self;
		if (!id || id.rank >= state.max_ranks[id.suitIndex] || !state.isPlayable(id))
			continue;
		const stronger = strongerPublicPlay(game, us, order, id);
		if (stronger === undefined)
			continue;
		const result = targetOfPriority(game, us, us, successor(id));
		if (!result || result.kind === 'load clue')
			continue;
		if (!known && (!trustAlternative(game, us, stronger) ||
			!publicPlayableIds(game, order).every(id => priorityClass(game, us, id) > 2)))
			continue;
		if (result.kind === 'priority bluff' && priorityClass(game, us, publicIdentity(game, stronger) ?? id) <= 2)
			continue;
		return { type: ACTION.PLAY, target: order };
	}

	const stronger = playables.find(order => order !== fallback.target &&
		publicPlayableIds(game, fallback.target).length > 0 && publicPlayableIds(game, order).length > 0 &&
		publicPlayableIds(game, order).every(a => publicPlayableIds(game, fallback.target).every(b =>
			compare(game, us, order, a, fallback.target, b) < 0)));
	if (stronger !== undefined)
		return { type: ACTION.PLAY, target: stronger };
}
