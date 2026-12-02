import { CLUE } from '../../../constants.js';
import { CARD_STATUS } from '../../../basics/Card.js';
import { LEVEL, FOCUS_INTERP } from '../h-constants.js';
import { hasInvertedSuit, isInverted } from '../../../variants.js';
import { orangeColour, orangeTrashReading } from '../variants/orange.js';
import { outOfOrderRequest } from './dupes-and-fixes.js';
import { blindStep, playableSlot, stallAlternatives } from './clue-context.js';
import { blindBurden, connectionRoute, directPlayClue, followingPlayers, knownDuplicate, literalIds,
	publicPlays, safeOrders, same, useful, visibleIdentity } from './table.js';

/** @typedef {import('../../h-group.js').default} Game */
/** @typedef {import('../../../types.js').Identity} Identity */
/** @typedef {import('./clue-context.js').ClueContext} ClueContext */
/** @typedef {{seat: number, order: number, id?: Identity, immediate?: boolean, request?: 'play' | 'discard', discard?: boolean}} Step */
/** @typedef {{order: number, ids?: Identity[], status?: import('../../../basics/Card.js').Card['status'], trash?: boolean, unlock?: boolean, play?: boolean}} Effect */
/** @typedef {{kind: string, steps: Step[], effects?: Effect[], onSignal?: Effect[], onMiss?: Effect[], value?: number}} Plan */

const signal = (kind, steps, effects = [], value = 0) => ({ kind, steps, effects, value });

/**
 * @param {Game} game
 * @param {ClueContext} ctx
 */
function saveLike(game, ctx) {
	const { clue, chop, focusId, ids } = ctx;
	return chop && ((clue.type === CLUE.RANK && (clue.value === 2 || clue.value === 5)) ||
		(focusId ? focusId.rank !== 5 && game.state.isCritical(focusId) :
			ids.length > 0 && ids.every(id => id.rank !== 5 && game.state.isCritical(id))));
}

/**
 * @param {Game} game
 * @param {number} order
 * @param {ClueContext} ctx
 */
function playableIds(game, order, ctx) {
	return literalIds(game, ctx.target, order, ctx.action).filter(id =>
		!game.state.isBasicTrash(id) && id.rank <= game.common.hypo_stacks[id.suitIndex] + 1);
}

/**
 * @param {Game} game
 * @param {ClueContext} ctx
 * @param {string} kind
 * @param {number[]} [skip]
 */
export function ignition(game, ctx, kind, skip = []) {
	const { state } = game;
	const seats = followingPlayers(state, ctx.giver).filter(seat => !skip.includes(seat));
	const first = seats.find(seat => publicPlays(game, seat).length === 0);
	const later = seats.slice(seats.indexOf(first) + 1);
	if (first === undefined)
		return;
	const firstStep = blindStep(game, ctx, first);
	const lastStep = later.map(seat => blindStep(game, ctx, seat)).findLast(Boolean);
	if (firstStep && lastStep)
		return signal(kind, [firstStep, { ...lastStep, immediate: false }], [], 2);
}

/**
 * @param {Game} game
 * @param {ClueContext} ctx
 * @param {number[]} orders
 */
function chopMovePlan(game, ctx, orders) {
	if (orders.length === 0)
		return;
	const cmEffect = orders.map(order => ({ order, status: CARD_STATUS.CM }));
	const next = blindStep(game, ctx, ctx.next);
	const first = orders[0], last = orders.at(-1);
	if (game.level < LEVEL.IGNITION || !next || ctx.target === ctx.next || game.state.inEndgame())
		return signal('5 chop move', [], cmEffect, 0);

	const id = visibleIdentity(game, ctx.observer, first);
	const lastId = visibleIdentity(game, ctx.observer, last);
	const harmlessTail = first === last || (lastId && (game.state.isBasicTrash(lastId) ||
		ctx.hand.some(order => order !== last && !game.common.thoughts[order].saved &&
			same(visibleIdentity(game, ctx.observer, order), lastId))));
	if (!id || !game.state.isPlayable(id) || !harmlessTail ||
		!directPlayClue(game, ctx.observer, ctx.target, first))
		return signal('5 chop move', [], cmEffect, 0);

	/** @type {Effect[]} */
	const effects = [{ order: first, ids: playableIds(game, first, ctx), status: CARD_STATUS.FINESSED, play: true }];
	if (first !== last)
		effects.push({ order: last, ids: [], status: CARD_STATUS.CLUED, play: false, trash: true });
	return { ...signal('chop move ignition', [next], effects, 2), onSignal: cmEffect.filter(effect => effect.order === first || effect.order === last) };
}

/**
 * A Double Finesse can finish after the target's turn, provided the first
 * blind play demonstrates the pull before the target acts.
 * @param {Game} game
 * @param {ClueContext} ctx
 * @param {Identity} pulled
 * @returns {Step[] | undefined}
 */
function reverseFivePull(game, ctx, pulled) {
	if (game.state.playableAway(pulled) !== 2)
		return;
	const seats = followingPlayers(game.state, ctx.giver);
	const targetIndex = seats.indexOf(ctx.target);
	const ids = [2, 1].map(distance => ({ suitIndex: pulled.suitIndex, rank: pulled.rank - distance }));
	/**
	 * @param {number[]} players
	 * @param {Identity} id
	 */
	const response = (players, id) => players.map(seat => ({ seat, order: ctx.positions[seat][0], id, immediate: true }))
		.find(({ order }) => {
			if (order === undefined)
				return false;
			const visible = visibleIdentity(game, ctx.observer, order);
			return visible ? same(visible, id) : game.common.thoughts[order].possible.has(id);
		});
	const first = response(seats.slice(0, targetIndex), ids[0]);
	const second = response(seats.slice(targetIndex + 1), ids[1]);
	if (first && second)
		return [first, second];
}

/**
 * @param {Game} game
 * @param {ClueContext} ctx
 */
export function fiveTech(game, ctx) {
	const { state, common } = game;
	if (game.level < LEVEL.FIVE_TECH || !ctx.rank5 || ctx.fresh.length === 0 || ctx.list.includes(ctx.chopOrder))
		return;
	const oldest = ctx.fresh.at(-1);
	const candidates = ctx.hand.slice(ctx.hand.indexOf(oldest) + 1).filter(o => !common.thoughts[o].saved && !ctx.list.includes(o));
	const { canStall } = stallAlternatives(game, ctx);
	if (canStall || candidates.length === 0)
		return ctx.lowScore ? signal('5 stall', [], [], 0) : undefined;

	if (candidates.length === 1) {
		if (state.early_game || ctx.lowScore || (game.level >= LEVEL.IGNITION && !state.inEndgame()))
			return chopMovePlan(game, ctx, candidates);
		return;
	}

	if (!ctx.lowScore)
		return;

	const firstFive = ctx.fresh[0];
	const pulled = ctx.hand.slice(ctx.hand.indexOf(firstFive) + 1).find(o => !common.thoughts[o].saved && !ctx.list.includes(o));
	if (pulled === undefined)
		return signal('5 stall', [], [], 0);

	const id = visibleIdentity(game, ctx.observer, pulled);
	const possible = literalIds(game, ctx.target, pulled, ctx.action);
	const atLeastTwo = possible.filter(i => !state.isBasicTrash(i) && state.playableAway(i) >= 2);
	const trash = possible.filter(i => state.isBasicTrash(i));
	if (id && ctx.target !== ctx.next) {
		const route = connectionRoute(game, id, { ...ctx, forward: true, list: [pulled, ...ctx.list] });
		if (route !== undefined && route.some(step => step.blind)) {
			return signal('5 pull finesse', route.filter(step => !step.known).map(step => ({ ...step, immediate: false })),
				[{ order: pulled, ids: [id], status: CARD_STATUS.FINESSED, play: true }], 1 + route.length);
		}
		const reversed = route === undefined ? reverseFivePull(game, ctx, id) : undefined;
		if (reversed) {
			return signal('5 pull double finesse', reversed,
				[{ order: pulled, ids: [id], status: CARD_STATUS.FINESSED, play: true }], 3);
		}
		const blocked = route === undefined && (() => {
			const connector = { suitIndex: id.suitIndex, rank: id.rank - 1 };
			const positions = ctx.positions[ctx.next];
			const first = visibleIdentity(game, ctx.observer, positions[0]);
			const second = visibleIdentity(game, ctx.observer, positions[1]);
			return state.playableAway(id) === 1 && second && same(second, connector) &&
				(first ? state.isPlayable(first) : playableSlot(game, ctx, ctx.next, positions[0]))
				? [{ seat: ctx.next, order: positions[0], immediate: true }, { seat: ctx.next, order: positions[1], id: connector }]
				: undefined;
		})();
		if (blocked)
			return signal('5 pull clandestine finesse', blocked, [{ order: pulled, ids: [id], status: CARD_STATUS.FINESSED, play: true }], 3);

		const delayed = id.rank <= common.hypo_stacks[id.suitIndex] + 1 && !state.isBasicTrash(id);
		if (!delayed && state.isBasicTrash(id)) {
			const step = blindStep(game, ctx, ctx.next, 2);
			if (step)
				return signal('5 number discharge', [step], [{ order: pulled, ids: trash, status: CARD_STATUS.CLUED, trash: true }], 1);
		}
		if (!delayed && state.playableAway(id) >= 2 && !state.isBasicTrash(id)) {
			const step = blindStep(game, ctx, ctx.next, 1);
			if (step)
				return signal('5 number ejection', [step], [{ order: pulled, ids: atLeastTwo, status: CARD_STATUS.CM }], 1);
		}
		if (!delayed)
			return signal('5 stall', [], [], 0);
	}
	const playable = possible.filter(i => !state.isBasicTrash(i) && i.rank <= common.hypo_stacks[i.suitIndex] + 1);
	if (playable.length === 0 || (id && !playable.some(candidate => same(candidate, id))))
		return;
	return signal('5 pull', [], [{ order: pulled, ids: playable, status: CARD_STATUS.FINESSED, play: true }], 1);
}

/**
 * @param {Game} game
 * @param {ClueContext} ctx
 */
function trashClue(game, ctx) {
	const { state } = game;
	const { focusId, target, next, focus, ids, list, chopMove } = ctx;
	const trash = ids.filter(id => state.isBasicTrash(id));
	if (ctx.knownTrash) {
		if (game.level < LEVEL.IGNITION || ctx.severity > 1 || ctx.fresh.length === 0)
			return;
		if (ctx.focus_interp !== FOCUS_INTERP.TRASH_PUSH && chopMove.length > 0 &&
			chopMove.some(order => useful(game, ctx.observer, order))) {
			const plan = chopMovePlan(game, ctx, chopMove);
			return plan?.kind === 'chop move ignition' ? plan : undefined;
		}
		const possiblePush = ctx.focus_interp === FOCUS_INTERP.TRASH_PUSH && focusId && !state.isBasicTrash(focusId);
		// The giver has to be able to tell that the focus is trash as well.
		if (ctx.sharedTrash && !possiblePush && (ctx.chop || chopMove.length === 0 || chopMove.every(order => {
			const id = visibleIdentity(game, ctx.observer, order);
			return id && state.isBasicTrash(id);
		}))) {
			const plan = ignition(game, ctx, 'trash double ignition');
			if (!plan)
				return;
			const [first] = plan.steps;
			const firstId = visibleIdentity(game, ctx.observer, first.order);
			// The first player may have an ordinary finesse reading if only
			// their own hidden card makes the focus look like known trash.
			if (firstId && literalIds(game, target, focus, ctx.action, first.seat).some(id => same(id, firstId)))
				return;
			return plan;
		}
		return;
	}

	if (!focusId || target === next || game.level < LEVEL.EJECTIONS_DISCHARGES || !ctx.fresh.includes(focus))
		return;
	const step = blindStep(game, ctx, next, 2);
	if (!step || ctx.severity > 1)
		return;

	if (state.isBasicTrash(focusId)) {
		const live = ids.filter(id => !state.isBasicTrash(id));
		const usefulSide = ctx.fresh.filter(o => o !== focus && useful(game, ctx.observer, o));
		if (trash.length > 0 && live.length > 0 && (usefulSide.length > 0 ||
			live.some(id => id.rank > game.common.hypo_stacks[id.suitIndex] + 1)))
		{return signal('unknown trash discharge', [step], [
			{ order: focus, ids: trash, status: CARD_STATUS.CLUED, trash: true },
			...usefulSide.map(order => ({ order, ids: literalIds(game, target, order, ctx.action).filter(id => !state.isBasicTrash(id)) }))
		], 1 + usefulSide.length);}
	}
	else if (!ctx.chop || ctx.clue.value !== 2 || ctx.clue.type !== CLUE.RANK) {
		const matches = list.filter(order => order !== focus && same(focusId, visibleIdentity(game, ctx.observer, order)));
		if (matches.length === 0 || knownDuplicate(game, ctx.observer, focusId, ctx.hand))
			return;

		// A normal rank play can get multiple suits even when one is duplicated.
		const getsAnotherPlay = ctx.clue.type === CLUE.RANK && state.isPlayable(focusId) && ctx.fresh.some(order => {
			const id = visibleIdentity(game, ctx.observer, order);
			return id && !same(id, focusId) && state.isPlayable(id) && useful(game, ctx.observer, order);
		});
		// A playable clued predecessor also gives the clue an ordinary purpose.
		const predecessor = { suitIndex: focusId.suitIndex, rank: focusId.rank - 1 };
		const getsConnectedPlay = state.isPlayable(predecessor) && state.hands.some((hand, seat) => seat !== target &&
			publicPlays(game, seat).some(order => same(visibleIdentity(game, ctx.observer, order), predecessor)));
		if (!getsAnotherPlay && !getsConnectedPlay)
			return signal('unknown dupe discharge', [step], [{ order: focus, status: CARD_STATUS.CALLED_TO_DC }], 1);
	}
}

/**
 * @param {Game} game
 * @param {ClueContext} ctx
 */
function doubleOrCharm(game, ctx) {
	const { state } = game;
	const { giver, target, focus, focusId, list, next, second, observer, ids } = ctx;
	if (!focusId || state.isBasicTrash(focusId) || target === next || ctx.severity > 1)
		return;
	const gap = state.playableAway(focusId);
	const burden = blindBurden(game, focusId, next, focus, list);
	const route = connectionRoute(game, focusId, ctx);
	if (game.level >= LEVEL.EJECTIONS_DISCHARGES && ctx.clue.type === CLUE.COLOUR &&
		!ctx.brownSave && focusId.rank === 5 && ctx.fresh.includes(focus) && burden >= 2) {
		const step = blindStep(game, ctx, next, 1);
		if (step)
			return signal('5 color ejection', [step], [{ order: focus, ids: ids.filter(id => id.rank === 5) }], 2);
	}

	if (outOfOrderRequest(game, ctx))
		return;

	if (game.level < LEVEL.DOUBLE_BLUFFS || gap < 1 || (game.level >= LEVEL.EJECTIONS_DISCHARGES && focusId.rank === 5))
		return;
	if (gap === 1 && connectionRoute(game, focusId, { ...ctx, visibleOnly: true })?.length)
		return;
	const fp1 = ctx.positions[next][0];
	// The clue's positive touches are excluded from the target's second blind-play.
	const secondPositions = second === target ? ctx.positions[second].filter(order => !list.includes(order)) : ctx.positions[second];
	const fp2 = secondPositions[0];
	const first = visibleIdentity(game, observer, fp1);
	const secondId = visibleIdentity(game, observer, fp2);
	// A loaded White chop clue can start with a layered finesse in the
	// recipient's hand. Seeing both predecessors supports waiting for them.
	if (!first && ctx.chop && ctx.clue.type === CLUE.RANK && state.variant.suits.includes('White') &&
		second === target && gap >= 2 && publicPlays(game, target).length > 0 &&
		secondId?.suitIndex === focusId.suitIndex && state.isPlayable(secondId) &&
		same(visibleIdentity(game, observer, secondPositions[1]), { ...secondId, rank: secondId.rank + 1 }))
		return;
	const firstConnecting = first && same(first, { suitIndex: focusId.suitIndex, rank: focusId.rank - 1 });
	const existingConnector = route?.some(step => !step.blind);
	const compatibleFirst = ctx.observer !== giver && route?.[0]?.blind && route[0].order === fp1;
	const disconnectedFirst = ctx.observer !== giver && first && first.suitIndex !== focusId.suitIndex;
	const canFollow = playableSlot(game, ctx, second, fp2) ||
		(first && secondId && state.isPlayable(first) && same(secondId, { suitIndex: first.suitIndex, rank: first.rank + 1 }));
	const intermediate = focusId.rank === 3 || (ctx.clue.type === CLUE.COLOUR && focusId.rank === 4 && state.isCritical(focusId));
	const hasTrueRoute = route && route.every(step => step.known || step.seat !== giver) && (burden <= 2 || route.some(step => !step.blind));
	const wrongSuit = first && ids.some(id => same(id, { suitIndex: first.suitIndex, rank: first.rank + 1 })) && !firstConnecting;
	const potentialWrongSuit = !first && !hasInvertedSuit(state.variant) && ctx.clue.type === CLUE.RANK &&
		ids.some(id => id.suitIndex !== focusId.suitIndex && state.playableAway(id) === 1);
	const noInfo = game.level >= LEVEL.ADVANCED_MOVES && ctx.noInformation;
	// The initial blind play is shared with a true Double Finesse. After seeing
	// it, the second player gets the final say about connecting vs bluffing.
	if (state.numPlayers >= 3 && playableSlot(game, ctx, next, fp1) && canFollow &&
		((gap >= 2 && !intermediate && (!hasTrueRoute || compatibleFirst || disconnectedFirst)) ||
		 (gap === 1 && !existingConnector && (wrongSuit || potentialWrongSuit)) || (noInfo && !hasTrueRoute))) {
		return signal(noInfo ? 'no-information double bluff' :
			gap === 1 ? 'pestilent double bluff' : 'double bluff',
		[{ seat: next, order: fp1, immediate: true }, { seat: second, order: fp2, immediate: true }],
		[], 2 + Number(!ctx.repeated));
	}

	if (game.level >= LEVEL.CHARMS && focusId.rank === 4 && ctx.fresh.includes(focus) &&
		burden >= 3 && !intermediate && !canFollow) {
		const step = blindStep(game, ctx, next, 3);
		if (step)
			return signal('4 charm', [step], [{ order: focus, ids: ids.filter(id => id.rank === 4) }], 2);
	}
}

/**
 * @param {Game} game
 * @param {ClueContext} ctx
 */
function occupiedOrSuboptimal(game, ctx) {
	const { state, common } = game;
	const { focus, focusId, giver, target, next, fresh, chop, list, observer } = ctx;
	if (game.level < LEVEL.ADVANCED_MOVES || !focusId || target === next || state.inEndgame() ||
		!fresh.includes(focus) || state.isBasicTrash(focusId))
		return;

	const gap = state.playableAway(focusId);
	const occupied = publicPlays(game, giver).some(order => !common.thoughts[order].blind_playing &&
		!same(visibleIdentity(game, giver, order), { suitIndex: focusId.suitIndex, rank: focusId.rank - 1 })) &&
		publicPlays(game, next).length === 0 && safeOrders(game, next).length === 0 &&
		!state.hands[next].some(o => common.thoughts[o].clued && common.thoughts[o].possible.has(focusId)) &&
		fresh.filter(order => useful(game, observer, order)).length === 1;
	const alt = chop && state.isCritical(focusId) && state.allValidClues(target).some(clue =>
		clue.type !== ctx.clue.type && state.clueTouched(ctx.hand, clue).includes(focus) &&
		state.clueTouched(ctx.hand, clue).filter(order => !list.includes(order) && useful(game, observer, order)).length >= 2 &&
		!state.hands[next].some(o => common.thoughts[o].clued && common.thoughts[o].possibilities.has(focusId)));

	if ((!occupied && !alt) || gap > 1 || (gap === 0 && !saveLike(game, ctx)))
		return;

	const route = connectionRoute(game, focusId, ctx);
	const step = gap === 0 ? undefined :
		route?.find(step => !step.known) ?? blindStep(game, ctx, next);
	if (gap > 0 && !step)
		return;
	const kind = occupied ? 'occupied play clue' : 'suboptimal play clue';
	const ids = ctx.ids.filter(id => state.playableAway(id) === gap);
	return signal(kind, step ? [{ ...step, immediate: step.seat === next }] : [],
		[{ order: focus, ids, play: true }], 1 + Number(step !== undefined));
}

/**
 * @param {Game} game
 * @param {ClueContext} ctx
 * @returns {Plan | undefined}
 */
export function classifyClue(game, ctx) {
	const { state, common } = game;
	if (ctx.focus_interp === FOCUS_INTERP.VARIANT_TEMPO ||
		(state.variant.suits.length === 3 && (ctx.rank5 || ctx.focusId?.rank === 5)))
		return;
	const orangeFix = ctx.chop && orangeColour(state.variant, ctx.clue);
	if (orangeFix || ctx.focusId && isInverted(state.variant, ctx.focusId) && orangeTrashReading(game, ctx)) {
		if (game.level >= LEVEL.EJECTIONS_DISCHARGES && ctx.target !== ctx.next && ctx.fresh.includes(ctx.focus) && ctx.focusId) {
			const fixBluff = orangeFix && state.isPlayable(ctx.focusId);
			const discharge = !orangeFix && state.isBasicTrash(ctx.focusId);
			const step = (fixBluff || discharge) ? blindStep(game, ctx, ctx.next, discharge ? 2 : 0) : undefined;
			if (step && !publicPlays(game, ctx.next).length) {
				const effect = { order: ctx.focus, ids: [ctx.focusId], unlock: true, play: fixBluff, trash: discharge };
				return { kind: discharge ? 'orange trash discharge' : 'orange fix clue bluff',
					steps: [{ ...step, request: 'play' }], effects: [effect], value: 1 };
			}
		}
		return;
	}
	if (game.level >= LEVEL.EJECTIONS_DISCHARGES && hasInvertedSuit(state.variant) && ctx.clue.type === CLUE.COLOUR &&
		ctx.focusId && ctx.fresh.includes(ctx.focus) && !ctx.chop && ctx.target !== ctx.next &&
		state.playableAway(ctx.focusId) === 1 && !publicPlays(game, ctx.next).length &&
		!connectionRoute(game, ctx.focusId, { ...ctx, visibleOnly: true })) {
		const order = ctx.positions[ctx.next][0];
		const card = visibleIdentity(game, ctx.observer, order);
		const citrus = isInverted(state.variant, ctx.focusId);
		if (card && state.isBasicTrash(card) && isInverted(state.variant, card) !== citrus) {
			return { kind: citrus ? 'citrus bluff' : 'hollow bluff', steps: [
				{ seat: ctx.next, order, immediate: true, request: citrus ? 'discard' : 'play', discard: true }
			], effects: [{ order: ctx.focus, ids: [ctx.focusId], unlock: true }], value: 0.5 };
		}
	}
	const five = fiveTech(game, ctx);
	if (five)
		return five;

	if (game.level < LEVEL.DOUBLE_BLUFFS || ctx.action.mistake || ctx.positional || state.numPlayers < 3)
		return;

	if (game.level >= LEVEL.IGNITION && ctx.severity <= 1 && ctx.fresh.length === 0) {
		const replay = ctx.list.every(order => publicPlays(game, ctx.target).includes(order) &&
			common.thoughts[order].identity({ infer: true, symmetric: true }));
		const poke = ctx.list.every(order => common.thoughts[order].trash ||
			common.thoughts[order].possible.every(id => state.isBasicTrash(id)));
		if (replay || poke)
			return ignition(game, ctx, replay ? 'replay double ignition' : 'poke double ignition');
	}

	if (ctx.focus_interp === FOCUS_INTERP.TRASH_PUSH) {
		const id = ctx.focusId;
		if (game.level >= LEVEL.UNNECESSARY_MOVES && id && state.isPlayable(id) &&
			ctx.fresh.length === 1 && !ctx.filledIn && ctx.severity <= 1 && !state.inEndgame() &&
			directPlayClue(game, ctx.giver, ctx.target, ctx.focus)) {
			const targetPlay = { seat: ctx.target, order: ctx.focus, id };
			const seats = followingPlayers(state, ctx.giver);
			const ignitionSeats = seats.filter(seat => seat !== ctx.target);
			const ignited = ignitionSeats[0] === ctx.next && publicPlays(game, ctx.next).length === 0
				? blindStep(game, ctx, ctx.next)
				: ignitionSeats.map(seat => blindStep(game, ctx, seat)).findLast(Boolean);
			if (ignited) {
				const playFirst = seats.indexOf(ctx.target) < seats.indexOf(ignited.seat);
				const play = { ...targetPlay, immediate: true };
				return signal('unnecessary trash push ignition', playFirst ? [play, ignited] : [ignited, play], [], 3);
			}
		}
		if (game.level >= LEVEL.EJECTIONS_DISCHARGES && id && ctx.target !== ctx.next && !state.inEndgame()) {
			const step = blindStep(game, ctx, ctx.next, state.isBasicTrash(id) ? 2 : 1);
			if (step && (state.isBasicTrash(id) || state.playableAway(id) >= 2) &&
				!connectionRoute(game, id, { ...ctx, list: [ctx.focus, ...ctx.list], forward: true })) {
				const ids = state.isBasicTrash(id) ? ctx.ids.filter(p => state.isBasicTrash(p)) :
					ctx.ids.filter(p => !state.isBasicTrash(p) && state.playableAway(p) >= 2);
				return signal(state.isBasicTrash(id) ? 'trash push discharge' : 'trash push ejection', [step],
					[{ order: ctx.focus, ids, status: state.isBasicTrash(id) ? CARD_STATUS.CLUED : CARD_STATUS.CM, trash: state.isBasicTrash(id) }], 1);
			}
		}
		return;
	}

	const occupied = occupiedOrSuboptimal(game, ctx);
	if (!saveLike(game, ctx)) {
		const trash = trashClue(game, ctx);
		if (trash)
			return trash;
		const double = doubleOrCharm(game, ctx);
		if (double)
			return double;
	}
	return occupied;
}
