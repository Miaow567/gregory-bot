import { ACTION, END_CONDITION } from '../constants.js';
import { engineAction } from '../live/protocol.ts';
import { performToAction } from './util.js';

/** @typedef {import('../types.js').Identity} Identity */
/** @typedef {import('../basics/Action.ts').PerformAction} PerformAction */
/** @typedef {Extract<import('../live/protocol.ts').GameEvent, {type: 'gameOver'}>} GameOver */
/** @typedef {NonNullable<Extract<import('../live/protocol.ts').GameEvent, {type: 'clue'}>['clue']>} WireClue */
/**
 * @typedef {PerformAction | {type: 'play' | 'discard', order: number} |
 * {type: 'clue', receiverIndex: number, clue: WireClue} | GameOver} ReplayAction
 */

/**
 * Rebuilds a seat's view from a Hanab Live export or a self-play recording.
 * A prefix includes exactly the specified number of completed player actions.
 * @template {import('../basics/Game.js').Game} T
 * @param {T} game
 * @param {Identity[]} deck
 * @param {ReplayAction[]} actions
 * @param {number} [turns]
 * @returns {T}
 */
export function replayHistory(game, deck, actions, turns) {
	const { numPlayers, handSize, ourPlayerIndex } = game.state;
	if (!Array.isArray(deck) || deck.length < numPlayers * handSize || !Array.isArray(actions))
		throw new Error('The replay needs a complete opening deal and a list of actions.');
	if (turns !== undefined && (!Number.isInteger(turns) || turns < 0 || turns > actions.length))
		throw new Error(`Invalid replay prefix: ${turns}.`);

	let nextDraw = 0;
	let currentPlayerIndex = 0;
	let turn = 0;
	let recordedEnd = false;

	game.catchup = true;
	/** @param {number} playerIndex */
	const draw = playerIndex => {
		const card = playerIndex === ourPlayerIndex ? { suitIndex: -1, rank: -1 } : deck[nextDraw];
		game = game.handle_action({ type: 'draw', playerIndex, order: nextDraw++, ...card });
	};
	for (let playerIndex = 0; playerIndex < numPlayers; playerIndex++) {
		for (let slot = 0; slot < handSize; slot++)
			draw(playerIndex);
	}
	game = game.handle_action({ type: 'turn', num: 0, currentPlayerIndex });

	for (const recorded of actions) {
		if (turn === turns)
			break;
		if (recorded.type === 'gameOver') {
			game = game.handle_action(engineAction(recorded));
			recordedEnd = true;
			break;
		}
		if (game.state.strikes === 3 || game.state.ended || game.state.score === game.state.variant.suits.length * 5)
			break;
		const action = performToAction(game.state, replayMove(recorded), currentPlayerIndex, deck);
		if (!action)
			throw new Error(`Unsupported replay action on turn ${turn + 1}.`);
		game = game.handle_action(action);
		if (action.type === 'gameOver') {
			recordedEnd = true;
			break;
		}

		turn++;
		if (game.state.strikes === 3 || game.state.score === game.state.variant.suits.length * 5)
			continue;
		if ((action.type === 'play' || action.type === 'discard') && nextDraw < deck.length)
			draw(currentPlayerIndex);

		currentPlayerIndex = game.state.nextPlayerIndex(currentPlayerIndex);
		game = game.handle_action({ type: 'turn', num: turn, currentPlayerIndex });
	}

	if (turns === undefined && !recordedEnd) {
		const endCondition = game.state.strikes === 3 ? END_CONDITION.STRIKEOUT : END_CONDITION.NORMAL;
		game = game.handle_action({ type: 'gameOver', playerIndex: currentPlayerIndex, endCondition });
	}
	game.catchup = false;
	return game;
}

/**
 * Exports record the logical card action, including in inverted variants.
 * @param {Exclude<ReplayAction, GameOver>} action
 * @returns {PerformAction}
 */
function replayMove(action) {
	if (action.type === 'play' || action.type === 'discard')
		return { type: action.type === 'play' ? ACTION.PLAY : ACTION.DISCARD, target: action.order };
	if (action.type === 'clue') {
		const rank = action.clue.type === 'rank';
		return { type: rank ? ACTION.RANK : ACTION.COLOUR, target: action.receiverIndex,
			value: action.clue.type === 'rank' ? action.clue.rank : action.clue.color };
	}
	return /** @type {PerformAction} */ (action);
}
