import { CARD_STATUS, Card } from '../basics/Card.js';
import { IdentitySet } from '../basics/IdentitySet.js';
import { Player } from '../basics/Player.js';
import { cardValue } from '../basics/hanabi-util.js';
import { CLUE } from '../constants.js';
import { cardTouched, hasInvertedSuit, isInverted, variantRegexes } from '../variants.js';
import { older_queued_finesse } from './h-group/hanabi-logic.js';

import * as Utils from '../tools/util.js';

/**
 * @typedef {import('./h-group.js').default} Game
 * @typedef {import('../basics/State.js').State} State
 * @typedef {import('../types.js').Identity} Identity
 * @typedef {import('../variants.js').Variant} Variant
 */

export class HGroup_Player extends Player {
	/** @param {HGroup_Player} json */
	static fromJSON(json) {
		return new HGroup_Player(json.playerIndex,
			IdentitySet.fromJSON(json.all_possible),
			IdentitySet.fromJSON(json.all_inferred),
			json.hypo_stacks.slice(),
			new Set(json.hypo_plays),
			Utils.objClone(json.hypo_map),
			json.thoughts.map(Card.fromJSON.bind(Card)),
			json.links.map(Utils.objClone),
			json.play_links.map(Utils.objClone),
			new Set(json.unknown_plays),
			Utils.objClone(json.waiting_connections),
			new Map(json.elims));
	}
	/**
	 * Returns the index (0-indexed) of the chop card, or -1 if the hand doesn't have a chop.
	 * @param {number[]} hand
	 * @param {State} [clueState] Use only established protection when reading a clue.
	 */
	chopIndex(hand, clueState) {
		for (let i = hand.length - 1; i >= 0; i--) {
			const { status, provisional_chop_move } = this.thoughts[hand[i]];
			if (status === undefined)
				return i;
			if (clueState === undefined || status !== CARD_STATUS.CM || provisional_chop_move === undefined)
				continue;

			const source = this.thoughts[provisional_chop_move];
			const knownTrash = clueState.hands.some(hand => hand.includes(provisional_chop_move)) &&
				source.possible.length > 0 && source.possible.every(id => clueState.isBasicTrash(id));
			if (!knownTrash)
				return i;
		}
		return -1;
	}

	/**
	 * Returns the chop card, or undefined if the hand doesn't have a chop.
	 * @param {number[]} hand
	 * @param {State} [clueState] Use only established protection when reading a clue.
	 */
	chop(hand, clueState) {
		return hand[this.chopIndex(hand, clueState)];
	}

	/**
	 * Returns the value of the chop card, 4 if the hand is locked, and 0 if no chop but loaded.
	 * @param {State} state
	 * @param {number} playerIndex
	 * @param {{no_chop?: number}} options
	 */
	chopValue(state, playerIndex, options = {}) {
		const hand = state.hands[playerIndex];
		const chop = this.chop(hand);

		return chop !== undefined ? cardValue(state, this, state.deck[chop], chop) :
			(options.no_chop !== undefined ? options.no_chop :
			(this.thinksLoaded(state, playerIndex) ? 0 : 4));
	}

	/**
	 * Returns the distance that a card is left of chop, ignoring previously-clued cards.
	 * @param {number[]} hand
	 * @param {number} order
	 * @param {State} [clueState]
	 */
	chopDistance(hand, order, clueState) {
		const chop = this.chop(hand, clueState);

		let dist = 0, counting = false;

		for (const o of hand) {
			const card = this.thoughts[o];

			if (o === order)
				counting = true;

			if (!counting)
				continue;

			if (o === chop)
				return dist;

			// Skip previously clued cards
			if (card.clued && !card.newly_clued)
				continue;

			dist++;
		}

		throw new Error(`distance from ${order} to chop ${chop} in hand ${hand} was negative!`);
	}

	/**
	 * Whether a chop move still protects an uncertain play, even after an incidental touch.
	 * @param {State} state
	 * @param {number} order
	 */
	chopMoveNeedsConfirmation(state, order) {
		const card = this.thoughts[order];
		const chopMoved = card.status === CARD_STATUS.CM ||
			(card.status === CARD_STATUS.CLUED && card.last_status === CARD_STATUS.CM);
		if (!chopMoved || card.possible.every(id => state.isPlayable(id)))
			return false;

		// A focused play clue can establish a play without giving the literal identity.
		const locked = card.info_lock?.intersect(card.possible);
		return !(card.clued && card.focused &&
			locked?.length > 0 && locked.every(id => state.isPlayable(id)));
	}

	/**
	 * Returns playables in the given player's hand, according to this player.
	 * @param {State} state
	 * @param {number} playerIndex
	 * @param {{assume?: boolean}} options
	 */
	thinksPlayables(state, playerIndex, options = {}) {
		const playables = super.thinksPlayables(state, playerIndex, options);
		const omni = state.variant.suits.indexOf('Omni');
		const inverted = hasInvertedSuit(state.variant);

		return playables.filter(o => {
			const card = this.thoughts[o];
			if (this.chopMoveNeedsConfirmation(state, o))
				return false;

			if ((omni !== -1 || inverted) && card.clued && !card.blind_playing && !card.assume_playable &&
				!card.info_lock?.every(id => state.isPlayable(id)) &&
				card.possible.some(id => (id.suitIndex === omni || isInverted(state.variant, id)) && state.isBasicTrash(id)) &&
				!this.waiting_connections.some(wc => wc.connections[wc.conn_index]?.order === o))
				return false;

			if (!card.blind_playing)
				return true;

			// Playables that are queued behind a finesse aren't playable
			const queued_behind = older_queued_finesse(state, playerIndex, this, o);
			return queued_behind === undefined;
		});
	}

	/**
	 * @param {State} state
	 * @param {number} playerIndex
	 */
	thinksTrash(state, playerIndex) {
		const trash = super.thinksTrash(state, playerIndex);
		if (!hasInvertedSuit(state.variant))
			return trash;
		return trash.filter(order => {
			const ids = this.thoughts[order].possibilities;
			return !ids.some(id => !isInverted(state.variant, id)) ||
				!ids.some(id => isInverted(state.variant, id) && !state.isPlayable(id));
		});
	}

	/**
	 * Returns all clued card in the hand for the given suitIndex and rank (used for bluffs through clued cards.
	 * @param {State} state
	 * @param {number} playerIndex
	 * @param {Identity} identity
	 * @param {number[]} connected 		Orders of cards that have previously connected
	 * @param {number[]} ignoreOrders 	Orders of cards to ignore when searching.
	 */
	find_clued({ hands, deck, variant }, playerIndex, identity, connected = [], ignoreOrders = []) {
		return hands[playerIndex].filter(o => {
			const { clued, newly_clued, order, clues } = deck[o];
			const { inferred, possible, info_lock } = this.thoughts[o];

			return !connected.includes(order) &&			// not already connected
				clued && !newly_clued && 					// previously clued
				possible.has(identity) &&					// must be a possibility
				(info_lock === undefined || info_lock.has(identity)) &&
				(inferred.length !== 1 || inferred.array[0]?.matches(identity)) && 		// must not be information-locked on a different identity
				clues.some(clue => cardTouched(identity, variant, clue)) &&		// at least one clue matches
				!ignoreOrders.includes(o);
		});
	}

	/**
	 * Finds a prompt in the hand for the given suitIndex and rank, or undefined if no card is a valid prompt.
	 * @param {State} state
	 * @param {number} playerIndex
	 * @param {Identity} identity
	 * @param {number[]} connected 		Orders of cards that have previously connected
	 * @param {number[]} ignoreOrders 	Orders of cards to ignore when searching.
	 * @param {boolean} forcePink 		Whether to force a prompt on a possibly-pink card.
	 */
	find_prompt({ hands, deck, variant }, playerIndex, identity, connected = [], ignoreOrders = [], forcePink = false) {
		const order = hands[playerIndex].find(o => {
			const { clued, newly_clued, order, clues } = deck[o];
			const { inferred, possible, info_lock } = this.thoughts[o];

			return !connected.includes(order) &&			// not already connected
				clued && !newly_clued && 					// previously clued
				possible.has(identity) &&					// must be a possibility
				(info_lock === undefined || info_lock.has(identity)) &&
				(inferred.length !== 1 || inferred.array[0]?.matches(identity)) && 		// must not be information-locked on a different identity
				clues.some(clue => cardTouched(identity, variant, clue)) &&				// at least one clue matches
				(!variantRegexes.pinkish.test(variant.suits[identity.suitIndex]) || forcePink ||	// pink rank match
					possible.every(p => variantRegexes.pinkish.test(variant.suits[p.suitIndex])) ||
					!(clues.every(c1 => clues.every(c2 => c1.type === c2.type && c1.value === c2.value)) &&
						clues.length > 0 &&
						clues[0].type === CLUE.RANK && clues[0].value !== identity.rank));
		});

		return (order !== undefined && !ignoreOrders.includes(order)) ? order : undefined;
	}

	/**
	 * Finds a finesse for the given suitIndex and rank, or undefined if there is none.
	 * @param {State} state
	 * @param {number} playerIndex
	 * @param {number[]} connected 		Orders of cards that have previously connected
	 * @param {number[]} ignoreOrders 	Orders of cards to ignore when searching.
	 * @param {Identity} [identity]     The card the finesse is asking for.
	 */
	find_finesse({ hands }, playerIndex, connected = [], ignoreOrders = [], identity = undefined) {
		const order = hands[playerIndex].find(o => {
			const card = this.thoughts[o];
			return !card.touched && !connected.includes(o) &&
				(!identity || !card.finesse_gate || card.finesse_gate.has(identity));
		});

		return (order !== undefined && !ignoreOrders.includes(order)) ? order : undefined;
	}
}
