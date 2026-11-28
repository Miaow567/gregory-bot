import { ACTION, CLUE } from '../../../constants.js';
import { CARD_STATUS } from '../../../basics/Card.js';
import { LEVEL, CLUE_INTERP } from '../h-constants.js';
import { cardTouched } from '../../../variants.js';
import { connectionRoute, directPlayClue, publicIdentity, same, visibleIdentity } from './table.js';

/** @typedef {import('../../h-group.js').default} Game */
/** @typedef {import('../../../basics/Action.ts').ClueAction} ClueAction */
/** @typedef {import('../../../basics/Action.ts').PlayAction} PlayAction */
/** @typedef {import('./clue-context.js').ClueContext} ClueContext */
/** @typedef {import('./signals.js').Record} Record */
/** @typedef {import('./clue-signals.js').Effect} Effect */

/**
 * @param {Game} game
 * @param {Record} record
 * @param {PlayAction} action
 */
export function duplicitousEffects(game, record, action) {
	const { state, common } = game;
	const { ctx, knownBySeat, idsByOrder, priorClued, turn } = record;
	const { order, playerIndex, suitIndex, rank } = action;
	const revealed = { suitIndex, rank };
	if (game.level < LEVEL.DUPE_TECH || (action.rank === 5 || ctx.severity > 1) ||
		!knownBySeat.some((ids, seat) => seat !== playerIndex && ids.some(id => same(id, revealed))))
		return;

	// This was the card the clue actually caused to move. Allow the direct
	// recipient one circuit to act; unrelated plays do not reinterpret a clue.
	const direct = order === ctx.focus && playerIndex === ctx.target &&
		state.turn_count - turn <= state.numPlayers - 1 && ctx.fresh.includes(order);
	const blind = state.turn_count - turn === 1 && playerIndex === ctx.next &&
		ctx.positions[playerIndex].includes(order) && !priorClued.includes(order) && ctx.target !== playerIndex;
	if (!direct && !blind)
		return;

	const useful = ctx.fresh.filter(o => o !== order).filter(o => {
		const id = visibleIdentity(game, state.ourPlayerIndex, o);
		return id ? !same(id, revealed) && !state.isBasicTrash(id) :
			(o !== ctx.focus || !ctx.knownTrash) && idsByOrder[o].some(p => !same(p, revealed) && !state.isBasicTrash(p));
	});
	const save = useful.map(o => ({ order: o, ids: idsByOrder[o].filter(id => !same(id, revealed) && !state.isBasicTrash(id)),
		unlock: true, status: CARD_STATUS.CLUED }));

	if (useful.length > 0)
		return { kind: direct ? 'duplicitous value clue' : 'duplicitous blind-play', effects: save };

	const filled = ctx.list.filter(o => o !== order && priorClued.includes(o) && state.deck[o].clues.length >= 2 &&
		state.deck[o].clues.slice(0, -1).every(old => old.type !== ctx.clue.type || old.value !== ctx.clue.value));
	const tempo = filled.filter(o => {
		const id = publicIdentity(game, o);
		return id && state.isPlayable(id);
	});
	if (tempo.length > 0) {
		const chop = common.chop(state.hands[ctx.target]);
		/** @type {Effect[]} */
		const effects = tempo.map(order => ({ order, play: true }));
		if (ctx.severity === 0 && tempo.length === 1 && chop !== undefined)
			effects.push({ order: chop, status: CARD_STATUS.CM, play: false });
		return { kind: 'duplicitous tempo clue', effects };
	}

	if (state.inEndgame())
		return;
	const trash = state.isBasicTrash(ctx.focusId ?? { suitIndex: -1, rank: -1 }) ||
		ctx.ids.length > 0 && ctx.ids.every(id => state.isBasicTrash(id));
	const assisted = blind && (trash || game.lastMove === CLUE_INTERP.TRASH_FINESSE ||
		record.plan?.kind === 'unknown trash discharge');
	const hand = assisted || direct ? ctx.hand : ctx.positions[playerIndex];
	const reference = assisted ? ctx.fresh.at(-1) : order;
	const tail = hand.slice(hand.indexOf(reference) + 1).filter(o => !common.thoughts[o].saved);
	if (tail.length)
	{return { kind: assisted ? 'assisted trash chop move' : 'time travel chop move',
		effects: tail.map(order => ({ order, status: CARD_STATUS.CM })) };}

}

/**
 * @param {Game} game
 * @param {ClueContext} ctx
 */
export function outOfOrderRequest(game, ctx) {
	const { state } = game;
	const { focusId, focus, target, observer, giver, fresh, next } = ctx;
	if (game.level < LEVEL.ADVANCED_MOVES || ctx.clue.type !== CLUE.COLOUR ||
		!(focusId && state.playableAway(focusId) >= 1) || fresh.length < 2)
		return;

	if (target === next) {
		const behind = fresh.slice(1).find(order => {
			const id = visibleIdentity(game, observer, order);
			return id && id.suitIndex === focusId.suitIndex && state.playableAway(id) === 1;
		});
		const id = visibleIdentity(game, observer, behind);
		if (!id)
			return;
		const route = connectionRoute(game, id, ctx);
		const connection = route?.find(step => step.blind && step.seat !== target);
		const fix = state.allValidClues(target).find(clue => clue.type === CLUE.RANK && clue.value === id.rank &&
			state.clueTouched(ctx.hand, clue).includes(behind));
		if (connection && fix) {
			return { target, seat: giver, clue: fix, focus, order: behind, turn: state.turn_count,
				after: connection.order, due: state.turn_count + state.numPlayers };
		}
		return;
	}

	// A direct Out-of-Order Play Clue promises the entire sequence in the
	// touched hand. One playable side touch alone doesn't establish that.
	const { suitIndex, rank } = focusId;
	for (let needed = state.play_stacks[suitIndex] + 1; needed < rank; needed++) {
		if (!fresh.some(order => same(visibleIdentity(game, observer, order), { suitIndex, rank: needed })))
			return;
	}

	const earlier = fresh.filter(o => o !== focus).filter(o => {
		const id = visibleIdentity(game, observer, o);
		return id && id.suitIndex === focusId.suitIndex && state.isPlayable(id);
	});
	if (earlier.length !== 1)
		return;
	const order = earlier[0];
	if (directPlayClue(game, giver, target, order))
		return;
	const clues = state.allValidClues(target).filter(clue => clue.type === CLUE.RANK);
	const fix = clues.find(clue => state.clueTouched(ctx.hand, clue).includes(focus) &&
		!cardTouched(visibleIdentity(game, observer, order), state.variant, clue));
	if (fix)
		return { target, seat: next, clue: fix, focus, order, turn: state.turn_count, due: state.turn_count + 1 };
}

/**
 * @param {Game} game
 * @param {ClueAction} action
 */
export function outOfOrderFix(game, action) {
	const { state, common } = game;
	if (game.level < LEVEL.ADVANCED_MOVES || action.clue.type !== CLUE.RANK)
		return;
	const record = game.advanced.clues.findLast(r => r.ctx.target === action.target &&
		action.giver !== action.target && r.ctx.clue.type === CLUE.COLOUR && r.ctx.fresh.length > 1 &&
		r.turn < state.turn_count && r.turn + state.numPlayers >= state.turn_count);
	if (!record)
		return;
	const { ctx } = record;
	if (!state.hands[ctx.target].includes(ctx.focus) || !state.deck[ctx.focus].clued)
		return;

	const expected = game.advanced.fixes.find(fix => fix.turn === record.turn);
	const reveal = action.list.includes(ctx.focus);
	const pre = common.thoughts[ctx.focus];
	const contradiction = reveal ? pre.possibilities.every(id => !cardTouched(id, state.variant, action.clue)) :
		pre.possibilities.every(id => cardTouched(id, state.variant, action.clue));
	const fixesFocus = expected && action.clue.value === expected.clue.value;
	if (!fixesFocus && !contradiction)
		return;

	const current = ctx.fresh.filter(order => state.hands[action.target].includes(order));
	const focusIds = pre.possible.filter(id => cardTouched(id, state.variant, action.clue) === reveal &&
		state.playableAway(id) > 0 && state.playableAway(id) < current.length);
	if (focusIds.length !== 1)
		return;
	const focusId = focusIds[0];
	const ranks = Array.from({ length: state.playableAway(focusId) }, (_, i) => state.play_stacks[focusId.suitIndex] + i + 1);
	const assigned = new Set([ctx.focus]);
	/** @type {Effect[]} */
	const plays = [];
	for (const rank of ranks) {
		const id = { suitIndex: focusId.suitIndex, rank };
		const order = current.find(o => !assigned.has(o) &&
			cardTouched(id, state.variant, action.clue) === action.list.includes(o) &&
			common.thoughts[o].possible.has(id) &&
			(!visibleIdentity(game, state.ourPlayerIndex, o) || same(visibleIdentity(game, state.ourPlayerIndex, o), id)));
		if (order === undefined)
			return;
		assigned.add(order);
		plays.push({ order, ids: [id], play: true, unlock: true });
	}
	game.advanced = { ...game.advanced, fixes: game.advanced.fixes.filter(fix => fix.turn !== record.turn) };
	return { focus: ctx.focus, record,
		plan: { kind: 'out-of-order fix clue', steps: [], effects: [
			...plays, { order: ctx.focus, ids: [focusId], play: true, unlock: true }] } };
}

/**
 * @param {Game} game
 * @param {ClueContext} ctx
 */
export function rememberFix(game, ctx) {
	const fix = outOfOrderRequest(game, ctx);
	if (fix)
		game.advanced = { ...game.advanced, fixes: [...game.advanced.fixes.filter(f => f.turn + game.state.numPlayers >= game.state.turn_count), fix] };

}

/** @param {Game} game */
export function requiredFix(game) {
	const { state } = game;
	if (state.clue_tokens === 0)
		return;
	const fix = game.advanced.fixes.find(f =>
		f.seat === state.ourPlayerIndex && f.due === state.turn_count &&
		state.hands[f.target].includes(f.order) && state.hands[f.target].includes(f.focus) &&
		state.clueTouched(state.hands[f.target], f.clue).length > 0 &&
		(f.after === undefined || state.actionList.slice(f.turn + 1).flat().some(action =>
			action.type === 'play' && action.order === f.after)) &&
		state.isPlayable(visibleIdentity(game, f.seat, f.order) ?? { suitIndex: -1, rank: -1 }));
	if (fix)
		return { type: ACTION.RANK, target: fix.target, value: fix.clue.value };
}
