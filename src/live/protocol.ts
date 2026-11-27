import { ACTION, CLUE, END_CONDITION } from '../constants.js';
import type { Action, PerformAction } from '../basics/Action.ts';
import type { State } from '../basics/State.js';
import { hasInvertedSuit } from '../variants.js';

type Identity = { suitIndex: number, rank: number };
type RankClue = { type: 'rank', rank?: number };
type ColorClue = { type: 'color', color?: number };
export type GameEvent =
	| { type: 'draw' | 'discard' | 'misplay' | 'play' | 'cardIdentity', playerIndex: number, order: number, identity?: Identity }
	| { type: 'turn', turn: number, currentPlayerIndex?: number }
	| { type: 'clue', playerIndex: number, receiverIndex: number, orders: number[], clue?: RankClue | ColorClue, ignoreNegative?: boolean }
	| { type: 'gameOver', endCondition: string, playerIndex?: number, voters?: number[] }
	| { type: 'playerTimes' };

const endConditions = {
	normal: END_CONDITION.NORMAL, strikeout: END_CONDITION.STRIKEOUT, timeout: END_CONDITION.TIMEOUT,
	terminatedByPlayer: END_CONDITION.TERMINATED, speedrunFail: END_CONDITION.SPEEDRUN_FAIL,
	idleTimeout: END_CONDITION.IDLE_TIMEOUT, characterSoftlock: END_CONDITION.CHARACTER_SOFTLOCK,
	allOrNothingFail: END_CONDITION.ALL_OR_NOTHING_FAIL, allOrNothingSoftlock: END_CONDITION.ALL_OR_NOTHING_SOFTLOCK,
	terminatedByVote: END_CONDITION.TERMINATED_BY_VOTE
};

export function engineAction(event: GameEvent): Action | undefined {
	switch (event.type) {
		case 'turn':
			if (event.currentPlayerIndex !== undefined)
				return { type: 'turn', num: event.turn, currentPlayerIndex: event.currentPlayerIndex };
			break;
		case 'draw':
			return { type: 'draw', order: event.order, playerIndex: event.playerIndex,
				suitIndex: event.identity?.suitIndex ?? -1, rank: event.identity?.rank ?? -1 };
		case 'discard':
		case 'misplay':
		case 'play': {
			if (!event.identity)
				throw new Error(`Missing the identity of a revealed ${event.type}.`);
			const card = { order: event.order, playerIndex: event.playerIndex, ...event.identity };
			return event.type === 'play' ? { type: 'play', ...card } :
				{ type: 'discard', ...card, failed: event.type === 'misplay' };
		}
		case 'cardIdentity':
			if (event.identity)
				return { type: 'identify', order: event.order, playerIndex: event.playerIndex, identities: [event.identity] };
			break;
		case 'clue': {
			const value = event.clue?.type === 'rank' ? event.clue.rank : event.clue?.color;
			if (!Number.isInteger(value) || event.ignoreNegative)
				throw new Error('This variant hides clue information required by the convention engine.');
			return { type: 'clue', giver: event.playerIndex, target: event.receiverIndex, list: [...event.orders],
				clue: { type: event.clue.type === 'rank' ? CLUE.RANK : CLUE.COLOUR, value } };
		}
		case 'gameOver':
			return { type: 'gameOver', endCondition: endConditions[event.endCondition] ?? END_CONDITION.NORMAL,
				playerIndex: event.playerIndex ?? -1, votes: event.voters };
	}
}

export function wireAction(state: State, move: PerformAction) {
	if (!move || state.ended || state.currentPlayerIndex !== state.ourPlayerIndex)
		throw new Error('The suggested move does not belong to the active turn.');

	switch (move.type) {
		case ACTION.PLAY:
		case ACTION.DISCARD: {
			const type = move.request ?? (move.type === ACTION.PLAY ? 'play' : 'discard');
			if (!state.ourHand.includes(move.target) || (type === 'discard' && state.clue_tokens === 8 && !hasInvertedSuit(state.variant)))
				throw new Error('The suggested card action is illegal.');
			return { type, order: move.target };
		}
		case ACTION.COLOUR:
		case ACTION.RANK: {
			if (state.clue_tokens < 1 || move.target === state.ourPlayerIndex || !state.hands[move.target])
				throw new Error('The suggested clue is illegal.');
			const type = move.type === ACTION.COLOUR ? CLUE.COLOUR : CLUE.RANK;
			if (!state.allValidClues(move.target).some(clue => clue.type === type && clue.value === move.value))
				throw new Error('The suggested clue does not touch a card or is not allowed in this variant.');
			return { type: 'clue', receiverIndex: move.target,
				clue: type === CLUE.COLOUR ? { type: 'color', color: move.value } : { type: 'rank', rank: move.value } };
		}
		default:
			throw new Error('The convention engine requested an unsupported player action.');
	}
}
