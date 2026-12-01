import { duplicationRisk } from '../advanced/context.js';
import { clueContext } from '../advanced/clue-context.js';
import { classifyClue } from '../advanced/clue-signals.js';
import { CLUE } from '../../../constants.js';
import { CLUE_INTERP, LEVEL, STALL_INDICES } from '../h-constants.js';
import { cardTouched, hasInvertedSuit, isInverted, variantRegexes } from '../../../variants.js';
import { connectionRoute, followingPlayers, same } from '../advanced/table.js';
import { find_fix_clues } from './fix-clues.js';
import { evaluate_clue } from './determine-clue.js';
import { clueUncertain, determine_focus, valuable_tempo_clue } from '../hanabi-logic.js';
import { cardValue, isSaved, isTrash, visibleFind } from '../../../basics/hanabi-util.js';
import { find_clue_value } from '../action-helper.js';
import { produce } from '../../../StateProxy.js';
import * as Utils from '../../../tools/util.js';

import logger from '../../../tools/logger.js';
import { logCard, logClue, logConnection } from '../../../tools/log.js';

/**
 * @typedef {import('../../h-group.js').default} Game
 * @typedef {import('../../../types.js').Clue} Clue
 * @typedef {import('../../../types.js').FixClue} FixClue
 * @typedef {import('../../../types.js').SaveClue} SaveClue
 * @typedef {import('../../../types.js').ClueResult} ClueResult
 */

/**
 * Returns the value of a save clue, or -10 if it is not worth giving at all.
 * @param {Game} game
 * @param {Game} hypo_game
 * @param {SaveClue} save_clue
 * @param {Clue[]} all_clues
 */
export function save_clue_value(game, hypo_game, save_clue, all_clues) {
	const { common, me, state } = game;
	const { target, result, safe } = save_clue;
	const { chop_moved } = result;

	const old_chop = common.chop(state.hands[target], state);
	if (old_chop === undefined)
		return -10;
	const old_chop_card = state.deck[old_chop];

	if (chop_moved.length === 0) {
		if (isSaved(state, me, old_chop_card, old_chop, { infer: true }))
			return -10;

		// Chop can be clued later
		const visible_elsewhere = state.hands.some(hand =>
			hand.some(o => o !== old_chop && state.deck[o].matches(old_chop_card) &&
				!(save_clue.type === CLUE.RANK && save_clue.value === 2 && o === common.chop(hand))));	// Not double chop 2s

		if (visible_elsewhere)
			return -10;

		return safe ? Math.max(find_clue_value(result), state.isCritical(old_chop_card) ? 0.1 : -Infinity) : 0.01;
	}

	const saved_trash = chop_moved.filter(order => {
		const card = state.deck[order];
		return state.isBasicTrash(card) ||
			state.hands.some(hand => hand.some(o => state.deck[o].matches(card) && o !== order)) ||		// Saving a duplicated card
			chop_moved.some(o => card.matches(state.deck[o]) && order > o);		// Saving 2 of the same card
	});

	const cm_when_direct_possible = hypo_game.lastMove === CLUE_INTERP.CM_TRASH && all_clues.some(clue =>
		chop_moved.every(cm => (saved_trash.includes(cm) || cardTouched(state.deck[cm], state.variant, clue)) &&
			clue.result.bad_touch.length === 0));

	if (cm_when_direct_possible)
		return -10;

	// Chop is trash, can give clue later
	if (isTrash(state, me, old_chop_card, old_chop, { infer: true }) || chop_moved.some(o => state.deck[o].duplicateOf(old_chop_card)))
		return -10;

	// More trash cards saved than useful cards
	if (saved_trash.length > Math.min(1, chop_moved.length - saved_trash.length))
		return -10;

	const new_chop_card = state.deck[hypo_game.common.chop(hypo_game.state.hands[target])];

	// Target doesn't have trash and their new chop is more valuable than their old one (having a playable is not good enough)
	if (hypo_game.players[target].thinksTrash(hypo_game.state, target).length === 0 && (new_chop_card ? cardValue(state, me, new_chop_card) : 4) > cardValue(state, me, old_chop_card))
		return -10;

	return !safe ? 0.01 :
		find_clue_value(result)
		+ 0.1*chop_moved.reduce((acc, o) => acc + cardValue(state, hypo_game.common, state.deck[o], o), 0)
		- 0.5*saved_trash.length;
}

/**
 * @param {Game} game
 * @param {Clue} clue
 * @param {{ hypo_game: Game, result: ClueResult, interp: typeof CLUE_INTERP[keyof typeof CLUE_INTERP], save_clue: SaveClue }} res
 */
function basic_expectations(game, clue, { hypo_game, result, interp, save_clue }) {
	const { me, state } = game;
	const { target } = clue;

	switch (interp) {
		case CLUE_INTERP.PLAY: {
			// Clue depends on an uncertain connection
			if (clueUncertain(game, hypo_game, result.focus))
				return false;

			return result.playables.some(({ card }) => card.newly_clued) && result.bad_touch.length === 0;
		}
		case CLUE_INTERP.SAVE: {
			if (save_clue === undefined || save_clue.cm?.length > 0)
				return false;

			const { focus: save_focus } = save_clue.result;
			const duplicate_holders = Utils.findIndices(state.hands, hand => hand.some(o => state.deck[o].matches(state.deck[save_focus]) && o !== save_focus));

			// Not a 2 save that could be duplicated in our hand, or a save clue that is duplicated in the target's hand, or a bad save
			return !(save_clue.type === CLUE.RANK && save_clue.value === 2 && state.ourHand.some(o => me.thoughts[o].possible.has(state.deck[save_focus]))) &&
				!duplicate_holders.includes(target) &&
				!isSaved(state, me, state.deck[save_focus], save_focus, { infer: true });
		}

		default:
			return false;
	}
}

/**
 * @param {Game} game
 * @param {number} giver
 * @param {(game: Game, clue: Clue, res: { hypo_game?: Game, result?: ClueResult, interp?: typeof CLUE_INTERP[keyof typeof CLUE_INTERP], save_clue?: SaveClue }) => boolean} satisfied
 * @param {(clue: Clue) => boolean} excludeClue
 * @param {ClueFindingOptions} [opts]
 * @yields {{ clue: Clue, res: { hypo_game: Game, result: ClueResult, interp: typeof CLUE_INTERP[keyof typeof CLUE_INTERP], save_clue: SaveClue }}}
 */
export function* find_expected_clue(game, giver, satisfied, excludeClue, opts = {}) {
	const { state } = game;
	const options = { giver, hypothetical: true, noFix: true, noRecurse: true, ...opts };

	for (let target = 0; target < state.numPlayers; target++) {
		if (target === giver || target === state.ourPlayerIndex)
			continue;

		for (const clue of state.allValidClues(target)) {
			if (excludeClue(clue))
				continue;

			logger.off();
			const res = get_clue_interp(game, clue, giver, options);
			logger.on();

			if (res !== undefined && (basic_expectations(game, clue, res) || satisfied(game, clue, res)))
				yield { clue, res };
		}
	}
}

/**
 * An ordinary clue can look like an advanced signal to someone
 * who cannot see their own finesse position.
 * @param {Game} game
 * @param {import('../../../basics/Action.ts').ClueAction} action
 */
function risksBlindMisplay(game, action) {
	const { state } = game;
	for (const seat of followingPlayers(state, action.giver)) {
		const plan = classifyClue(game, clueContext(game, action, seat));
		const stepIndex = plan?.steps.findIndex(step => step.seat === seat && !step.discard) ?? -1;
		if (stepIndex === -1)
			continue;
		const stacks = state.play_stacks.slice();
		for (const step of plan.steps.slice(0, stepIndex + 1)) {
			const card = state.deck[step.order]?.identity();
			if (card === undefined || step.discard)
				continue;
			if ((step.id && !same(step.id, card)) || (step.immediate && stacks[card.suitIndex] + 1 !== card.rank) ||
				(step.request !== undefined && (step.request === 'discard') !== isInverted(state.variant, card))) {
				logger.info(`rejecting ${logClue({ ...action.clue, target: action.target })}, may cause an unsafe ${plan.kind}`);
				return true;
			}
			if (stacks[card.suitIndex] + 1 === card.rank)
				stacks[card.suitIndex]++;
		}
	}
	return false;
}

/**
 * Check a proposed blind play in the target's own hand. Missing sight of
 * that hand can change both the identity and the slot selected.
 * @param {Game} game
 * @param {Game} hypo_game
 * @param {import('../../../basics/Action.ts').ClueAction} action
 * @param {number} focus
 */
function risksSelfFinesse(game, hypo_game, action, focus) {
	const { state } = game;
	const { target, clue } = action;
	const delayedSelfFinesse = hypo_game.common.waiting_connections.some(connection =>
		connection.turn === state.turn_count && connection.focus === focus && !connection.symmetric &&
		connection.connections.some((step, index) => step.type === 'finesse' && step.reacting === target &&
			connection.connections.slice(0, index).some(earlier => earlier.reacting !== target)));
	if (clue.type !== CLUE.RANK || !delayedSelfFinesse)
		return false;

	const view = game.shallowCopy();
	view.state = produce(state, draft => {
		draft.ourPlayerIndex = target;
		for (const order of state.hands[target]) {
			draft.deck[order].suitIndex = -1;
			draft.deck[order].rank = -1;
		}
	});

	const read = view.simulate_clue({ ...action, noRecurse: true });
	const readyBefore = view.me.thinksPlayables(view.state, target);
	const badPlay = read.me.thinksPlayables(read.state, target).find(order =>
		!readyBefore.includes(order) && !state.isPlayable(state.deck[order]));
	if (badPlay !== undefined || !read.me.thoughts[focus].inferred.has(state.deck[focus])) {
		logger.info(`rejecting ${logClue({ ...clue, target })}, target reads an unsafe self-finesse`);
		return true;
	}
	return false;
}

/**
 * @param {Game} game
 * @param {Clue} clue
 * @param {number} giver
 * @param {ClueFindingOptions} options
 */
export function get_clue_interp(game, clue, giver, options) {
	const { common, me, state } = game;
	const { target } = clue;
	const { hypothetical = giver !== state.ourPlayerIndex, noRecurse = false, stall = false } = options;

	const hand = state.hands[target];
	const giver_player = game.players[giver];

	const list = state.clueTouched(hand, clue);
	const { focus, chop } = determine_focus(game, hand, common, list, giver, target, clue);
	const focused_card = state.deck[focus];

	const in_finesse = common.waiting_connections.find(w_conn => {
		const { focus: wc_focus, inference } = w_conn;
		const matches = giver_player.thoughts[wc_focus].matches(inference, { assume: true });

		return matches && focused_card.playedBefore(inference, { equal: true });
	});

	// Do not focus cards that are part of a finesse (endgame is ok)
	if (!state.inEndgame() && (giver_player.thoughts[focus].blind_playing || in_finesse !== undefined)) {
		logger.info('skipping clue', logClue(clue), 'in finesse', in_finesse?.connections.map(logConnection).join(' -> '));
		return;
	}

	// Do not expect others to clue cards that could be clued in our hand (unless we're determining if there's a non-stall clue to give)
	if (!stall && (hypothetical && giver !== state.ourPlayerIndex) && state.ourHand.some(o => ((card = game.me.thoughts[o]) => card.touched && card.inferred.has(focused_card))()))
		return;

	// Do not focus cards that we are linked for (endgame is ok)
	if (!state.inEndgame() && giver === state.ourPlayerIndex && me.links.some(link => link.identities.some(i => state.deck[focus].matches(i)))) {
		logger.info('skipping clue', logClue(clue), 'linked');
		return;
	}

	// Simulate clue from receiver's POV to see if they have the right interpretation
	const action =  /** @type {const} */ ({ type: 'clue', giver, target, list, clue, hypothetical, noRecurse });
	if (game.level >= LEVEL.DOUBLE_BLUFFS && list.length > 0) {
		const signal = classifyClue(game, clueContext(game, action));
		if (signal?.steps.length > 0)
			return; // Advanced actions have their own multi-turn validation.
		if (giver === state.ourPlayerIndex && !hypothetical && !noRecurse && risksBlindMisplay(game, action))
			return;
	}
	const { hypo_game, result } = evaluate_clue(game, action);

	// Clue had incorrect interpretation
	if (hypo_game === undefined)
		return;

	if (giver === state.ourPlayerIndex && !hypothetical && !noRecurse &&
		risksSelfFinesse(game, hypo_game, action, focus))
		return;

	const interpret = hypo_game.common.thoughts[focus].inferred;
	const { elim, new_touched, bad_touch, cm_dupe, trash, avoidable_dupe, finesses, playables, chop_moved, discard, safe, interp } = result;
	if (hasInvertedSuit(state.variant) && interp === CLUE_INTERP.PLAY && focused_card.identity() &&
		!state.isPlayable(focused_card) && !state.isBasicTrash(focused_card) &&
		!connectionRoute(game, focused_card, { giver, target, list, observer: giver, visibleOnly: true }))
		return;
	if (clue.type === CLUE.RANK) {
		const fresh = list.filter(order => !state.deck[order].clued);
		const orangeTouch = fresh.some(order => isInverted(state.variant, state.deck[order]));
		// The default off-colour reading of these clues would leave a land mine.
		if (orangeTouch && (interp === CLUE_INTERP.CM_TRASH || interp === CLUE_INTERP.PLAY &&
			fresh.some(order => order !== focus && isInverted(state.variant, state.deck[order]))))
			return;
		if (clue.value === 1 && state.includesVariant(variantRegexes.pinkish) &&
			fresh.some(order => state.deck[order].rank !== 1 && state.deck[order].rank !== -1))
			return;
	}

	// Do not break pink promise
	if (clue.type === CLUE.RANK && state.deck[focus].rank !== clue.value && interp !== CLUE_INTERP.POSITIONAL)
		return;

	const result_log = {
		clue: logClue(clue),
		bad_touch,
		cm_dupe,
		trash,
		avoidable_dupe,
		interpret: interpret?.map(logCard),
		elim,
		new_touched: new_touched.length,
		finesses: finesses.length,
		playables: playables.map(({ playerIndex, card }) => `${logCard(state.deck[card.order])} (${state.playerNames[playerIndex]})`),
		chop_moved: chop_moved.map(o => `${logCard(state.deck[o])} ${o}`),
		discard: discard ? logCard(state.deck[discard]) : undefined,
		focus,
		interp,
		safe
	};
	logger.info('result,', JSON.stringify(result_log), find_clue_value(result));

	let save_clue, new_interp;

	switch (interp) {
		case CLUE_INTERP.CM_5: {
			const chopIndex = game.common.chopIndex(hand, state);
			const oldest_5 = hand.findLast((o, i) => ((card = hypo_game.state.deck[o]) =>
				i <= chopIndex && card.newly_clued && card.clues.some(clue => clue.type === CLUE.RANK && clue.value === 5))());

			if (oldest_5 === undefined || state.deck[oldest_5].identity() !== undefined && state.deck[oldest_5].rank !== 5) {
				logger.warn('illegal 5cm!');
				return;
			}

			save_clue = Object.assign(clue, { game: hypo_game, result, playable: playables.length > 0, cm: chop_moved, safe });
			break;
		}
		case CLUE_INTERP.CM_TRASH:
			save_clue = Object.assign(clue, { game: hypo_game, result, playable: playables.length > 0, cm: chop_moved, safe });
			break;
		case CLUE_INTERP.SAVE:
			if (chop && focused_card.rank === 2) {
				const copies = visibleFind(state, giver_player, focused_card);
				const chops = state.hands.map(hand => common.chop(hand, state));

				if (game.level >= LEVEL.CONTEXT && giver === state.ourPlayerIndex && target !== state.nextPlayerIndex(giver)) {
					const risk = duplicationRisk(game, giver, focused_card);
					for (let seat = state.nextPlayerIndex(giver); seat !== target; seat = state.nextPlayerIndex(seat)) {
						if (duplicationRisk(game, seat, focused_card) < risk && state.clue_tokens > 1)
							return;
					}
				}
				if (copies.some(o => !chops.includes(o) && !state.deck[o].newly_clued)) {
					logger.warn('illegal 2 save!');
					return;
				}
			}

			if (chop && hand.some(o => o < focus && common.thoughts[o].blind_playing)) {
				logger.warn('giving a save to a card in front of a finessed card!');
				return;
			}

			save_clue = Object.assign(clue, { game: hypo_game, result, playable: playables.length > 0, cm: chop_moved, safe });
			break;

		case CLUE_INTERP.CM_TEMPO: {
			const { tempo } = valuable_tempo_clue(game, clue, playables, focus);

			if (!safe) {
				logger.highlight('yellow', 'unsafe!');
				return;
			}

			if (!tempo) {
				logger.info('not tempo clue (fill-in?)');
				new_interp = CLUE_INTERP.STALL_FILLIN;
			}
			break;
		}
		case CLUE_INTERP.PLAY:
			if (bad_touch.length === new_touched.length && bad_touch.length > 0) {
				logger.warn('all newly clued cards are bad touched!', new_touched.map(c => c.order));
				return;
			}

			if (!safe) {
				logger.highlight('yellow', 'unsafe!');
				return;
			}

			if (finesses.some(f => list.some(o => f.card.order !== o && state.deck[f.card.order].matches(state.deck[o])))) {
				logger.warn('looks like out-of-order play clue, not giving');
				return;
			}
			if (game.level >= LEVEL.FIVE_TECH && new_touched.some(card => card.order !== focus && state.deck[card.order].playedBefore(focused_card)) &&
				hypo_game.common.waiting_connections.some(connection => !connection.symmetric && connection.focus === focus &&
					connection.turn === state.turn_count && connection.connections[0]?.bluff)) {
				logger.info('bluff would rely on a newly touched predecessor');
				return;
			}

			if (chop_moved.length > 0 && !chop_moved.some(o => !state.isBasicTrash(state.deck[o]))) {
				logger.warn('did not chop move any valuable cards');
				return;
			}

			if (playables.length === 0) {
				logger.warn('play clue with no playables!');
				new_interp = new_touched.length > 0 || elim > 0 ? CLUE_INTERP.STALL_FILLIN : CLUE_INTERP.STALL_BURN;
			}

			// if (game.level < LEVEL.CONTEXT || avoidable_dupe == 0)
			break;
		case CLUE_INTERP.POSITIONAL: {
			if (!safe) {
				logger.highlight('yellow', 'unsafe!');
				return;
			}

			if (playables.length === 0) {
				const { suitIndex, rank } = state.deck[result.focus];

				if (rank > hypo_game.me.hypo_stacks[suitIndex]) {
					logger.warn('invalid positional clue (focus is not playable!)');
					return;
				}

				logger.warn('positional with no playables!');
				new_interp = CLUE_INTERP.STALL_BURN;
			}
			break;
		}
	}

	const new_result = { ...result, interp: new_interp };

	return { hypo_game, chop, safe, result, interp: new_interp ?? interp, new_clue: { ...clue, result: new_result }, save_clue };
}

/**
 * Finds all clues for the given state that can be given by a particular player (defaults to us).
 * Play and fix clues are 2D arrays as each player can potentially receive multiple play/fix clues.
 * Each player has only one save clue.
 * 
 * @param {Game} game
 * @param {ClueFindingOptions} options
 * 
 * @typedef ClueFindingOptions
 * @property {number} [giver]
 * @property {boolean} [hypothetical]
 * @property {boolean} [noFix]
 * @property {boolean} [noRecurse]
 * @property {boolean} [stall]
 */
export function find_clues(game, options = {}) {
	const { common, me, state } = game;
	const { giver = state.ourPlayerIndex, noFix = false } = options;

	logger.highlight('whiteb', `------- FINDING CLUES ${giver !== state.ourPlayerIndex ? `(${state.playerNames[giver]}) ` : ''}-------`);

	let play_clues = /** @type Clue[][] */ 		([]);
	let save_clues = /** @type SaveClue[] */ 	([]);
	let stall_clues = /** @type Clue[][] */ 	([[], [], [], [], [], [], []]);

	logger.debug('play/hypo/max stacks in clue finder:', state.play_stacks, game.players[giver].hypo_stacks, state.max_ranks);

	const hypo_games = /** @type {Record<string, Game>} */ ({});

	// Find all valid clues
	for (let target = 0; target < state.numPlayers; target++) {
		play_clues[target] = [];

		/** @type {(SaveClue & {game: Game})[]} */
		const saves = [];

		// Ignore the giver's hand
		if (target === giver)
			continue;

		for (const clue of state.allValidClues(target)) {
			const res = get_clue_interp(game, clue, giver, options);

			if (res === undefined)
				continue;

			const { hypo_game, interp, new_clue, save_clue } = res;
			hypo_games[logClue(clue)] = hypo_game;

			logger.info(interp, logClue(clue));

			switch (interp) {
				case CLUE_INTERP.SAVE:
				case CLUE_INTERP.CM_5:
				case CLUE_INTERP.CM_TRASH:
					saves.push(save_clue);
					break;

				case CLUE_INTERP.STALL_5:
				case CLUE_INTERP.CM_TEMPO:
				case CLUE_INTERP.STALL_TEMPO:
				case CLUE_INTERP.STALL_FILLIN:
				case CLUE_INTERP.STALL_LOCKED:
				case CLUE_INTERP.STALL_8CLUES:
				case CLUE_INTERP.STALL_BURN:
					stall_clues[STALL_INDICES[interp]].push(new_clue);
					break;

				case CLUE_INTERP.PLAY:
				case CLUE_INTERP.DISTRIBUTION:
				case CLUE_INTERP.POSITIONAL:
					play_clues[target].push(new_clue);
					break;

				case CLUE_INTERP.NONE:
					stall_clues[STALL_INDICES[CLUE_INTERP.STALL_BURN]].push(new_clue);
					break;
			}
		}

		save_clues[target] = Utils.maxOn(saves, (save_clue) => {
			const value = save_clue_value(game, save_clue.game, save_clue, [...saves, ...play_clues[target]]);

			logger.debug('save clue', logClue(save_clue), 'has value', value);
			return value;
		}, -9);
	}

	// Make sure we clue the closest 5 to chop.
	if (giver === state.ourPlayerIndex && game.level >= LEVEL.STALLING && stall_clues[STALL_INDICES[CLUE_INTERP.STALL_5]].length > 1) {
		const dists = stall_clues[STALL_INDICES[CLUE_INTERP.STALL_5]].map(clue => {
			const hand = state.hands[clue.target];
			const chopIndex = common.chopIndex(hand, state);
			const touched = state.clueTouched(hand, clue);
			const oldest_5 = hand.findLast((o, i) => i < chopIndex && touched.includes(o) && !state.deck[o].clued);

			return oldest_5 === undefined ? Infinity : common.chopDistance(hand, oldest_5, state);
		});

		const closest_5_dist = Math.min(...dists);
		const closest_5_stalls = stall_clues[STALL_INDICES[CLUE_INTERP.STALL_5]].filter((_, i) => dists[i] === closest_5_dist);

		stall_clues[STALL_INDICES[CLUE_INTERP.STALL_5]] = closest_5_stalls;

		logger.highlight('green', `closest 5 to chop is ${closest_5_dist}-away, keeping ${closest_5_stalls.map(logClue)}`);
	}

	const all_clues = [...save_clues.filter(c => c !== undefined), ...play_clues.flat(), ...stall_clues.flat()];

	if (all_clues.length > 0) {
		const remainders = new Map();
		let best_remainder = Infinity;

		for (const clue of all_clues) {
			const discard = clue?.result?.discard;

			// value was previously computed using player: hypo_games[logClue(clue)], but this made b4 a worse discard after cluing b1
			// that doesn't make sense, so instead use card value before the clue
			const value = discard ? cardValue(state, me, state.deck[discard], discard) : 0;
			remainders.set(logClue(clue), value);

			if (value < best_remainder)
				best_remainder = value;
		}

		/**
		 * @template {Clue} T
		 * @param {T} clue
		 * @returns {T}
		 */
		const update_remainder = (clue) => {
			if (clue === undefined)
				return clue;

			return { ...clue, result: { ...clue.result, remainder: remainders.get(logClue(clue)) - best_remainder }};
		};

		play_clues = play_clues.map(clues => clues.map(update_remainder));
		save_clues = save_clues.map(update_remainder);
		stall_clues = stall_clues.map(clues => clues.map(update_remainder));
	}

	/** @type {FixClue[][]} */
	const fix_clues = noFix ? Utils.range(0, state.numPlayers).map(_ => []) : find_fix_clues(game, play_clues, save_clues);

	if (play_clues.some(clues => clues.length > 0))
		logger.info('found play clues', play_clues.flatMap(clues => clues.map(logClue)));

	if (save_clues.some(clue => clue !== undefined))
		logger.info('found save clues', save_clues.filter(clue => clue !== undefined).map(logClue));

	if (fix_clues.some(clues => clues.length > 0))
		logger.info('found fix clues', fix_clues.flatMap(clues => clues.map(clue => logClue(clue) + (clue.trash ? ' (trash)' : ''))));

	if (stall_clues.some(clues => clues.length > 0))
		logger.info('found stall clues', stall_clues.map(clues => clues.map(logClue)));

	return { play_clues, save_clues, fix_clues, stall_clues };
}
