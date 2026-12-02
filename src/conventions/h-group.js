import { ActualCard } from '../basics/Card.js';
import { ACTION } from '../constants.js';
import { HGroup_Player } from './h-player.js';
import { Game } from '../basics/Game.js';
import { State } from '../basics/State.js';
import { CARD_STATUS } from '../basics/Card.js';
import { interpret_clue } from './h-group/clue-interpretation/interpret-clue.js';
import { interpret_discard } from './h-group/interpret-discard.js';
import { interpret_play } from './h-group/interpret-play.js';
import { take_action } from './h-group/take-action.js';
import { update_turn } from './h-group/update-turn.js';

import * as Utils from '../tools/util.js';
import { CLUE_INTERP, LEVEL } from './h-group/h-constants.js';
import { interpretAdvancedClue, resolveClueSignals, requiredClueAction, findAdvancedClue } from './h-group/advanced/signals.js';
import { noteDiscard, noteDoubleDiscard, rememberDoubleDiscardRisk, refreshElimination, eliminationPlay } from './h-group/advanced/elimination.js';
import { interpretAdvancedDiscard, resolveDiscardSignals, requiredDiscardSignal, chooseSpecialDiscard } from './h-group/advanced/discards.js';
import { receivePriority, resolvePriority, requiredPriorityAction, choosePriorityPlay } from './h-group/advanced/priority.js';
import { annotateHands, appendReview, reviewMove } from './h-group/review-notes.js';
import { requiredFix } from './h-group/advanced/dupes-and-fixes.js';
import { orangeRequest } from './h-group/variants/orange.js';
import { determine_playable_card } from './h-group/action-helper.js';

/**
 * @typedef {{
 * clues: import('./h-group/advanced/signals.js').Record[],
 * confirmedEjections: {turn: number, action: ClueAction, focus: number, plan: import('./h-group/advanced/clue-signals.js').Plan}[],
 * elimination: import('./h-group/advanced/elimination.js').Note[],
 * followups: {order: number, ids?: import('../types.js').Identity[], kind: string, seat: number, turn: number}[],
 * priority: import('./h-group/advanced/priority.js').Priority[],
 * discards: import('./h-group/advanced/discards.js').DiscardSignal[],
 * fixes: ReturnType<typeof import('./h-group/advanced/dupes-and-fixes.js').outOfOrderRequest>[],
 * screamed: {seat: number, turn: number}[],
 * earlyDiscard?: {seat: number, turn: number, hands: number[][]},
 * priorDiscardRisk?: {seat: number, order: number, id: import('../types.js').Identity}
  }} AdvancedState */

/**
 * @typedef {import('../variants.js').Variant} Variant
 * @typedef {import('../types-live.js').TableOptions} TableOptions
 * @typedef {typeof import('./h-group/h-constants.js').CLUE_INTERP} CLUE_INTERP
 * @typedef {typeof import('./h-group/h-constants.js').PLAY_INTERP} PLAY_INTERP
 * @typedef {typeof import('./h-group/h-constants.js').DISCARD_INTERP} DISCARD_INTERP
 * @typedef {CLUE_INTERP[keyof CLUE_INTERP] | PLAY_INTERP[keyof PLAY_INTERP] | DISCARD_INTERP[keyof DISCARD_INTERP]} INTERP
 * @typedef {import('../basics/Action.ts').ClueAction} ClueAction
 * @typedef {import('../basics/Action.ts').DiscardAction} DiscardAction
 * @typedef {import('../basics/Action.ts').TurnAction} TurnAction
 * @typedef {import('../basics/Action.ts').PlayAction} PlayAction
 */

export default class HGroup extends Game {
	convention_name = 'HGroup';

	/**
	 * @param {ClueAction} action
	 * @returns {this}
	 */
	interpret_clue(action) {
		const review = this.copyDepth === 0 ? reviewMove(this, action) : [];
		this.resolveAdvancedSignals(action);
		const game = /** @type {this} */ (interpretAdvancedClue(this, action) ?? interpret_clue(this, action));
		if (game.level >= LEVEL.CONTEXT)
			refreshElimination(game);
		game.notes = appendReview(game, game.notes, review, game.state.turn_count);
		return game;
	}

	/** @param {DiscardAction} action */
	interpret_discard(action) {
		const review = this.copyDepth === 0 ? reviewMove(this, action) : [];
		this.resolveAdvancedSignals(action);
		if (this.level >= LEVEL.CONTEXT) {
			noteDiscard(this, action);
			noteDoubleDiscard(this, action);
			rememberDoubleDiscardRisk(this, action);
		}
		const game = interpretAdvancedDiscard(this, action) ?? interpret_discard(this, action);
		if (game.level >= LEVEL.CONTEXT)
			refreshElimination(game);
		game.notes = appendReview(game, game.notes, review, game.state.turn_count);
		return game;
	}

	/** @param {PlayAction} action */
	interpret_play(action) {
		const review = this.copyDepth === 0 ? reviewMove(this, action) : [];
		this.resolveAdvancedSignals(action);
		receivePriority(this, action);
		const game = interpret_play(this, action);
		if (game.level >= LEVEL.CONTEXT)
			refreshElimination(game);
		game.notes = appendReview(game, game.notes, review, game.state.turn_count);
		return game;
	}

	/** @returns {Promise<import('../basics/Action.ts').PerformAction>} */
	async take_action() {
		const waiting = determine_playable_card(this, this.me.thinksPlayables(this.state, this.state.ourPlayerIndex))[0];
		const hasFinesse = waiting.length > 0;
		const required = requiredClueAction(this) ?? requiredDiscardSignal(this);
		if (required && (!hasFinesse || required.type === ACTION.PLAY))
			return orangeRequest(this, required);

		const fix = requiredFix(this);
		const next = this.state.nextPlayerIndex(this.state.ourPlayerIndex);
		const urgentFix = fix?.target === next && waiting.every(order => this.common.thoughts[order].status === CARD_STATUS.FINESSED);
		const other = hasFinesse ? (urgentFix ? fix : undefined) : requiredPriorityAction(this) ?? fix ?? eliminationPlay(this);
		if (other)
			return orangeRequest(this, other);

		const normal = await take_action(this);
		const decision = choosePriorityPlay(this, normal, hasFinesse) ?? (hasFinesse ? undefined :
			findAdvancedClue(this, normal) ?? chooseSpecialDiscard(this, normal)) ?? normal;
		return orangeRequest(this, decision);
	}

	/** @param {ClueAction | PlayAction | DiscardAction} action */
	resolveAdvancedSignals(action) {
		if (this.level >= LEVEL.DOUBLE_BLUFFS)
			resolveClueSignals(this, action);
		if (this.level >= LEVEL.IGNITION)
			resolveDiscardSignals(this, action);
		if (this.level >= LEVEL.PRIORITY)
			resolvePriority(this, action);
	}

	/** @type {AdvancedState} */
	advanced = { clues: [], confirmedEjections: [], followups: [], elimination: [], priority: [], discards: [], fixes: [], screamed: [] };

	/** @type {number[]} */
	fiveStallTurns = [];

	updateNotes() {
		if (this.copyDepth > 0)
			return this.notes;
		const notes = super.updateNotes();
		return this.state.options.speedrun ? notes : annotateHands(this, notes);
	}

	/** @param {TurnAction} action */
	update_turn(action) {
		return update_turn(this, action);
	}

	level = 1;

	/** @type {{turn: number, move: INTERP}[]} */
	moveHistory;

	/**
	 * Identities of cards we are finessing while we are waiting to play into a finesse/
	 * @type {ActualCard[][]}
	 */
	finesses_while_finessed;

	stalled_5 = false;

	/**
	 * @param {State} state
	 * @param {boolean} in_progress
	 * @param {{ state: State, players: HGroup_Player[], common: HGroup_Player }} base
	 * @param {number} [level] 	The convention level (defaults to 1).
	 */
	constructor(state, in_progress, base = undefined, level = 1) {
		super(state, in_progress);

		this.players = base?.players.map(p => p.clone()) ?? this.players.map(p =>
			new HGroup_Player(p.playerIndex, p.all_possible, p.all_inferred, p.hypo_stacks, p.hypo_plays, p.hypo_map, p.thoughts, p.links, p.play_links, p.unknown_plays, p.waiting_connections, p.elims));

		const c = this.common;
		this.common = base?.common.clone() ?? new HGroup_Player(c.playerIndex, c.all_possible, c.all_inferred, c.hypo_stacks, c.hypo_plays, c.hypo_map, c.thoughts, c.links, c.play_links, c.unknown_plays, c.waiting_connections, c.elims);

		this.finesses_while_finessed = Array.from({ length: state.numPlayers }, _ => []);

		this.level = level;
		this.moveHistory = [];

		this.base = { state: state.minimalCopy(), players: this.players.map(p => p.clone()), common: this.common.clone() };
	}

	/** @param {HGroup} json */
	static fromJSON(json) {
		const res = new HGroup(State.fromJSON(json.state), json.in_progress);

		for (const property of Object.getOwnPropertyNames(res)) {
			if (typeof res[property] === 'function')
				continue;

			switch (property) {
				case 'state':
				case 'advanced':
					continue;

				case 'players':
					res.players = json.players.map(HGroup_Player.fromJSON);
					break;

				case 'common':
					res.common = HGroup_Player.fromJSON(json.common);
					break;

				default:
					res[property] = Utils.objClone(json[property]);
					break;
			}
		}

		res.level = json.level;
		res.advanced = { ...res.advanced, ...json.advanced };
		res.moveHistory = json.moveHistory.slice();
		res.finesses_while_finessed = json.finesses_while_finessed.map(arr => arr.map(ActualCard.fromJSON));
		res.stalled_5 = json.stalled_5;
		return res;
	}

	get me() {
		return this.players[this.state.ourPlayerIndex];
	}

	get lastMove() {
		return this.moveHistory.at(-1)?.move ?? CLUE_INTERP.NONE;
	}

	get settings() {
		return {
			convention: this.convention_name,
			level: this.level
		};
	}

	/** @param {boolean} forRewind */
	createBlank(forRewind = false) {
		const blank = super.createBlank();
		blank.level = this.level;
		if (forRewind)
			blank.advanced.confirmedEjections = this.advanced.confirmedEjections;
		if (forRewind && this.level >= LEVEL.FIVE_TECH) {
			blank.fiveStallTurns = [...new Set([...this.fiveStallTurns,
				...this.moveHistory.filter(move => move.move === CLUE_INTERP.STALL_5).map(move => move.turn)])];
		}
		return blank;
	}

	shallowCopy() {
		const newGame = super.shallowCopy();
		newGame.level = this.level;
		newGame.moveHistory = this.moveHistory;
		newGame.finesses_while_finessed = this.finesses_while_finessed;
		newGame.stalled_5 = this.stalled_5;
		newGame.advanced = this.advanced;
		newGame.fiveStallTurns = this.fiveStallTurns;
		return newGame;
	}

	minimalCopy() {
		const newGame = super.minimalCopy();
		newGame.level = this.level;
		newGame.moveHistory = Utils.objClone(this.moveHistory);
		newGame.finesses_while_finessed = Utils.objClone(this.finesses_while_finessed);
		newGame.stalled_5 = this.stalled_5;
		newGame.advanced = this.advanced;
		newGame.fiveStallTurns = this.fiveStallTurns;
		newGame.copyDepth = this.copyDepth + 1;
		return newGame;
	}

	/** @param {INTERP} interp */
	interpretMove(interp) {
		this.moveHistory.push({ turn: this.state.turn_count, move: interp });
	}
}
