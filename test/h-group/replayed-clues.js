import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { State } from '../../src/basics/State.js';
import { ACTION, CLUE } from '../../src/constants.js';
import { CARD_STATUS } from '../../src/basics/Card.js';
import HGroup from '../../src/conventions/h-group.js';
import { requiredClueAction } from '../../src/conventions/h-group/advanced/signals.js';
import { requiredPriorityAction } from '../../src/conventions/h-group/advanced/priority.js';
import { get_clue_interp } from '../../src/conventions/h-group/clue-finder/clue-finder.js';
import { determine_focus } from '../../src/conventions/h-group/hanabi-logic.js';
import { CLUE_INTERP } from '../../src/conventions/h-group/h-constants.js';
import { wireAction } from '../../src/live/protocol.ts';
import logger from '../../src/tools/logger.js';
import { replayHistory } from '../../src/tools/replay-history.js';
import { globalModify, performToAction } from '../../src/tools/util.js';
import { getVariant } from '../../src/variants.js';

logger.setLevel(logger.LEVELS.ERROR);

/**
 * @param {number | string} id
 * @param {number} seat
 * @param {number} [turns]
 * @param {number} [level]
 * @param {import('../../src/tools/replay-history.js').ReplayAction[]} [continuation]
 */
async function replay(id, seat, turns, level = 16, continuation = []) {
	const data = JSON.parse(readFileSync(new URL(`../fixtures/replays/${id}.json`, import.meta.url), 'utf8'));
	const { playerNames = data.players, deck, actions, options } = data;
	const variant = await getVariant(options.variantId ?? options.variant);
	globalModify({ playerNames, variant, cache: new Map() });
	const initial = new HGroup(new State(playerNames, seat, variant, options), true, undefined, level);
	return replayHistory(initial, deck, [...actions, ...continuation], turns ?? actions.length + continuation.length);
}

test('2080923 reads the two-1 clue as a Trash Chop Move', async () => {
	const game = await replay(2080923, 0);
	assert.equal(game.lastMove, CLUE_INTERP.CM_TRASH);
	assert.equal(requiredClueAction(game), undefined);
	const move = await game.take_action();
	assert.notDeepEqual(move, { type: ACTION.PLAY, target: 17 });
	wireAction(game.state, move);
});

test('2080948 does not call Pink Double Bluff through a normal connection', async () => {
	const game = await replay(2080948, 2);
	assert.equal(requiredClueAction(game), undefined);
	const move = await game.take_action();
	assert.notDeepEqual(move, { type: ACTION.PLAY, target: 28 });
	wireAction(game.state, move);
});

test('2081161 all seats read the 5 Stall and the target avoids the speculative blind play', async () => {
	for (let seat = 0; seat < 4; seat++) {
		const game = await replay(2081161, seat, 15);
		assert.equal(game.lastMove, CLUE_INTERP.STALL_5, `seat ${seat + 1}`);
		assert.equal(game.stalled_5, true);
	}
	const game = await replay(2081161, 3);
	const { state, me, common } = game;
	assert.equal(state.turn_count, 20);
	assert.equal(state.deck[19].identity(), undefined);
	assert.equal(common.waiting_connections.some(wc => wc.focus === 21), false);
	assert.equal(me.thoughts[19].blind_playing, false);
	const move = await game.take_action();
	assert.notDeepEqual(move, { type: ACTION.PLAY, target: 19 });
	wireAction(state, move);
});

test('2081473 and 2081488 keep useful Rainbow clues with duplicates from calling a discharge', async () => {
	for (const [id, seat, turns, bomb] of [[2081473, 1, 1, 5], [2081488, 3, 3, 13]]) {
		const game = await replay(id, seat, turns);
		assert.equal(requiredClueAction(game), undefined, `replay ${id}`);
		const move = await game.take_action();
		assert.notDeepEqual(move, { type: ACTION.PLAY, target: bomb }, `replay ${id}`);
	}
});

test('2082800 does not infer a Trust Finesse from an incidental Brown touch', async () => {
	const giver = await replay(2082800, 0, 8, 25);
	assert.ok(!giver.me.thinksPlayables(giver.state, 0).includes(3));
	assert.deepEqual(await giver.take_action(), { type: ACTION.PLAY, target: 1 });

	const responder = await replay(2082800, 2, 10, 25);
	assert.equal(requiredPriorityAction(responder), undefined);
	assert.notDeepEqual(await responder.take_action(), { type: ACTION.PLAY, target: 11 });
});

test('Brown seed 902 does not ask for an out-of-order fix with a missing connecting rank', async () => {
	const game = await replay('quality-brown-out-of-order-902', 1, 5, 25);
	assert.equal(game.advanced.fixes.length, 0);
	assert.deepEqual(await game.take_action(), { type: ACTION.PLAY, target: 7 });
});

test('2082754 retains the chop moves from a partly demonstrated Trash Finesse and avoids the Brown bomb', async () => {
	for (let seat = 0; seat < 4; seat++) {
		const game = await replay(2082754, seat, 44, 25);
		assert.equal(game.common.thoughts[11].status, CARD_STATUS.CM, `Brown 3 in seat ${seat + 1}'s view`);
		assert.equal(game.common.thoughts[11].provisional_chop_move, undefined, 'the public trash discard confirmed the chop move');
		assert.equal(game.common.chop(game.state.hands[2]), 36, `chop in seat ${seat + 1}'s view`);
		assert.ok(game.common.waiting_connections.every(wc => wc.focus !== 27), 'the incomplete connection should be gone');
	}

	const giver = await replay(2082754, 0, 44, 25);
	const brown = { type: CLUE.COLOUR, value: giver.state.variant.suits.indexOf('Brown'), target: 2 };
	assert.equal(get_clue_interp(giver, brown, 0, {}), undefined);
	const clue = await giver.take_action();
	assert.deepEqual(clue, { type: ACTION.COLOUR, value: giver.state.variant.suits.indexOf('Yellow'), target: 3 });
	wireAction(giver.state, clue);

	const observer = await replay(2082754, 1, 44, 25);
	const action = performToAction(observer.state, clue, 0, observer.deck_ids);
	assert.equal(action.type, 'clue');
	const next = observer.handle_action(action).handle_action({ type: 'turn', num: 45, currentPlayerIndex: 1 });
	const response = await next.take_action();
	assert.deepEqual(response, { type: ACTION.DISCARD, target: 32 });
	wireAction(next.state, response);
});

test('2082801 reads the same Red focus through an unresolved Trash Finesse', async () => {
	for (const level of [16, 25]) {
		for (let seat = 0; seat < 4; seat++) {
			const game = await replay(2082801, seat, 1, level);
			const hand = game.state.hands[3];
			const red = { type: CLUE.COLOUR, value: game.state.variant.suits.indexOf('Red') };
			assert.equal(determine_focus(game, hand, game.common, [13, 12], 1, 3, red).focus, 12, `H${level}, seat ${seat + 1}`);
		}

		const game = await replay(2082801, 3, 3, level);
		assert.equal(game.common.thoughts[12].focused, true);
		assert.equal(game.common.thoughts[13].focused, false);
		const move = await game.take_action();
		assert.deepEqual(move, { type: ACTION.PLAY, target: 12 });
		wireAction(game.state, move);
	}
});

test('2086832 uses the eligible Yellow 1 in the Reverse Finesse', async () => {
	for (const seat of [0, 1, 2, 3]) {
		const game = await replay(2086832, seat, 18, 25);
		const waiting = game.common.waiting_connections.find(wc => wc.turn === 17 && wc.focus === 23 && !wc.symmetric);
		assert.equal(waiting?.connections[waiting.conn_index].order, 24, `seat ${seat + 1}`);
		assert.equal(waiting?.connections[waiting.conn_index].reacting, 2, `seat ${seat + 1}`);
	}
	const responder = await replay(2086832, 2, 18, 25);
	assert.deepEqual(await responder.take_action(), { type: ACTION.PLAY, target: 24 });
});

test('2086832 keeps a Rainbow Trash Finesse from calling an unsupported blind play', async () => {
	const game = await replay(2086832, 3, 23, 25);
	assert.equal(requiredClueAction(game), undefined);
	assert.ok(game.common.waiting_connections.some(wc => !wc.symmetric && wc.focus === 13 && wc.connections[wc.conn_index].order === 28));
	const move = await game.take_action();
	assert.deepEqual(move, { type: ACTION.DISCARD, target: 13 });
	wireAction(game.state, move);
});

test('2087213 keeps the clued Yellow 2 as known trash when the discharge plays its duplicate', async () => {
	const before = await replay(2087213, 2, 13, 25);
	assert.ok(before.me.thinksPlayables(before.state, 2).includes(9));

	const after = await replay(2087213, 2, 14, 25);
	assert.ok(!after.me.thinksPlayables(after.state, 2).includes(9));
	assert.ok(after.common.thinksTrash(after.state, 2).includes(9));
	assert.ok(after.me.thinksTrash(after.state, 2).includes(9));

	const discardTurn = await replay(2087213, 2, 22, 25);
	assert.deepEqual(await discardTurn.take_action(), { type: ACTION.DISCARD, target: 9 });
});

test('2087213 responds to the Blue 4 Trash Bluff and leaves the focus as trash', async () => {
	const responder = await replay(2087213, 2, 54, 25);
	const move = await responder.take_action();
	assert.deepEqual(move, { type: ACTION.PLAY, target: 48 });

	const recipient = await replay(2087213, 0, 55, 25, [move]);
	assert.ok(recipient.me.thinksTrash(recipient.state, 0).includes(38));
	assert.ok(!recipient.me.thinksPlayables(recipient.state, 0).includes(38));
});

test('2086830 does not pass a queued Blue 3 finesse to a different seat after a clued play', async () => {
	const game = await replay(2086830, 3, 15, 25);
	const connection = game.common.waiting_connections.find(wc => wc.focus === 7 && !wc.symmetric);
	assert.equal(connection?.connections[connection.conn_index].order, 10);
	assert.deepEqual(await game.take_action(), { type: ACTION.PLAY, target: 12 });
});

test('2085925 clears cancelled Double Bluff connectors before finding the next save focus', async () => {
	for (const seat of [0, 1, 2, 3]) {
		const game = await replay(2085925, seat, 8, 25);
		const { state, common } = game;
		const rankTwo = { type: CLUE.RANK, value: 2 };
		assert.equal(determine_focus(game, state.hands[3], common, [12, 14], 0, 3, rankTwo).focus, 12);
	}

	const game = await replay(2085925, 3, 11, 25);
	assert.notDeepEqual(await game.take_action(), { type: ACTION.PLAY, target: 14 });
});

test('2085920 waits for the newer yellow focus before playing the ambiguous Rainbow card', async () => {
	const game = await replay(2085920, 3, 15, 25);
	assert.ok(game.me.thinksPlayables(game.state, 3).includes(12), 'the previous clue still looks playable in isolation');
	const move = await game.take_action();
	assert.notDeepEqual(move, { type: ACTION.PLAY, target: 12 });
	wireAction(game.state, move);

	const continuation = [move, { type: ACTION.DISCARD, target: 2 }, { type: ACTION.PLAY, target: 7 }, { type: ACTION.DISCARD, target: 9 }];
	const nextRound = await replay(2085920, 3, undefined, 25, continuation);
	assert.notDeepEqual(await nextRound.take_action(), { type: ACTION.PLAY, target: 12 });
});

test('2085922 plays the rank save focus before a still ambiguous side touch', async () => {
	const game = await replay(2085922, 1, 29, 25);
	assert.deepEqual(await game.take_action(), { type: ACTION.PLAY, target: 4 });
});

test('Rainbow seed 1202 does not treat a possible bluff response as a Trust Finesse', async () => {
	const game = await replay('quality-rainbow-trust-1202', 0, 16, 25);
	assert.equal(requiredPriorityAction(game), undefined);
	assert.notDeepEqual(await game.take_action(), { type: ACTION.PLAY, target: 21 });
});

test('Rainbow seed 1201 keeps a sarcastic discard ambiguous across both fresh rank touches', async () => {
	const game = await replay('quality-rainbow-sarcastic-1201', 3, 23, 25);
	assert.ok(game.common.links.some(link => link.promised && link.orders.includes(13) && link.orders.includes(14)));
	const move = await game.take_action();
	assert.notDeepEqual(move, { type: ACTION.PLAY, target: 14 });
});

test('Rainbow seed 1302 does not act on an uncertain finesse after its connection is gone', async () => {
	const game = await replay('quality-rainbow-orphaned-1302', 1, 13, 25);
	assert.equal(game.me.thoughts[7].uncertain, true);
	assert.equal(game.common.dependentConnections(7).length, 0);
	assert.notDeepEqual(await game.take_action(), { type: ACTION.PLAY, target: 7 });

	const continuation = [{ type: ACTION.DISCARD, target: 16 }, { type: ACTION.PLAY, target: 11 },
		{ type: ACTION.PLAY, target: 12 }, { type: ACTION.PLAY, target: 3 }];
	const nextRound = await replay('quality-rainbow-orphaned-1302', 1, undefined, 25, continuation);
	assert.equal(nextRound.me.thoughts[7].uncertain, false);
	assert.equal(nextRound.common.dependentConnections(7).length, 0);
	assert.notDeepEqual(await nextRound.take_action(), { type: ACTION.PLAY, target: 7 });
});

test('Rainbow seed 1201 drops a stale potential bluff even with a remaining inferred identity', async () => {
	const beforeDiscard = await replay('quality-rainbow-missed-bluff-1201', 1, 37, 25);
	assert.equal(beforeDiscard.common.chop(beforeDiscard.state.ourHand), 24);
	assert.deepEqual(await beforeDiscard.take_action(), { type: ACTION.DISCARD, target: 24 });

	const game = await replay('quality-rainbow-missed-bluff-1201', 1, 41, 25);
	assert.equal(game.common.dependentConnections(24).length, 0);
	assert.notDeepEqual(await game.take_action(), { type: ACTION.PLAY, target: 24 });
});

test('Rainbow seed 1204 does not play an old ambiguous 1 after its alternatives have played', async () => {
	const game = await replay('quality-rainbow-stale-1-1204', 0, 20, 25);
	assert.ok(game.me.thinksPlayables(game.state, 0).includes(3));
	assert.notDeepEqual(await game.take_action(), { type: ACTION.PLAY, target: 3 });
});

test('Rainbow seed 1301 does not read an ordinary live discard as a positional command', async () => {
	const game = await replay('quality-rainbow-live-discard-1301', 1, 53, 25);
	assert.ok(game.common.waiting_connections.every(connection => connection.connections[0].type !== 'positional'));
	assert.deepEqual(await game.take_action(), { type: ACTION.PLAY, target: 34 });
});

test('Brown seed 1303 avoids an unsafe Trash Push and prefers a confirmed play over a side touch', async () => {
	const recipient = await replay('quality-brown-play-1303', 3, 31, 25);
	assert.notDeepEqual(await recipient.take_action(), { type: ACTION.PLAY, target: 31 });

	const player = await replay('quality-brown-play-1303', 2, 42, 25);
	assert.deepEqual(await player.take_action(), { type: ACTION.PLAY, target: 17 });
});

test('White seed 1305 retains a demonstrated 5 Color Ejection after a rewind', async () => {
	const game = await replay('quality-white-ejection-rewind-1305', 1, 25, 25);
	const ejection = game.advanced.clues.find(record => record.turn === 24);
	assert.equal(ejection?.plan?.kind, '5 color ejection');
	assert.equal(ejection?.confirmed, true);
	assert.equal(game.common.dependentConnections(26).length, 0);
	assert.notDeepEqual(await game.take_action(), { type: ACTION.PLAY, target: 26 });

	const recipient = await replay('quality-white-ejection-rewind-1305', 2, undefined, 25, [{ type: ACTION.PLAY, target: 26 }]);
	assert.equal(recipient.me.thoughts[30].inferred.length, 1);
	assert.equal(recipient.me.thoughts[30].inferred.array[0].rank, 5);
	assert.notDeepEqual(await recipient.take_action(), { type: ACTION.DISCARD, target: 30 });
});

test('White seed 1306 does not add a second Ignition response to an ordinary Trash Finesse', async () => {
	for (const seat of [0, 1]) {
		const game = await replay('quality-white-trash-finesse-1306', seat, 52, 25);
		assert.equal(requiredClueAction(game), undefined);
	}
	const game = await replay('quality-white-trash-finesse-1306', 3, 51, 25);
	assert.deepEqual(await game.take_action(), { type: ACTION.PLAY, target: 35 });
});

test('Rainbow seed 1501 keeps an older Priority response from igniting a chop-moved card', async () => {
	const game = await replay('quality-rainbow-priority-ignition-1501', 1, 21, 25);
	assert.equal(requiredClueAction(game), undefined);
	assert.deepEqual(await game.take_action(), { type: ACTION.PLAY, target: 22 });
});

test('level 25 keeps a historical 5 Stall and gives a direct fix after an earlier connection rewinds', async () => {
	const before = await replay('level25-five-stall', 3, 18, 25);
	assert.equal(before.lastMove, CLUE_INTERP.STALL_5);
	const game = await replay('level25-five-stall', 3, 19, 25);
	assert.ok(game.rewinds > before.rewinds);
	assert.equal(game.advanced.clues.find(record => record.turn === 18)?.plan?.kind, '5 stall');
	assert.equal(requiredClueAction(game), undefined);
	const move = await game.take_action();
	assert.deepEqual(move, { type: ACTION.COLOUR, value: game.state.variant.suits.indexOf('Green'), target: 0 });
	wireAction(game.state, move);
});

test('level 25 Pink Trash Push does not ignite another player after the first blind response', async () => {
	const game = await replay('level25-pink-trash-push', 2, 50, 25);
	assert.equal(requiredClueAction(game), undefined);
	const move = await game.take_action();
	assert.notDeepEqual(move, { type: ACTION.PLAY, target: 43 });
	wireAction(game.state, move);
});

test('level 25 Omni Priority requires the chosen and alternative cards to be playable', async () => {
	const game = await replay('level25-omni-priority', 3, 31, 25);
	assert.equal(requiredPriorityAction(game), undefined);
	const move = await game.take_action();
	assert.notDeepEqual(move, { type: ACTION.PLAY, target: 28 });
	wireAction(game.state, move);
});

test('level 25 Priority preserves an Order Chop Move from the starting hand', async () => {
	const game = await replay('level25-order-chop-move', 3, 3, 25);
	const move = await game.take_action();
	assert.deepEqual(move, { type: ACTION.PLAY, target: 14 });
	wireAction(game.state, move);
});

test('level 25 Pink Priority drops a competing call when the next seat already attempts the blind play', async () => {
	const before = await replay('level25-pink-priority', 2, 21, 25);
	assert.equal(before.advanced.priority.find(signal => signal.turn === 21)?.order, 25);
	const game = await replay('level25-pink-priority', 2, 22, 25);
	assert.equal(requiredPriorityAction(game), undefined);
	const move = await game.take_action();
	assert.notDeepEqual(move, { type: ACTION.PLAY, target: 25 });
	wireAction(game.state, move);
});

test('a low-score Pink 5 Save retains Pink Promise for the recipient', async () => {
	const game = await replay('level25-pink-five-save', 1, 19, 25);
	assert.equal(game.lastMove, CLUE_INTERP.SAVE);
	assert.ok(game.me.thoughts[20].inferred.some(id => game.state.variant.suits[id.suitIndex] === 'Pink' && id.rank === 5));
	assert.ok(game.me.thoughts[20].inferred.every(id => id.rank === 5));
});

test('level 25 Pink declines a bluff through a freshly touched connecting card', async () => {
	const game = await replay('level25-pink-bluff', 2, 6, 25);
	const green = game.state.variant.suits.indexOf('Green');
	assert.equal(get_clue_interp(game, { type: CLUE.COLOUR, value: green, target: 1 }, 2, {}), undefined);
	const move = await game.take_action();
	assert.notDeepEqual(move, { type: ACTION.COLOUR, value: green, target: 1 });
	wireAction(game.state, move);
});

test('level 25 Orange ranks 5 Stalls when a hand has no chop', async () => {
	const game = await replay('level25-orange-stall', 3, 15, 25);
	assert.ok(game.state.hands.some(hand => game.common.chop(hand) === undefined));
	wireAction(game.state, await game.take_action());
});

test('seed 201 corrects a provisional self-finesse after the second Double Bluff response', async () => {
	const afterFirst = await replay('seed-201-double-bluff', 0, 23);
	assert.equal(afterFirst.common.waiting_connections.some(wc => wc.turn === 22 &&
		wc.connections[wc.conn_index]?.order === 3), true);

	const game = await replay('seed-201-double-bluff', 0);
	assert.equal(game.common.waiting_connections.some(wc => wc.turn === 22), false);
	assert.equal(game.me.thoughts[3].blind_playing, false);
	const move = await game.take_action();
	assert.notDeepEqual(move, { type: ACTION.PLAY, target: 3 });
	wireAction(game.state, move);
});

test('Brown six-suit avoids a Yellow clue that would send the next seat into a false Dupe Discharge', async () => {
	const game = await replay('strike-brown-6-16', 1, 33);
	const clue = { type: CLUE.COLOUR, value: 1, target: 0 };
	assert.equal(get_clue_interp(game, clue, 1, {}), undefined);
	assert.deepEqual(await game.take_action(), { type: ACTION.RANK, value: 3, target: 0 });
});

test('Omni checks the second responder before giving a rank clue that can resemble a Double Bluff', async () => {
	const game = await replay('strike-omni-16', 0);
	const clue = { type: CLUE.RANK, value: 4, target: 3 };
	assert.equal(get_clue_interp(game, clue, 0, {}), undefined);
	const move = await game.take_action();
	assert.notDeepEqual(move, { type: ACTION.RANK, value: 4, target: 3 });
	wireAction(game.state, move);
});

test('all Omni seats keep the rank fix for known trash in a stalling situation', async () => {
	for (let seat = 0; seat < 4; seat++) {
		const game = await replay('strike-omni-16', seat, 23);
		assert.equal(game.lastMove, CLUE_INTERP.FIX, `seat ${seat + 1}`);
		assert.ok(game.common.thinksTrash(game.state, 0).includes(2), `seat ${seat + 1}`);
	}
});

test('Black distinguishes a discard of privately known trash from a Positional Discard', async () => {
	const game = await replay('strike-black-5-16', 0);
	assert.equal(game.state.ourHand[3], 21);
	assert.notEqual(game.me.thoughts[21].status, CARD_STATUS.CALLED_TO_PLAY);
	assert.ok(game.common.waiting_connections.every(connection => connection.turn !== 39));
	const move = await game.take_action();
	assert.ok(move.type !== ACTION.PLAY || move.target !== 21);
	wireAction(game.state, move);
});

test('Brown treats a routine discard of a now-dead chop move as ordinary when a positional target is hidden', async () => {
	const game = await replay('strike-brown-6-16', 3);
	assert.ok(game.common.waiting_connections.every(connection => connection.turn !== 66));
	const move = await game.take_action();
	assert.ok(move.type !== ACTION.PLAY || move.target !== 48);
	wireAction(game.state, move);
});

test('Pink cancels an old bluff after the focus that justified it is discarded', async () => {
	const game = await replay('strike-pink-6-16', 1);
	assert.ok(game.common.waiting_connections.every(connection => connection.turn !== 37));
	assert.notEqual(game.me.thoughts[19].status, CARD_STATUS.BLUFFED);
	const move = await game.take_action();
	assert.ok(move.type !== ACTION.PLAY || move.target !== 19);
	wireAction(game.state, move);
});

test('Pink retains the rank save on chop without inventing a self-finesse', async () => {
	const game = await replay('strike-pink-25', 1, 25, 25);
	assert.equal(game.me.thoughts[7].blind_playing, false);
	const move = await game.take_action();
	assert.ok(move.type !== ACTION.PLAY || move.target !== 7);
	wireAction(game.state, move);
});

test('the final-round fallback respects the last-strike limit on a blind chop move', async () => {
	const game = await replay('strike-brown-16', 1);
	assert.equal(game.state.strikes, 2);
	assert.equal(game.state.cardsLeft, 0);
	assert.equal(game.me.thoughts[22].status, CARD_STATUS.CM);
	const move = await game.take_action();
	assert.ok(move.type !== ACTION.PLAY || move.target !== 22);
	wireAction(game.state, move);
});

test('early No Variant play avoids an optional clue that can duplicate its own clued 1s', async () => {
	const game = await replay('quality-plain-1', 1, undefined, 1);
	const move = await game.take_action();
	assert.notDeepEqual(move, { type: ACTION.RANK, value: 1, target: 2 });
	wireAction(game.state, move);
});

test('a chop-moved card needs literal playability or a subsequent play signal', async () => {
	const game = await replay('quality-plain-10', 2, undefined, 10);
	assert.equal(game.me.thoughts[11].status, CARD_STATUS.CM);
	assert.equal(game.me.thinksPlayables(game.state, 2).includes(11), false);
	const move = await game.take_action();
	assert.ok(move.type !== ACTION.PLAY || move.target !== 11);
	wireAction(game.state, move);
});

test('Brown keeps an older ancillary identity when the same giver later touches the visible duplicate', async () => {
	const game = await replay('quality-brown-16', 3, 39);
	const brown4 = { suitIndex: 4, rank: 4 };
	assert.ok(game.me.thoughts[15].inferred.has(brown4));
	assert.equal(game.me.thinksPlayables(game.state, 3).includes(15), false);
});

test('a failed play of a still-needed card does not start a Positional Misplay', async () => {
	const game = await replay('quality-brown-16', 2);
	assert.ok(game.common.waiting_connections.every(connection => connection.turn !== 40 ||
		connection.connections[0].type !== 'positional'));
});

test('Black checks the clue target before choosing a disputed rank self-finesse', async () => {
	const game = await replay('quality-black-5', 3);
	assert.equal(get_clue_interp(game, { type: CLUE.RANK, value: 3, target: 0 }, 3, {}), undefined);
	const move = await game.take_action();
	assert.notDeepEqual(move, { type: ACTION.RANK, value: 3, target: 0 });
	wireAction(game.state, move);
});

test('both Black cards stay protected when the colour clue is a multi-touch save', async () => {
	for (let seat = 0; seat < 4; seat++) {
		const game = await replay('quality-black-save', seat);
		assert.equal(game.lastMove, CLUE_INTERP.SAVE, `seat ${seat + 1}`);
		assert.ok(game.common.thoughts[4].saved);
	}
});

test('a player who missed their Black finesse does not read their own play as a positional signal', async () => {
	const game = await replay('quality-black-positional', 3);
	assert.ok(game.common.waiting_connections.every(connection => connection.turn !== 48 ||
		connection.connections[0].type !== 'positional'));
});

test('Rainbow leaves an old ancillary 1 alone after a blind play reveals a possible duplicate', async () => {
	const game = await replay('quality-rainbow-1s', 3);
	const move = await game.take_action();
	assert.ok(move.type !== ACTION.PLAY || move.target !== 14);
	wireAction(game.state, move);
});

test('No Variant plays the missing Purple 4 when every remaining turn must score', async () => {
	const game = await replay('quality-final-round-304', 2);
	assert.equal(game.state.endgameTurns, 3);
	assert.equal(game.state.maxScore - game.state.score, 3);
	assert.deepEqual(game.me.thinksPlayables(game.state, 2), []);
	const move = await game.take_action();
	assert.deepEqual(move, { type: ACTION.PLAY, target: 47 });
	wireAction(game.state, move);
});

test('2082809 uses chop-move evidence and leftmost ties to finish the Brown game', async () => {
	for (const level of [16, 25]) {
		const green = await replay(2082809, 3, 55, level);
		const greenPlay = await green.take_action();
		assert.deepEqual(greenPlay, { type: ACTION.PLAY, target: green.state.ourHand[0] }, `Green 5 at H${level}`);
		assert.equal(greenPlay.target, 44);

		const brown = await replay(2082809, 0, 56, level);
		assert.equal(brown.state.endgameTurns, 2);
		assert.equal(brown.me.thoughts[3].status, CARD_STATUS.CM);
		assert.equal(brown.me.thoughts[3].provisional_chop_move, undefined);
		const brownPlay = await brown.take_action();
		assert.deepEqual(brownPlay, { type: ACTION.PLAY, target: 3 }, `Brown 5 at H${level}`);

		const beforeYellow = await replay(2082809, 1, 56, level);
		const action = performToAction(beforeYellow.state, brownPlay, 0, beforeYellow.deck_ids);
		assert.equal(action.type, 'play');
		const yellow = beforeYellow.handle_action(action).handle_action({ type: 'turn', num: 57, currentPlayerIndex: 1 });
		assert.equal(yellow.state.score, 24);
		assert.equal(yellow.state.strikes, 1);
		assert.equal(yellow.state.endgameTurns, 1);
		const yellowPlay = await yellow.take_action();
		assert.deepEqual(yellowPlay, { type: ACTION.PLAY, target: yellow.state.ourHand[0] }, `Yellow 5 at H${level}`);
		assert.equal(yellowPlay.target, 49);
		const lastAction = performToAction(yellow.state, yellowPlay, 1, brown.deck_ids);
		assert.equal(lastAction.type, 'play');
		assert.equal(yellow.handle_action(lastAction).state.score, 25);
	}
});
