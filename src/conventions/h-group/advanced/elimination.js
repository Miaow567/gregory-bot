import { ACTION, CLUE } from '../../../constants.js';
import { CARD_STATUS } from '../../../basics/Card.js';
import { LEVEL } from '../h-constants.js';
import { cardTouched, isInverted } from '../../../variants.js';
import { connectionRoute, directPlayClue, followingPlayers, publicIdentity, publicPlays,
	safeOrders, same, visibleIdentity } from './table.js';
import { applyEffects } from './signals.js';

/** @typedef {import('../../h-group.js').default} Game */
/** @typedef {import('../../../types.js').Identity} Identity */
/** @typedef {import('../../../basics/Action.ts').ClueAction} ClueAction */
/** @typedef {import('../../../basics/Action.ts').DiscardAction} DiscardAction */
/** @typedef {import('./clue-context.js').ClueContext} ClueContext */
/** @typedef {{seat: number, id: Identity, orders: number[], turn: number, source: string}} Note */

/**
 * @param {Game} game
 * @param {number} seat
 * @param {Identity} id
 * @param {string} source
 * @param {number[]} [eligible]
 */
export function addElimination(game, seat, id, source, eligible = game.state.hands[seat]) {
	const { state, common } = game;
	const orders = eligible.filter(order => common.thoughts[order].possible.has(id));
	if (orders.length === 0 || state.isBasicTrash(id))
		return;
	const other = game.advanced.elimination.find(note => note.seat === seat && same(note.id, id));
	const retained = other ? orders.filter(order => other.orders.includes(order)) : orders;
	if (retained.length === 0)
		return;
	const note = { seat, id, orders: retained, turn: other?.turn ?? state.turn_count, source };
	game.advanced = { ...game.advanced, elimination: [...game.advanced.elimination.filter(n => n !== other), note] };
}

/**
 * @param {Game} game
 * @param {number} seat
 * @param {Identity} id
 * @param {number} [excluded]
 */
function visibleOtherCopy(game, seat, id, excluded = undefined) {
	const { state } = game;
	return state.hands.some((hand, player) => player !== seat && hand.some(order =>
		order !== excluded && same(visibleIdentity(game, seat, order), id)));
}

/**
 * @param {Game} game
 * @param {DiscardAction} action
 */
export function noteDiscard(game, action) {
	const { state, common } = game;
	const { playerIndex: discarder, order, suitIndex, rank, failed } = action;
	const id = { suitIndex, rank };
	const own = state.ourPlayerIndex;
	const chop = common.chop(state.hands[discarder]);

	if (state.early_game && !failed && !state.deck[order].clued) {
		game.advanced = { ...game.advanced, earlyDiscard: {
			turn: state.turn_count, seat: discarder, hands: state.hands.map(hand => [...hand])
		} };
		if (game.level >= LEVEL.CONTEXT && own !== discarder && state.clue_tokens > 1) {
			for (const seat of followingPlayers(state, discarder)) {
				if (seat === own)
					continue;
				const otherChop = common.chop(state.hands[seat]);
				const otherId = visibleIdentity(game, own, otherChop);
				if (otherId?.rank !== 2 || state.isBasicTrash(otherId) || visibleOtherCopy(game, own, otherId, otherChop))
					continue;
				const candidates = state.ourHand.filter(o => common.thoughts[o].clued &&
					common.thoughts[o].possibilities.every(p => p.rank === 2) && common.thoughts[o].possible.has(otherId));
				if (candidates.length > 1)
					addElimination(game, own, otherId, 'asymmetric early-game 2', candidates);
			}
		}
	}

	if (game.level < LEVEL.ELIMINATION || failed || order !== chop || state.inEndgame() ||
		state.clue_tokens < 2 || state.dda || state.discard_state || state.isBasicTrash(id) ||
		state.baseCount(id) + 1 >= state.cardCount(id) || (!state.isPlayable(id) && rank !== 2))
		return;

	// A recent connection can make the discard unavoidable. Give the team an
	// opportunity to have seen and saved the live card before inferring a copy.
	const last = game.last_actions[state.lastPlayerIndex(discarder)];
	if (last?.type === 'play' && last.suitIndex === suitIndex && last.rank === rank - 1)
		return;

	if (own === discarder && !visibleOtherCopy(game, own, id)) {
		addElimination(game, own, id, 'discard elimination', state.ourHand.filter(o => o !== order));
		return;
	}

	const anotherCopy = state.hands[discarder].find(o => o !== order &&
		same(visibleIdentity(game, own, o), id));
	if (anotherCopy !== undefined) {
		addElimination(game, discarder, id, 'discard elimination', state.hands[discarder].filter(o => o !== order));
		return;
	}
	if (rank === 2 && own !== discarder && !visibleOtherCopy(game, own, id, order))
		addElimination(game, own, id, '2 elimination');
}

/**
 * @param {Game} game
 * @param {DiscardAction} action
 */
export function noteDoubleDiscard(game, action) {
	const { state, common } = game;
	const { playerIndex, failed } = action;
	const previous = game.last_actions[state.lastPlayerIndex(playerIndex)];
	if (game.level < LEVEL.ELIMINATION || failed || state.clue_tokens < 2 ||
		previous?.type !== 'discard' || previous.failed || playerIndex === state.ourPlayerIndex)
		return;
	const { suitIndex, rank } = previous;
	const id = { suitIndex, rank };
	const chop = common.chop(state.hands[playerIndex]);
	const { priorDiscardRisk } = game.advanced;
	if (!priorDiscardRisk || !same(priorDiscardRisk.id, id) || priorDiscardRisk.seat !== playerIndex ||
		priorDiscardRisk.order !== chop || state.isBasicTrash(id) || visibleOtherCopy(game, state.ourPlayerIndex, id))
		return;

	const obviousStall = state.hands.some((hand, seat) => seat !== playerIndex &&
		hand.some(order => !common.thoughts[order].saved && visibleIdentity(game, state.ourPlayerIndex, order)?.rank === 5));
	if (obviousStall)
		addElimination(game, state.ourPlayerIndex, id, 'double discard elimination');
}

/**
 * @param {Game} game
 * @param {DiscardAction} action
 */
export function rememberDoubleDiscardRisk(game, action) {
	const { state, common } = game;
	const next = state.nextPlayerIndex(action.playerIndex);
	const order = common.chop(state.hands[next]);
	const id = { suitIndex: action.suitIndex, rank: action.rank };
	const priorDiscardRisk = !action.failed && order !== undefined &&
		common.thoughts[order].possible.has(id) && !state.isBasicTrash(id) ? { seat: next, order, id } : undefined;
	game.advanced = { ...game.advanced, priorDiscardRisk };
}

/** @param {Game} game */
export function refreshElimination(game) {
	const { state, common } = game;
	const notes = [];
	for (const note of game.advanced.elimination) {
		if (state.isBasicTrash(note.id))
			continue;
		const hand = state.hands[note.seat];
		const orders = note.orders.filter(order => hand.includes(order) && common.thoughts[order].possible.has(note.id));
		if (orders.length)
			notes.push({ ...note, orders });
		if (orders.length !== 1 || note.source === 'asymmetric early-game 2')
			continue;
		const order = orders[0];
		if (same(publicIdentity(game, order), note.id) && common.thoughts[order].saved)
			continue;
		applyEffects(game, 'elimination single-out', [{ order, ids: [note.id],
			status: common.thoughts[order].saved ? undefined : CARD_STATUS.CM, play: state.isPlayable(note.id) }]);
	}
	game.advanced = { ...game.advanced, elimination: notes };
}

/**
 * @param {Game} game
 * @param {ClueContext} ctx
 */
export function eliminationClue(game, ctx) {
	const { state, common } = game;
	if (game.level < LEVEL.ELIMINATION)
		return;
	const matching = game.advanced.elimination.filter(note => note.seat === ctx.target &&
		state.isPlayable(note.id) && cardTouched(note.id, state.variant, ctx.clue));
	const positives = matching.flatMap(note => {
		const order = ctx.hand.find(o => ctx.list.includes(o) && note.orders.includes(o));
		const visible = visibleIdentity(game, ctx.observer, order);
		return order === undefined || (visible && !same(visible, note.id)) ? [] : [{ order, id: note.id }];
	});
	if (positives.length === 1) {
		const [{ order, id }] = positives;
		return { kind: 'elimination play clue', steps: [], effects: [{ order, ids: [id], play: true }], value: 1 };
	}

	const focusId = ctx.focusId;
	if (!focusId || state.playableAway(focusId) !== 1 || ctx.list.includes(ctx.chopOrder) &&
		ctx.clue.type === CLUE.RANK && (ctx.clue.value === 2 || ctx.clue.value === 5))
		return;

	const wanted = { suitIndex: focusId.suitIndex, rank: focusId.rank - 1 };
	const notes = game.advanced.elimination.filter(note => note.seat !== ctx.giver && same(note.id, wanted));
	const normal = connectionRoute(game, focusId, ctx);
	for (const note of notes) {
		const choices = state.hands[note.seat].filter(order => note.orders.includes(order) && !ctx.list.includes(order));
		const order = choices.findLast(o => common.thoughts[o].status !== CARD_STATUS.CM) ?? choices.at(-1);
		if (order === undefined || (note.seat === ctx.target && normal))
			continue;
		const actual = visibleIdentity(game, ctx.observer, order);
		if (actual && !same(actual, wanted))
			continue;
		if (normal?.some(step => step.seat !== note.seat || step.order === order || !step.blind))
			continue;
		return { kind: 'elimination finesse', steps: [{ seat: note.seat, order, id: wanted }],
			effects: [{ order: ctx.focus, ids: [focusId], play: true }], value: 2 };
	}
}

/**
 * @param {Game} game
 * @param {ClueContext} ctx
 */
export function trashTouchElimination(game, ctx) {
	const { state } = game;
	const us = state.ourPlayerIndex;
	const { target, giver, fresh, focus, focusId, clue } = ctx;
	if (game.level < LEVEL.ELIMINATION || target === us || giver === us || fresh.length < 1 || !focusId ||
		!fresh.some(o => {
			const id = visibleIdentity(game, us, o);
			return id && state.isBasicTrash(id);
		}))
		return;

	const direct = directPlayClue(game, giver, target, focus);
	const cleanAlternative = direct && (direct.clue.type !== clue.type || direct.clue.value !== clue.value);
	if (!cleanAlternative && !state.isBasicTrash(focusId))
		return;

	const missing = state.all_ids.filter(id => cardTouched(id, state.variant, clue) &&
		!state.isBasicTrash(id) && !visibleOtherCopy(game, us, id));
	if (missing.length !== 1 || (!cleanAlternative && state.cardCount(missing[0]) - state.baseCount(missing[0]) !== 1))
		return;
	addElimination(game, us, missing[0], 'trash touch elimination');
}

/** @param {Game} game */
export function eliminationPlay(game) {
	const { state, common, me } = game;
	const viewer = state.ourPlayerIndex;
	for (const note of game.advanced.elimination) {
		if (note.seat !== viewer || !state.isPlayable(note.id) || isInverted(state.variant, note.id) || note.source === 'asymmetric early-game 2')
			continue;
		const orders = state.ourHand.filter(order => note.orders.includes(order) && me.thoughts[order].possible.has(note.id));
		if (orders.length === 1)
			return { type: ACTION.PLAY, target: orders[0] };
		if (orders.length !== 2 || state.clue_tokens < 2 || state.turn_count <= note.turn + state.numPlayers ||
			orders[1] !== common.chop(state.ourHand))
			continue;
		const freeTeammate = followingPlayers(state, viewer).some(seat =>
			!publicPlays(game, seat).length && !safeOrders(game, seat).length &&
			!game.advanced.clues.some(r => r.turn >= state.turn_count - state.numPlayers && r.ctx.giver === seat));
		if (freeTeammate)
			return { type: ACTION.PLAY, target: orders[0] };
	}
}
