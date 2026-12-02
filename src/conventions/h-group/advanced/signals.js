import { ACTION, CLUE } from '../../../constants.js';
import { CARD_STATUS } from '../../../basics/Card.js';
import { team_elim } from '../../../basics/helper.js';
import * as Basics from '../../../basics.js';
import { CLUE_INTERP, FOCUS_INTERP, LEVEL } from '../h-constants.js';
import { remove_finesse } from '../update-wcs.js';
import { staleOnes } from './context.js';
import { clueContext, stallAlternatives } from './clue-context.js';
import { classifyClue } from './clue-signals.js';
import { addElimination, eliminationClue, trashTouchElimination } from './elimination.js';
import { loadClue } from './priority.js';
import { duplicitousEffects, outOfOrderFix, rememberFix } from './dupes-and-fixes.js';
import { directPlayClue, followingPlayers, literalIds, publicPlays, same, visibleIdentity } from './table.js';
import { hasInvertedSuit, isInverted } from '../../../variants.js';
import { orangeColour, orangeTrashReading } from '../variants/orange.js';
import { pinkPromise } from '../variants/pink.js';
import logger from '../../../tools/logger.js';

/** @typedef {import('../../h-group.js').default} Game */
/** @typedef {import('../../../types.js').Identity} Identity */
/** @typedef {import('../../../basics/Action.ts').ClueAction} ClueAction */
/** @typedef {import('../../../basics/Action.ts').PlayAction} PlayAction */
/** @typedef {import('../../../basics/Action.ts').DiscardAction} DiscardAction */
/** @typedef {import('../../../basics/Action.ts').PerformAction} PerformAction */
/** @typedef {import('./clue-signals.js').Plan} Plan */
/** @typedef {import('./clue-signals.js').Effect} Effect */
/** @typedef {import('./clue-context.js').ClueContext} ClueContext */
/**
 * @typedef {{turn: number, ctx: ClueContext, plan?: Plan, step: number, confirmed: boolean, first?: Identity,
 * originalStacks: number[], maxRanks: number[], unseen: {id: Identity, count: number}[], pulled?: number, afterChop?: number, idsByOrder: {[order: number]: Identity[]},
  knownBySeat: Identity[][], priorClued: number[]}} Record */

/**
 * @param {Game} game
 * @param {number} order
 */
function owner(game, order) {
	return game.state.hands.findIndex(hand => hand.includes(order));
}

/**
 * @param {Game} game
 * @param {string} kind
 * @param {Effect[]} effects
 */
function rememberFollowups(game, kind, effects) {
	if (kind !== 'load clue' && kind !== 'chop move ignition')
		return;
	const followups = effects.filter(effect => effect.play).map(({ order, ids }) =>
		({ order, ids, kind, seat: owner(game, order), turn: game.state.turn_count }));
	game.advanced = { ...game.advanced, followups: game.advanced.followups.concat(followups) };
}

/**
 * @param {Game} game
 * @param {string} kind
 * @param {Effect[]} effects
 */
export function applyEffects(game, kind, effects) {
	const { state, common } = game;
	let changed = false;
	for (const { order, ids, status, trash, play, unlock } of effects) {
		if (owner(game, order) === -1)
			continue;
		const card = common.thoughts[order];
		const narrowed = ids?.length ? card.possible.intersect(ids) : undefined;
		if (ids?.length && narrowed.length === 0)
			continue;
		common.updateThoughts(order, draft => {
			if (status === CARD_STATUS.FINESSED && !card.blind_playing)
				draft.old_inferred ??= card.inferred;
			if (unlock)
				draft.info_lock = undefined;
			if (narrowed?.length) {
				draft.inferred = narrowed;
				draft.info_lock = narrowed;
				draft.reset = false;
				if (kind === '5 number ejection' && status === CARD_STATUS.CM)
					draft.finesse_gate = narrowed;
			}
			if (status && draft.status !== status)
				draft.updateStatus(status);
			if (trash !== undefined)
				draft.trash = trash;
			if (trash || status === CARD_STATUS.CALLED_TO_DC)
				draft.assume_playable = false;
			if (play) {
				draft.focused = true;
				draft.trash = false;
				draft.finesse_index = state.turn_count;
				draft.certain_finessed = true;
			}
		});
		changed = true;
	}
	if (changed) {
		Object.assign(common, common.update_hypo_stacks(state));
		team_elim(game);
		logger.info(kind);
	}
}

/**
 * @template {Game} T
 * @param {T} game
 * @param {ClueAction} action
 * @param {Plan} plan
 * @param {number} focus
 * @returns {T}
 */
function literalClue(game, action, plan, focus) {
	const { state } = game;
	const { clue, target, list } = action;
	const isStall = plan.kind === '5 stall';
	const isChopMove = plan.kind === '5 chop move';
	const isPull = plan.kind.startsWith('5 pull') || plan.kind.startsWith('5 number');
	let promised;
	if (clue.type === CLUE.RANK && clue.value === 5 && (isStall || isChopMove || isPull)) {
		const hand = state.hands[target];
		const pulled = isPull ? plan.effects?.[0]?.order : undefined;
		const eligible = pulled === undefined ? hand : hand.slice(0, hand.indexOf(pulled));
		promised = eligible.findLast(order => list.includes(order) && !state.deck[order].clued);
	}
	const next = Basics.onClue(game, action);
	Basics.mutate(game, next);
	game.common.updateThoughts(focus, draft => {
		draft.focused = true;
		// Conventional interpretations are provisional until their blind play.
		if (plan.steps.length > 0 && draft.inferred.length === 0)
			draft.inferred = draft.possible;
	});
	if (promised !== undefined && pinkPromise(game, clue, promised)) {
		Object.assign(game.common, game.common.update_hypo_stacks(game.state));
		team_elim(game);
	}
	applyEffects(game, plan.kind, plan.onSignal ?? []);
	if (plan.steps.length === 0) {
		applyEffects(game, plan.kind, plan.effects ?? []);
		rememberFollowups(game, plan.kind, plan.effects ?? []);
	}

	if (isStall && state.early_game)
		game.stalled_5 = true;
	const isSave = isChopMove || plan.kind === '5 number ejection' || plan.kind === '5 color ejection' || plan.kind === 'orange fix clue bluff';
	game.interpretMove(isStall ? CLUE_INTERP.STALL_5 : isSave ? CLUE_INTERP.SAVE : CLUE_INTERP.PLAY);
	logger.info(plan.kind);
	return game;
}

/**
 * @param {Game} game
 * @param {ClueContext} ctx
 * @param {Plan | undefined} plan
 */
export function rememberClue(game, ctx, plan) {
	const { state, common } = game;
	const { hand, fresh, chopOrder, list, target, rank5 } = ctx;
	const idsByOrder = Object.fromEntries(hand.map(order => [order, literalIds(game, target, order, ctx.action)]));
	const rightOfFive = rank5 && fresh.length > 0 ? hand.slice(hand.indexOf(fresh[0]) + 1) : [];
	const pulled = rightOfFive.find(order => !common.thoughts[order].saved && !list.includes(order));
	const afterChop = hand.slice(0, hand.indexOf(chopOrder)).findLast(order => !common.thoughts[order].saved && !list.includes(order));
	const knownBySeat = state.hands.map(orders => orders.filter(order => common.thoughts[order].saved)
		.map(order => visibleIdentity(game, ctx.observer, order))
		.filter(Boolean));
	const priorClued = state.hands.flat().filter(order => state.deck[order].clued || common.thoughts[order].blind_playing);
	// A Priority response belongs to the earlier play, even when it comes
	// from a slot that otherwise still looks available for an Ignition.
	for (const priority of game.advanced.priority) {
		if (!priority.kind.includes('load clue') && state.turn_count <= priority.turn + state.numPlayers &&
			state.hands[priority.seat].includes(priority.order) && state.isPlayable(priority.id))
			priorClued.push(priority.order);
	}
	// Keep order numbers and identities from the moment of the clue. Draws
	// can change slot numbers before the clue has finished resolving.
	const clue = { type: ctx.clue.type, value: ctx.clue.value };
	const action = /** @type {ClueAction} */ ({ type: 'clue', clue, list: [...list], giver: ctx.giver, target });
	const unseen = ctx.ids.map(id => ({
		id, count: state.cardCount(id) - state.baseCount(id) - state.hands.flatMap((orders, seat) => seat === target ? [] : orders)
			.filter(order => same(visibleIdentity(game, target, order), id)).length
	}));
	const record = { turn: state.turn_count,
		ctx: { ...ctx, clue, action, hand: [...hand], list: [...list] }, plan, step: 0, unseen,
		confirmed: false, originalStacks: [...state.play_stacks], maxRanks: [...state.max_ranks],
		pulled, afterChop, idsByOrder, knownBySeat, priorClued };
	game.advanced = { ...game.advanced, clues: [...game.advanced.clues.filter(r =>
		state.turn_count - r.turn <= 2 * state.numPlayers), record] };
}

/**
 * @param {Game} game
 * @param {ClueContext} ctx
 */
function completeFivePullPromise(game, ctx) {
	if (game.level < LEVEL.FIVE_TECH || ctx.rank5 || ctx.chop || !ctx.focusId ||
		game.state.playableAway(ctx.focusId) < 1)
		return;
	const { suitIndex, rank } = ctx.focusId;
	const id = { suitIndex, rank: rank - 1 };
	const pull = game.advanced.clues.findLast(record => record.plan?.kind === '5 pull' &&
		record.ctx.target !== ctx.giver && record.ctx.target !== ctx.target && record.pulled !== undefined &&
		record.turn + game.state.numPlayers >= game.state.turn_count &&
		game.state.hands[record.ctx.target].includes(record.pulled) &&
		record.idsByOrder[record.pulled].some(old => same(old, id)));
	if (!pull)
		return;
	const card = game.common.thoughts[pull.pulled];
	if (!card.blind_playing || (card.info_lock?.length === 1 && !card.info_lock.has(id)))
		return;
	const visible = visibleIdentity(game, ctx.observer, pull.pulled);
	if (visible && !same(visible, id))
		return;
	if (game.state.hands.some((hand, seat) => seat !== pull.ctx.target && hand.some(order =>
		game.common.thoughts[order].saved && same(visibleIdentity(game, ctx.observer, order), id))))
		return;
	applyEffects(game, '5 pull promise', [{ order: pull.pulled, ids: [id], play: true, unlock: true }]);
}

/**
 * Invoke before the original clue interpreter, while focus and finesse
 * positions can still be evaluated against pre-clue knowledge.
 * @template {Game} T
 * @param {T} game
 * @param {ClueAction} action
 * @returns {T | undefined}
 */
export function interpretAdvancedClue(game, action) {
	if (game.level < LEVEL.CONTEXT || action.list.length === 0 || action.mistake)
		return;

	const stale = staleOnes(game, action);
	if (stale) {
		const { newer, older, nextIds, trashIds } = stale;
		return literalClue(game, action, { kind: 'stale ones clue', steps: [], effects: [
			{ order: newer, ids: nextIds, play: true }, { order: older, ids: trashIds, trash: true }
		] }, newer);
	}

	if (game.level < LEVEL.DOUBLE_BLUFFS)
		return;
	const ctx = clueContext(game, action);
	const confirmed = game.advanced.confirmedEjections.find(entry => entry.turn === game.state.turn_count &&
		entry.action.giver === action.giver && entry.action.target === action.target &&
		entry.action.clue.type === action.clue.type && entry.action.clue.value === action.clue.value);
	if (confirmed) {
		if (!action.noRecurse)
			rememberClue(game, { ...ctx, focus: confirmed.focus }, confirmed.plan);
		return literalClue(game, action, confirmed.plan, confirmed.focus);
	}
	completeFivePullPromise(game, ctx);
	const override = (game.level >= LEVEL.PRIORITY ? loadClue(game, action) : undefined) ?? outOfOrderFix(game, action);
	if (override) {
		if ('record' in override)
			cancelBaselineConnections(game, override.record);
		return literalClue(game, action, override.plan, override.focus);
	}
	let plan = eliminationClue(game, ctx) ?? classifyClue(game, ctx);
	// Information introduced during a rewind cannot give an earlier 5 Stall
	// a new blind response that the player could not see when it was clued.
	if (ctx.rank5 && plan?.steps.length && game.fiveStallTurns.includes(game.state.turn_count))
		plan = { kind: '5 stall', steps: [] };
	if (plan?.kind === '5 stall' && ctx.target === game.state.ourPlayerIndex && game.state.early_game) {
		const { onlyTwoSave, saves } = stallAlternatives(game, ctx);
		if (onlyTwoSave)
			addElimination(game, ctx.target, saves[0].id, 'Visible Rule 2 after a 5 stall');
	}
	if (!plan) {
		rememberFix(game, ctx);
		trashTouchElimination(game, ctx);
	}
	if (!action.noRecurse)
		rememberClue(game, ctx, plan);
	if (plan)
		return literalClue(game, action, plan, ctx.focus);

}

/**
 * @param {Record} record
 * @param {Identity} id
 */
function wasTrash(record, id) {
	return id.rank <= record.originalStacks[id.suitIndex] || id.rank > record.maxRanks[id.suitIndex];
}

/**
 * @param {Record} record
 * @param {Identity} id
 */
function wasAway(record, id) {
	return id.rank - record.originalStacks[id.suitIndex] - 1;
}

/**
 * @param {Game} game
 * @param {Record} record
 */
function cancelBaselineConnections(game, record) {
	const { common, state } = game;
	const cancelled = common.waiting_connections.filter(wc => wc.action_index === record.turn && wc.focus === record.ctx.focus);
	const retained = common.waiting_connections.filter(wc => !cancelled.includes(wc));
	const connectors = new Map(cancelled.filter(wc => !wc.symmetric).flatMap(wc =>
		wc.connections.filter(({ type, order, reacting }) => type === 'finesse' &&
			common.thoughts[order].finesse_index === record.turn && state.hands[reacting].includes(order))
			.map(({ order }) => /** @type {const} */ ([order, common.thoughts[order]]))));
	for (const wc of cancelled)
		remove_finesse(game, wc);
	common.waiting_connections = retained;

	// A Double Bluff can replace several competing finesse readings at once.
	// Even if a connector still has inferences, its blind-play note needs a live route.
	for (const [order, oldCard] of connectors) {
		const card = common.thoughts[order];
		if (!card.blind_playing || retained.some(wc => !wc.symmetric &&
			wc.connections.slice(wc.conn_index).some(conn => conn.type === 'finesse' && conn.order === order)))
			continue;
		common.updateThoughts(order, draft => {
			const restored = oldCard.old_inferred?.intersect(card.possible);
			draft.inferred = restored?.length ? restored : card.possible;
			draft.status = card.clued ? CARD_STATUS.CLUED : (oldCard.last_status === CARD_STATUS.CM ? CARD_STATUS.CM : undefined);
			draft.last_status = undefined;
			draft.old_inferred = undefined;
			draft.finesse_index = -1;
			draft.uncertain = false;
			draft.hidden = false;
			draft.certain_finessed = false;
		});
	}
}

/**
 * @param {Game} game
 * @param {Record} record
 * @param {Identity} first
 * @param {Identity} second
 */
function doubleEffects(game, record, first, second) {
	const { ctx } = record;
	const successors = [first, second].map(id => ({ suitIndex: id.suitIndex, rank: id.rank + 1 }));
	const trueConnection = first.suitIndex === second.suitIndex && first.rank + 1 === second.rank;
	const hard = trueConnection && ctx.clue.type === CLUE.RANK && ctx.clue.value > second.rank + 1;
	const connecting = ctx.ids.filter(id => same(id, successors[1]) && trueConnection);
	const allowed = ctx.ids.filter(id => {
		if (wasTrash(record, id))
			return false;
		if (hard || ctx.noInformation)
			return true;
		if (ctx.clue.type === CLUE.RANK && !trueConnection && wasAway(record, id) === 1)
			return successors.every(next => !same(id, next));
		if (game.level >= LEVEL.EJECTIONS_DISCHARGES && id.rank === 5)
			return false;
		return wasAway(record, id) >= 2;
	});
	const inferred = connecting.length && !hard ? connecting : allowed;
	return inferred.length ? [{ order: ctx.focus, ids: inferred, unlock: true }] : [];
}

/** @param {Record} record */
function dischargeEffects(record) {
	const { ctx, idsByOrder } = record;
	const { focus, fresh } = ctx;
	const ids = idsByOrder[focus];
	const trash = ids.filter(id => wasTrash(record, id));
	const dupes = ids.filter(id => !wasTrash(record, id) && ctx.list.some(o =>
		o !== focus && idsByOrder[o].some(other => same(other, id))) &&
		record.unseen.some(other => same(other.id, id) && other.count >= 2));
	const feasible = [...trash, ...dupes];
	if (feasible.length === 0)
		return [];
	const other = fresh.filter(o => o !== focus).map(order => ({
		order, ids: idsByOrder[order].filter(id => !wasTrash(record, id)), unlock: true
	}));
	return [{ order: focus, ids: feasible, trash: trash.length > 0 && dupes.length === 0,
		status: CARD_STATUS.CALLED_TO_DC, unlock: true }, ...other];
}

/**
 * @param {Game} game
 * @param {Record} record
 * @param {PlayAction} action
 * @param {number} offset
 */
function observedFivePull(game, record, action, offset) {
	const { ctx, idsByOrder, pulled } = record;
	const { playerIndex, order: playedOrder, suitIndex, rank } = action;
	const live = idsByOrder[pulled].filter(id => !wasTrash(record, id));
	if (offset > 0 && playerIndex !== ctx.next)
		return;
	if (offset === 1) {
		const ids = live.filter(id => wasAway(record, id) >= 2);
		if (ids.length)
			return { kind: '5 number ejection', effects: [{ order: pulled, ids, status: CARD_STATUS.CM, trash: false, unlock: true }] };
	}
	if (offset === 2) {
		const ids = idsByOrder[pulled].filter(id => wasTrash(record, id));
		if (ids.length)
			return { kind: '5 number discharge', effects: [{ order: pulled, ids, status: CARD_STATUS.CLUED, trash: true, unlock: true }] };
	}
	if (offset !== 0)
		return;

	const finish = ids => [{ order: pulled, ids, status: CARD_STATUS.FINESSED, play: true, unlock: true }];
	const successor = { suitIndex, rank: rank + 1 };
	const connecting = live.filter(id => same(id, successor));
	const seats = followingPlayers(game.state, ctx.giver);
	const later = seats.slice(seats.indexOf(playerIndex) + 1).filter(seat => seat !== ctx.target);
	const second = later.find(seat => same(visibleIdentity(game, ctx.target, ctx.positions[seat][0]), successor));
	const farther = second !== undefined ? live.filter(id => id.suitIndex === suitIndex && id.rank === rank + 2) : [];

	const behind = ctx.positions[playerIndex][1];
	const hidden = visibleIdentity(game, ctx.target, behind);
	const layered = hidden && !same(hidden, action) && wasAway(record, hidden) === 0 &&
		game.state.hands[playerIndex].includes(behind) && !isInverted(game.state.variant, hidden)
		? live.filter(id => id.suitIndex === hidden.suitIndex && id.rank === hidden.rank + 1) : [];
	if (farther.length || layered.length) {
		const kind = farther.length ? '5 pull double finesse' : '5 pull clandestine finesse';
		const response = farther.length ? { seat: second, order: ctx.positions[second][0], id: successor } :
			{ seat: playerIndex, order: behind, id: hidden };
		return { kind, effects: [{ order: pulled, ids: connecting.concat(farther, layered), status: CARD_STATUS.CM }],
			continuation: { kind, steps: [
				{ seat: playerIndex, order: playedOrder }, { ...response, immediate: true }
			], effects: finish(farther.length ? farther : layered), onMiss: connecting.length ? finish(connecting) : [] } };
	}
	if (connecting.length)
		return { kind: '5 pull finesse', effects: finish(connecting) };
}

/**
 * Resolve signals that the clue recipient couldn't read at clue time.
 * Only action evidence from the saved finesse positions can select them.
 * @param {Game} game
 * @param {Record} record
 * @param {PlayAction} action
 */
function observedSignal(game, record, action) {
	const { ctx, turn, idsByOrder, pulled } = record;
	const { playerIndex, order, suitIndex, rank } = action;
	const elapsed = game.state.turn_count - turn;
	const { focus, ids, next, second, positions, target } = ctx;
	const offset = positions[playerIndex].indexOf(order);
	const played = { suitIndex, rank };
	if (target !== game.state.ourPlayerIndex || offset === -1 || record.priorClued.includes(order))
		return;
	const seats = followingPlayers(game.state, ctx.giver);
	const forward = seats.indexOf(playerIndex) < seats.indexOf(target) && elapsed === seats.indexOf(playerIndex) + 1;
	if (forward && ctx.rank5 && ctx.lowScore && pulled !== undefined && record.plan?.kind === '5 pull')
		return observedFivePull(game, record, action, offset);

	if (elapsed === 2 && playerIndex === second && record.first && offset === 0 &&
		game.level >= LEVEL.DOUBLE_BLUFFS && !ctx.rank5 && ctx.target !== ctx.next) {
		const effects = doubleEffects(game, record, record.first, played);
		if (effects.length)
			return { kind: 'observed double bluff or double finesse', effects };
	}
	if (elapsed !== 1 || playerIndex !== next || target === next)
		return;
	if (game.level >= LEVEL.EJECTIONS_DISCHARGES && ctx.fresh.includes(focus) && !isInverted(game.state.variant, played)) {
		if (offset === 0 && ctx.chop && orangeColour(game.state.variant, ctx.clue)) {
			const orange = ids.filter(id => isInverted(game.state.variant, id) && wasAway(record, id) === 0);
			if (orange.length)
				return { kind: 'orange fix clue bluff', effects: [{ order: focus, ids: orange, play: true, unlock: true }] };
		}
		if (offset === 2 && orangeTrashReading(game, ctx)) {
			const orange = ids.filter(id => isInverted(game.state.variant, id) && wasTrash(record, id));
			if (orange.length)
				return { kind: 'orange trash discharge', effects: [{ order: focus, ids: orange, trash: true, unlock: true }] };
		}
	}

	if (game.level >= LEVEL.IGNITION && offset === 0 && (record.plan?.kind === '5 chop move' ||
		ctx.knownTrash && ctx.chopMove.length > 0 && ctx.focus_interp !== FOCUS_INTERP.TRASH_PUSH)) {
		const orders = record.plan?.effects?.map(effect => effect.order) ?? ctx.chopMove;
		const first = orders[0];
		const last = orders.at(-1);
		const candidates = idsByOrder[first]?.filter(id => wasAway(record, id) === 0 && !same(id, played));
		if (candidates?.length)
		{return { kind: 'chop move ignition', effects: [
			{ order: first, ids: candidates, status: CARD_STATUS.FINESSED, play: true },
			...(last === first ? [] : [{ order: last, status: CARD_STATUS.CLUED, trash: true }])
		] };}
	}

	if (game.level >= LEVEL.EJECTIONS_DISCHARGES) {
		if (offset === 1 && ctx.clue.type === CLUE.COLOUR && !ctx.brownSave && ctx.fresh.includes(focus) &&
			game.state.variant.suits.length !== 3) {
			const fives = ids.filter(id => id.rank === 5 && wasAway(record, id) >= 2);
			if (fives.length)
				return { kind: '5 color ejection', effects: [{ order: focus, ids: fives, unlock: true }] };
		}
		if (offset === 2 && ctx.fresh.includes(focus) && !ctx.knownTrash) {
			const effects = dischargeEffects(record);
			if (effects.length)
				return { kind: 'observed discharge', effects };
		}
		if (ctx.focus_interp === FOCUS_INTERP.TRASH_PUSH && (offset === 1 || offset === 2)) {
			const candidates = ids.filter(id => offset === 2 ? wasTrash(record, id) :
				!wasTrash(record, id) && wasAway(record, id) >= 2);
			if (candidates.length)
			{return { kind: offset === 2 ? 'trash push discharge' : 'trash push ejection', effects: [
				{ order: focus, ids: candidates, status: offset === 2 ? CARD_STATUS.CLUED : CARD_STATUS.CM, trash: offset === 2, unlock: true }
			] };}
		}
	}
	if (game.level >= LEVEL.CHARMS && offset === 3 && ctx.fresh.includes(focus)) {
		const fours = ids.filter(id => id.rank === 4 && wasAway(record, id) >= 3);
		if (fours.length)
			return { kind: '4 charm', effects: [{ order: focus, ids: fours, unlock: true }] };
	}
}

/**
 * @param {Game} game
 * @param {Record} record
 * @param {PlayAction} played
 */
function outOfOrderCorollary(game, record, played) {
	const { ctx } = record;
	if (game.level < LEVEL.ADVANCED_MOVES || ctx.target !== game.state.ourPlayerIndex ||
		ctx.clue.type !== CLUE.COLOUR || ctx.fresh.length < 2 ||
		ctx.ids.some(id => same(id, played)) || !ctx.ids.some(id => wasAway(record, id) === 0))
		return;
	const effects = ctx.fresh.filter(order => order !== ctx.focus).flatMap(order => {
		const ids = record.idsByOrder[order].filter(id => wasAway(record, id) !== 0);
		return ids.length ? [{ order, ids, unlock: true }] : [];
	});
	applyEffects(game, 'out-of-order corollary', effects);
}

/**
 * @param {Game} game
 * @param {Record} record
 * @param {string} kind
 * @param {Effect[]} effects
 * @param {PlayAction | DiscardAction} action
 */
function finishSignal(game, record, kind, effects, action) {
	// Keep the interpretation demonstrated by an actual response when a
	// rewind changes the finesse positions used to reconstruct this clue.
	if (kind === '5 color ejection' && action.type === 'play' && !game.advanced.confirmedEjections.some(entry => entry.turn === record.turn)) {
		const plan = { kind, steps: [{ seat: action.playerIndex, order: action.order, immediate: true }], effects };
		game.advanced = { ...game.advanced, confirmedEjections: [...game.advanced.confirmedEjections,
			{ turn: record.turn, action: record.ctx.action, focus: record.ctx.focus, plan }] };
	}
	cancelBaselineConnections(game, record);
	applyEffects(game, kind, effects);
	rememberFollowups(game, kind, effects);

	if (game.level < LEVEL.UNNECESSARY_MOVES || game.state.inEndgame() || record.ctx.filledIn)
		return;

	const { ctx } = record;
	const focus = game.common.thoughts[ctx.focus];
	const unknownTrash = kind.includes('trash discharge') || kind === 'observed discharge' && focus.trash ||
		kind === 'trash finesse' || kind === 'trash bluff';
	const unnecessary = kind === 'trash finesse' || kind === 'trash bluff' ||
		(ctx.fresh.length === 1 && directPlayClue(game, ctx.giver, action.playerIndex, action.order));
	if (!unknownTrash || !unnecessary)
		return;

	if (ctx.chop && record.afterChop !== undefined) {
		const order = record.afterChop;
		const ids = record.idsByOrder[order]?.filter(id => {
			const nextRank = game.state.play_stacks[id.suitIndex] + (id.suitIndex === action.suitIndex ? 2 : 1);
			return id.rank === nextRank;
		});
		if (ids?.length)
			applyEffects(game, 'unnecessary trash push', [{ order, ids, status: CARD_STATUS.FINESSED, play: true }]);
	}
	else {
		applyEffects(game, 'unnecessary trash chop move', ctx.chopMove.map(order => ({ order, status: CARD_STATUS.CM })));
	}
}

/**
 * @param {Game['state']} state
 * @param {Record} record
 */
export function clueSignalExpired(state, record) {
	const elapsed = state.turn_count - record.turn;
	if (elapsed > 2 * state.numPlayers)
		return true;
	const { plan, ctx, step } = record;
	if (!plan?.kind.startsWith('5 pull ') || !plan.kind.endsWith('finesse'))
		return false;
	const turnsToTarget = (ctx.target - ctx.giver + state.numPlayers) % state.numPlayers;
	return elapsed >= turnsToTarget && plan.steps.slice(0, step).every(response => record.priorClued.includes(response.order));
}

/**
 * Advance explicit plans and infer alternative readings from the first two
 * reactions. A clue, discard, wrong slot, or missed turn cancels an immediate
 * obligation, so a later unrelated play cannot complete it.
 * @param {Game} game
 * @param {ClueAction | PlayAction | DiscardAction} action
 */
export function resolveClueSignals(game, action) {
	if (game.level < LEVEL.DOUBLE_BLUFFS)
		return;
	const { state } = game;
	const actor = action.type === 'clue' ? action.giver : action.playerIndex;
	const records = [...game.advanced.clues];
	let used = false;
	for (let index = records.length - 1; index >= 0; index--) {
		const record = records[index];
		const { ctx, turn, plan, step, confirmed } = record;
		const elapsed = state.turn_count - turn;
		if (elapsed <= 0 || confirmed || clueSignalExpired(state, record))
			continue;
		const expected = plan?.steps[step];
		const played = action.type === 'play' ? action : undefined;
		const discarded = action.type === 'discard' && !action.failed ? action : undefined;
		const response = expected?.discard ? discarded : played;
		const sameStep = expected && response && expected.seat === actor && expected.order === response.order &&
			(!expected.id || same(expected.id, response));

		// A Trash Push does not ignite a second bystander after the player
		// immediately after the giver already took the blind response.
		if (plan?.kind === 'unnecessary trash push ignition' && played && elapsed === 1 &&
			actor === ctx.next && actor !== ctx.target && expected?.seat !== actor &&
			ctx.positions[actor][0] === played.order && !record.priorClued.includes(played.order)) {
			records[index] = { ...record, confirmed: true };
			continue;
		}

		if (!used && sameStep) {
			const complete = step + 1 === plan.steps.length;
			const first = record.first ?? { suitIndex: response.suitIndex, rank: response.rank };
			records[index] = { ...record, first, step: step + 1, confirmed: complete };
			if (complete) {
				const effects = played && plan.kind.includes('double bluff') ? doubleEffects(game, record, first, played) : plan.effects;
				finishSignal(game, record, plan.kind, effects ?? [], response);
				const dupe = played && duplicitousEffects(game, record, played);
				if (dupe)
					applyEffects(game, dupe.kind, dupe.effects);
			}
			used = true;
			continue;
		}
		if (expected && actor === expected.seat && (expected.immediate || !state.hands[actor].includes(expected.order))) {
			if (plan.onMiss)
				applyEffects(game, '5 pull finesse', plan.onMiss);
			records[index] = { ...record, plan: undefined, confirmed: ctx.target !== state.ourPlayerIndex };
		}
		if (!used && discarded && elapsed === 1 && game.level >= LEVEL.EJECTIONS_DISCHARGES &&
			hasInvertedSuit(state.variant) && ctx.target === state.ourPlayerIndex && actor === ctx.next &&
			ctx.target !== actor && ctx.clue.type === CLUE.COLOUR && !ctx.chop && ctx.fresh.includes(ctx.focus) &&
			ctx.positions[actor][0] === discarded.order) {
			const hollow = isInverted(state.variant, discarded);
			const ids = ctx.ids.filter(id => isInverted(state.variant, id) !== hollow && wasAway(record, id) === 1 &&
				!wasTrash(record, id) && (hollow || orangeColour(state.variant, ctx.clue)));
			if (ids.length) {
				finishSignal(game, record, hollow ? 'hollow bluff' : 'citrus bluff', [{ order: ctx.focus, ids, unlock: true }], discarded);
				records[index] = { ...record, confirmed: true };
				used = true;
			}
		}

		if (!played || used)
			continue;
		const observed = observedSignal(game, record, played) ?? duplicitousEffects(game, record, played);
		if (observed) {
			finishSignal(game, record, observed.kind, observed.effects, played);
			records[index] = 'continuation' in observed ? { ...record, plan: observed.continuation, step: 1, confirmed: false } :
				{ ...record, confirmed: true };
			used = true;
		}
		else if (actor === ctx.next && elapsed === 1 && ctx.positions[actor][0] === played.order) {
			records[index] = { ...record, first: { suitIndex: played.suitIndex, rank: played.rank } };
			outOfOrderCorollary(game, record, played);
			if (game.level >= LEVEL.UNNECESSARY_MOVES && game.lastMove === CLUE_INTERP.TRASH_FINESSE)
				finishSignal(game, record, 'trash finesse', [], played);
		}
	}
	game.advanced = { ...game.advanced, clues: records.filter(r => state.turn_count - r.turn <= 2 * state.numPlayers),
		followups: game.advanced.followups.filter(next => (next.seat !== actor || next.turn === state.turn_count) && state.turn_count <= next.turn + state.numPlayers) };
}

/**
 * @param {Game} game
 * @returns {PerformAction | undefined}
 */
export function requiredClueAction(game) {
	const { state, common } = game;
	for (const record of game.advanced.clues) {
		const step = record.plan?.steps[record.step];
		const elapsed = state.turn_count - record.turn;
		if (elapsed <= 0 || record.confirmed || clueSignalExpired(state, record) || step?.seat !== state.ourPlayerIndex ||
			!state.ourHand.includes(step.order))
			continue;
		const thought = game.me.thoughts[step.order];
		const canPlay = step.discard || (step.id ? thought.possible.has(step.id) && state.isPlayable(step.id) :
			thought.possible.some(id => state.isPlayable(id)));
		if (canPlay)
			return { type: ACTION.PLAY, target: step.order, ...(step.request && { request: step.request }) };
	}

	for (const next of game.advanced.followups) {
		if (state.turn_count - next.turn > state.numPlayers || next.seat !== state.ourPlayerIndex || !state.ourHand.includes(next.order))
			continue;
		const possible = game.me.thoughts[next.order].possible;
		if (next.ids?.some(id => possible.has(id) && state.isPlayable(id)))
			return { type: ACTION.PLAY, target: next.order };
	}

	if (game.level >= LEVEL.EJECTIONS_DISCHARGES && state.clue_tokens < 8) {
		const discard = state.ourHand.find(order => common.thoughts[order].status === CARD_STATUS.CALLED_TO_DC);
		if (discard !== undefined && publicPlays(game, state.ourPlayerIndex).length === 0)
			return { type: ACTION.DISCARD, target: discard };
	}
}

/**
 * @param {Game} game
 * @param {PerformAction} fallback
 * @returns {PerformAction | undefined}
 */
export function findAdvancedClue(game, fallback) {
	const { state } = game;
	if (game.level < LEVEL.DOUBLE_BLUFFS || state.clue_tokens === 0 || state.inEndgame() ||
		game.me.thinksPlayables(state, state.ourPlayerIndex).some(o => game.common.thoughts[o].blind_playing))
		return;

	// Keep a real save for the next player in preference to an optional signal.
	const next = state.nextPlayerIndex(state.ourPlayerIndex);
	const nextChop = game.common.chop(state.hands[next]);
	const nextId = visibleIdentity(game, state.ourPlayerIndex, nextChop);
	const urgent = nextId && state.isCritical(nextId) && publicPlays(game, next).length === 0;
	if (urgent)
		return;

	let best;
	let bestValue = fallback.type === ACTION.PLAY ? 2.25 : fallback.type === ACTION.DISCARD ? 1.15 : 2.05;
	const seats = followingPlayers(state, state.ourPlayerIndex);
	for (const target of seats) {
		for (const clue of state.allValidClues(target)) {
			const list = state.clueTouched(state.hands[target], clue);
			const action = /** @type {ClueAction} */ ({ type: 'clue', giver: state.ourPlayerIndex, target, clue, list });
			const ctx = clueContext(game, action);
			const plan = classifyClue(game, ctx);
			if (!plan || !plan.steps.length || plan.value <= bestValue)
				continue;

			const readings = new Map(seats.map(seat => [seat, classifyClue(game, clueContext(game, action, seat))]));
			// Compare each intended response and look for additional blind plays
			// that a player might call from their own view of the table.
			const compatible = plan.steps.every((step, index) => {
				if (step.seat === target && plan.kind === 'unnecessary trash push ignition')
					return step.order === ctx.focus;
				const theySee = readings.get(step.seat);
				return theySee?.steps[index]?.order === step.order && theySee.kind === plan.kind;
			});
			const extraResponse = seats.some(seat => readings.get(seat)?.steps.some(step => step.seat === seat &&
				!plan.steps.some(expected => expected.seat === seat && expected.order === step.order && expected.request === step.request)));
			if (!compatible || extraResponse)
				continue;

			const stacks = [...state.play_stacks];
			const legal = plan.steps.every(step => {
				const id = visibleIdentity(game, state.ourPlayerIndex, step.order);
				if (!id || stacks[id.suitIndex] !== id.rank - 1)
					return false;
				stacks[id.suitIndex]++;
				return true;
			});
			if (!legal)
				continue;
			best = { type: clue.type === CLUE.COLOUR ? ACTION.COLOUR : ACTION.RANK, target, value: clue.value };
			bestValue = plan.value;
		}
	}
	return best;
}
