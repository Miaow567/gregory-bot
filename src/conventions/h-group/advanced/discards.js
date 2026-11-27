import { ACTION } from '../../../constants.js';
import { CARD_STATUS } from '../../../basics/Card.js';
import { DISCARD_INTERP, LEVEL } from '../h-constants.js';
import * as Basics from '../../../basics.js';
import { classifyClue } from './clue-signals.js';
import { clueContext } from './clue-context.js';
import { applyEffects } from './signals.js';
import { finessePositions, followingPlayers, publicPlays, safeOrders, same, visibleIdentity } from './table.js';

/** @typedef {import('../../h-group.js').default} Game */
/** @typedef {import('../../../basics/Action.ts').DiscardAction} DiscardAction */
/** @typedef {import('../../../basics/Action.ts').PlayAction} PlayAction */
/** @typedef {import('../../../basics/Action.ts').ClueAction} ClueAction */
/** @typedef {import('../../../basics/Action.ts').PerformAction} PerformAction */
/** @typedef {import('../../../types.js').Identity} Identity */
/** @typedef {{seat: number, order: number, id?: Identity}} Reply */
/**
 * @typedef {{turn: number, kind: string, steps: Reply[], step: number, giver: number,
    blaze?: {id: Identity, hands: number[][], next: number}}} DiscardSignal */

const safe = (game, seat) => publicPlays(game, seat).length > 0 || safeOrders(game, seat).length > 0;

/**
 * @param {Game} game
 * @param {number} seat
 * @param {boolean} [includePhantom]
 */
function endangered(game, seat, includePhantom = false) {
	const { state, common } = game;
	const viewer = state.ourPlayerIndex;
	const order = common.chop(state.hands[seat]);
	const id = visibleIdentity(game, viewer, order);
	if (!id || state.isBasicTrash(id))
		return;
	if (state.isCritical(id) || state.isPlayable(id) || id.rank === 2)
		return order;
	if (!includePhantom || id.rank !== 3 || state.clue_tokens === 0)
		return;

	const start = state.play_stacks[id.suitIndex] + 1;
	for (let rank = start; rank < id.rank; rank++) {
		if (!state.hands.flat().some(o => same(visibleIdentity(game, viewer, o), { suitIndex: id.suitIndex, rank })))
			return;
	}
	return order;
}

/**
 * @param {Game} game
 * @param {DiscardAction} action
 */
function emergency(game, action) {
	const { state, common } = game;
	const { playerIndex: giver, order, failed } = action;
	if (game.level < LEVEL.EMERGENCY_DISCARDS || failed || state.clue_tokens > 1 || state.inEndgame() ||
		order !== common.chop(state.hands[giver]) || !safe(game, giver) || state.dda)
		return;

	const seats = followingPlayers(state, giver);
	const firstBusy = seats.findIndex(seat => !safe(game, seat));
	if (firstBusy > 0 && endangered(game, seats[firstBusy], true) !== undefined)
		return { kind: 'echo scream discard', seats: seats.slice(0, firstBusy + 1), state: 'scream' };

	const first = seats[0], later = seats.slice(1);
	if (firstBusy === 0 && endangered(game, first, true) !== undefined &&
		later.some(seat => !safe(game, seat) && endangered(game, seat) !== undefined) &&
		state.clue_tokens === 0 && later.some(seat => safe(game, seat)))
		return { kind: 'composition discard', seats: [first], state: 'scream' };

	const firstId = visibleIdentity(game, state.ourPlayerIndex, common.chop(state.hands[first]));
	if (firstBusy === 0 && firstId && !state.isCritical(firstId) && !state.isPlayable(firstId) &&
		endangered(game, first, true) !== undefined)
		return { kind: 'scream for a phantom playable', seats: [first], state: 'scream' };
}

/**
 * @param {Game} game
 * @param {number} giver
 * @param {number} count
 */
function ignitionSteps(game, giver, count) {
	const { state, common } = game;
	const seats = followingPlayers(state, giver);
	const first = seats.find(seat => publicPlays(game, seat).length === 0);
	if (first === undefined)
		return [];
	const options = seats.slice(seats.indexOf(first)).flatMap(seat => {
		const order = finessePositions(game, seat)[0];
		const id = visibleIdentity(game, state.ourPlayerIndex, order);
		const possible = common.thoughts[order]?.possible;
		return (id ? state.isPlayable(id) : possible?.some(id => state.isPlayable(id))) ? [{ seat, order }] : [];
	});
	if (options[0]?.seat !== first || options.length < count)
		return [];
	return [options[0], ...options.slice(1).slice(-(count - 1))];
}

/**
 * @param {Game} game
 * @param {number} giver
 */
function canClueIgnite(game, giver) {
	const { state } = game;
	for (const target of followingPlayers(state, giver)) {
		if (target === state.ourPlayerIndex)
			continue;
		for (const clue of state.allValidClues(target)) {
			const list = state.clueTouched(state.hands[target], clue);
			const action = /** @type {ClueAction} */ ({ type: 'clue', giver, target, list, clue });
			const plan = classifyClue(game, clueContext(game, action));
			if (plan?.kind.endsWith('double ignition'))
				return true;
		}
	}
	return false;
}

/**
 * @param {Game} game
 * @param {DiscardAction} action
 */
function bombIgnition(game, action) {
	const { state, common } = game;
	const { playerIndex: giver, order, failed } = action;
	if (game.level < LEVEL.IGNITION || !failed || state.inEndgame() || state.cardsLeft <= state.numPlayers ||
		state.strikes >= 2 || !common.thoughts[order].saved ||
		!common.thoughts[order].possibilities.every(id => state.isBasicTrash(id)))
		return;
	const triple = state.clue_tokens > 0 && canClueIgnite(game, giver);
	const steps = ignitionSteps(game, giver, triple ? 3 : 2);
	if (steps.length)
		return { kind: triple ? 'bomb triple ignition' : 'bomb double ignition', steps };
}

/**
 * @param {Game} game
 * @param {DiscardAction} action
 */
function blaze(game, action) {
	const { state, common } = game;
	const { playerIndex: giver, order, failed, suitIndex, rank } = action;
	if (game.level < LEVEL.CHARMS || failed || state.clue_tokens < 2 || state.inEndgame() ||
		!(common.thoughts[order].clued || common.thoughts[order].touched))
		return;

	const id = { suitIndex, rank };
	if (state.isBasicTrash(id) || state.isCritical(id))
		return;
	const seats = followingPlayers(state, giver), next = seats[0];
	const hands = state.hands.map((_, seat) => finessePositions(game, seat));
	const us = state.ourPlayerIndex;
	const sarcastic = seats.some(seat => state.hands[seat].some(o => common.thoughts[o].clued &&
		(same(visibleIdentity(game, us, o), id) ||
			seat === us && common.thoughts[o].possibilities.has(id))));
	if (sarcastic)
		return;

	for (const seat of seats.slice(1)) {
		const offset = hands[seat].findIndex(o => same(visibleIdentity(game, us, o), id));
		if (offset <= 0)
			continue;
		const fp = visibleIdentity(game, us, hands[seat][0]);
		if (state.isPlayable(id) && fp && state.isPlayable(fp))
			continue; // Ordinary layered Gentleman's Discard.
		const first = hands[next][offset];
		const trigger = visibleIdentity(game, us, first);
		if (first !== undefined && (trigger ? state.isPlayable(trigger) : common.thoughts[first].possible.some(p => state.isPlayable(p))))
		{return { kind: 'blaze discard', steps: [{ seat: next, order: first }],
			blaze: { id, hands, next } };}
	}

	// The possible holder waits to see which index the next player plays.
	if (us !== giver && us !== next && hands[us].slice(1).some(o => common.thoughts[o].possible.has(id)))
		return { kind: 'blaze discard', steps: [], blaze: { id, hands, next } };

}

/**
 * @param {Game} game
 * @param {DiscardAction} action
 */
function hesitation(game, action) {
	const { state, common } = game;
	const { playerIndex: giver, failed, order } = action;
	if (game.level < LEVEL.CHARMS || failed || state.clue_tokens < 3 || state.inEndgame() ||
		order !== common.chop(state.hands[giver]))
		return;
	const record = game.advanced.clues.findLast(r => r.ctx.target === giver &&
		r.turn + state.numPlayers >= state.turn_count &&
		r.ctx.fresh.includes(r.ctx.focus) && !r.confirmed && !r.plan);
	const next = state.nextPlayerIndex(giver);
	if (!record || record.ctx.giver === next || !publicPlays(game, giver).includes(record.ctx.focus) ||
		followingPlayers(state, giver).some(seat => {
			const chop = common.chop(state.hands[seat]);
			const id = visibleIdentity(game, state.ourPlayerIndex, chop);
			return id && (state.isCritical(id) || state.isPlayable(id));
		}))
		return;

	const possibilities = record.ctx.ids.filter(id => state.playableAway(id) === 1 &&
		!state.isBasicTrash(id));
	const fp = finessePositions(game, next)[0];
	const options = possibilities.map(({ suitIndex, rank }) => ({ suitIndex, rank: rank - 1 })).filter(id =>
		common.thoughts[fp]?.possible.has(id) && !state.hands.flat().some(o =>
			o !== fp && same(visibleIdentity(game, state.ourPlayerIndex, o), id)));
	if (options.length === 1 && options[0].rank < 4)
		return { kind: 'hesitation blind-play', steps: [{ seat: next, order: fp, id: options[0] }] };
}

/**
 * @template {Game} T
 * @param {T} game
 * @param {DiscardAction} action
 */
export function interpretAdvancedDiscard(game, action) {
	const { state, common } = game;
	const signal = bombIgnition(game, action) ?? blaze(game, action) ?? hesitation(game, action);
	if (signal) {
		game.advanced = { ...game.advanced, discards: [...game.advanced.discards,
			{ ...signal, giver: action.playerIndex, turn: state.turn_count, step: 0 }] };
		if (signal.kind === 'hesitation blind-play' || signal.kind === 'blaze discard' && signal.steps.length === 0)
			return;
		const actual = Basics.onDiscard(game, action);
		Basics.mutate(game, actual);
		action.intentional = true;
		game.interpretMove(signal.kind === 'blaze discard' ? DISCARD_INTERP.GENTLEMANS : DISCARD_INTERP.NONE);
		return game;
	}

	const save = emergency(game, action);
	if (save) {
		const orders = save.seats.map(seat => common.chop(state.hands[seat])).filter(order => order !== undefined);
		const actual = Basics.onDiscard(game, action);
		Basics.mutate(game, actual);
		game.advanced = { ...game.advanced, screamed: [...game.advanced.screamed,
			...save.seats.map(seat => ({ seat, turn: state.turn_count }))] };
		game.state.discard_state = 'scream';
		applyEffects(game, save.kind, orders.map(order => ({ order, status: CARD_STATUS.CM })));
		game.interpretMove(DISCARD_INTERP.SCREAM);
		return game;
	}

	// A locked player can deliberately sacrifice a noncritical, nontrash
	// card for a clue in a position where no transfer is possible.
	const id = { suitIndex: action.suitIndex, rank: action.rank };
	if (game.level >= LEVEL.EMERGENCY_DISCARDS && !action.failed && state.clue_tokens === 0 &&
		common.thinksLocked(state, action.playerIndex) && !state.isCritical(id) &&
		!state.isBasicTrash(id) && !state.hands.some((hand, seat) => seat !== action.playerIndex &&
			hand.some(order => same(visibleIdentity(game, state.ourPlayerIndex, order), id)))) {
		Basics.mutate(game, Basics.onDiscard(game, action));
		game.interpretMove(DISCARD_INTERP.NONE);
		return game;
	}
}

/**
 * @param {Game} game
 * @param {ClueAction | PlayAction | DiscardAction} action
 */
export function resolveDiscardSignals(game, action) {
	const { state } = game;
	const seat = action.type === 'clue' ? action.giver : action.playerIndex;
	const updated = [];
	for (const sig of game.advanced.discards) {
		const expected = sig.steps[sig.step];
		const elapsed = state.turn_count - sig.turn;
		if (elapsed > state.numPlayers)
			continue;
		const blaze = sig.blaze;
		if (blaze && seat === blaze.next && elapsed === 1) {
			if (action.type !== 'play')
				continue;
			const index = blaze.hands[seat].indexOf(action.order);
			if (index <= 0)
				continue;
			const candidates = followingPlayers(state, seat).filter(target => target !== sig.giver).flatMap(target => {
				const order = blaze.hands[target][index];
				const visible = visibleIdentity(game, state.ourPlayerIndex, order);
				return order !== undefined && (visible ? same(visible, blaze.id) :
					game.common.thoughts[order].possible.has(blaze.id)) ? [{ seat: target, order, id: blaze.id }] : [];
			});
			if (candidates.length === 1) {
				applyEffects(game, sig.kind, [{ order: candidates[0].order, ids: [blaze.id], status: CARD_STATUS.GD }]);
				updated.push({ ...sig, steps: candidates, step: 0, blaze: undefined });
			}
			continue;
		}
		if (!expected || expected.seat !== seat) {
			updated.push(sig);
			continue;
		}
		if (action.type === 'play' && expected.order === action.order && sig.step + 1 < sig.steps.length)
			updated.push({ ...sig, step: sig.step + 1 });
	}
	game.advanced = { ...game.advanced, discards: updated,
		screamed: game.advanced.screamed.filter(s => s.seat !== seat && s.turn + state.numPlayers >= state.turn_count) };
}

/**
 * @param {Game} game
 * @returns {PerformAction | undefined}
 */
export function requiredDiscardSignal(game) {
	const { state, me, common } = game;
	const us = state.ourPlayerIndex;
	for (const sig of game.advanced.discards) {
		const elapsed = state.turn_count - sig.turn;
		if (elapsed <= 0 || elapsed > state.numPlayers)
			continue;
		const step = sig.steps[sig.step];
		if (step?.seat === us && state.ourHand.includes(step.order) && (step.id ?
			state.isPlayable(step.id) && me.thoughts[step.order].possible.has(step.id) :
			me.thoughts[step.order].possible.some(id => state.isPlayable(id))))
			return { type: ACTION.PLAY, target: step.order };
	}

	if (game.level < LEVEL.EMERGENCY_DISCARDS ||
		(!game.advanced.screamed.some(s => s.seat === us && s.turn + state.numPlayers >= state.turn_count) &&
			state.discard_state !== 'scream') || state.clue_tokens !== 1)
		return;
	const next = state.nextPlayerIndex(us);
	if (safe(game, next))
		return;
	const nextChop = endangered(game, next);
	const chop = common.chop(state.ourHand);
	if (chop !== undefined && (nextChop !== undefined || common.thinksLocked(state, next)) &&
		me.thoughts[chop].possibilities.some(id => !state.isCritical(id)))
		return { type: ACTION.DISCARD, target: chop };
}

/**
 * @param {Game} game
 * @param {PerformAction} normal
 * @returns {PerformAction | undefined}
 */
export function chooseSpecialDiscard(game, normal) {
	const { state, me, common } = game;
	const us = state.ourPlayerIndex;
	if (game.level < LEVEL.IGNITION || state.inEndgame() || state.pace < 1 || state.clue_tokens >= 8 ||
		common.thinksLocked(state, us))
		return;

	const knownTrash = safeOrders(game, us).find(order => common.thoughts[order].possible.every(id => state.isBasicTrash(id)));
	if (normal.type === ACTION.DISCARD && state.clue_tokens > 1 && state.strikes === 0 && knownTrash !== undefined &&
		!canClueIgnite(game, us) && ignitionSteps(game, us, 2).length === 2) {
		// Spend an early strike only when two actual cards move and the team
		// already has enough clues. At zero clues, the discard itself has value.
		return { type: ACTION.PLAY, target: knownTrash };
	}

	if (game.level < LEVEL.CHARMS || normal.type !== ACTION.DISCARD || state.clue_tokens < 2)
		return;
	for (const order of state.ourHand) {
		const id = me.thoughts[order].identity({ infer: true, symmetric: true });
		if (!id || me.thoughts[order].blind_playing || !common.thoughts[order].clued ||
			state.isCritical(id) || state.isBasicTrash(id))
			continue;
		const signal = blaze(game, { type: 'discard', playerIndex: us, order, ...id, failed: false });
		if (signal?.steps.length === 1 && !state.isPlayable(id))
			return { type: ACTION.DISCARD, target: order };
	}
}
