import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ACTION, CLUE } from '../../../src/constants.js';
import HGroup from '../../../src/conventions/h-group.js';
import { CARD_STATUS } from '../../../src/basics/Card.js';
import { wireAction } from '../../../src/live/protocol.ts';
import { performToAction } from '../../../src/tools/util.js';
import { getVariant } from '../../../src/variants.js';
import { CLUE_INTERP } from '../../../src/conventions/h-group/h-constants.js';
import { PLAYER, VARIANTS, expandShortCard, preClue, setup, takeTurn } from '../../test-utils.js';
import logger from '../../../src/tools/logger.js';

logger.setLevel(logger.LEVELS.ERROR);
const orange = await getVariant('Orange (5 Suits)');
const level = { min: 16, max: 16 };

test('an immediate second Brown clue reverses the sequence and leaves the chop for last', async () => {
	const game = setup(HGroup, [
		['xx', 'xx', 'xx', 'xx', 'xx'],
		['g2', 'b1', 'r2', 'r3', 'g5'],
		['b3', 'y4', 'r4', 'y5', 'g3']
	], { level, starting: PLAYER.BOB, variant: VARIANTS.BROWN });
	takeTurn(game, 'Bob clues brown to Alice (slots 2,4,5)');
	takeTurn(game, 'Cathy clues brown to Alice (slots 2,4,5)');
	const [, newer, , older, chop] = game.state.ourHand;
	assert.equal(game.lastMove, CLUE_INTERP.POSITIONAL);
	assert.ok(game.me.thoughts[older].inferred.has(expandShortCard('n1')));
	assert.ok(game.me.thoughts[newer].inferred.has(expandShortCard('n2')));
	assert.ok(game.me.thoughts[chop].inferred.has(expandShortCard('n3')));
	assert.equal((await game.take_action()).target, older);
});

test('a dead rank can select the non-oldest Brown in the indicated slot', () => {
	const game = setup(HGroup, [
		['xx', 'xx', 'xx', 'xx', 'xx'],
		['g3', 'b4', 'r4', 'r3', 'g5'],
		['b3', 'y4', 'r5', 'y5', 'g4']
	], { level, starting: PLAYER.BOB, variant: VARIANTS.BROWN, play_stacks: [2, 2, 2, 2, 0] });
	takeTurn(game, 'Bob clues brown to Alice (slots 2,3,4,5)');
	takeTurn(game, 'Cathy clues 2 to Alice (slot 1)');
	const order = game.state.ourHand[1];
	assert.equal(game.lastMove, CLUE_INTERP.POSITIONAL);
	assert.ok(game.me.thoughts[order].inferred.has(expandShortCard('n1')));
	assert.ok(game.me.thinksPlayables(game.state, PLAYER.ALICE).includes(order));
});

test('Omni Mud clues count retouched playable candidates from the right', () => {
	const game = setup(HGroup, [
		['xx', 'xx', 'xx', 'xx', 'xx'],
		['g3', 'b4', 'r4', 'r3', 'g5'],
		['b3', 'y4', 'r5', 'y5', 'g4']
	], { level, starting: PLAYER.CATHY, variant: VARIANTS.OMNI, play_stacks: [2, 2, 2, 2, 2],
		init: game => {
			for (const order of [game.state.ourHand[1], game.state.ourHand[3]]) {
				preClue(game, order, [{ type: CLUE.COLOUR, value: 0, giver: PLAYER.BOB }, { type: CLUE.COLOUR, value: 1, giver: PLAYER.BOB }]);
				for (const player of game.allPlayers) {
					player.updateThoughts(order, draft => {
						draft.possible = draft.possible.intersect(['o3', 'o4'].map(expandShortCard));
						draft.inferred = draft.possible;
					});
				}
			}
		} });
	takeTurn(game, 'Cathy clues green to Alice (slots 2,4)');
	const order = game.state.ourHand[1];
	assert.equal(game.lastMove, CLUE_INTERP.POSITIONAL);
	assert.ok(game.me.thinksPlayables(game.state, PLAYER.ALICE).includes(order));
});

test('Omni soft good touch waits if a side touch can still be dead Omni', () => {
	const game = setup(HGroup, [
		['xx', 'xx', 'xx', 'xx', 'xx'],
		['g3', 'b4', 'r4', 'r3', 'g5'],
		['b3', 'y4', 'r5', 'y5', 'g4']
	], { level, variant: VARIANTS.OMNI, play_stacks: [2, 2, 2, 2, 2] });
	const [order] = game.state.ourHand;
	game.me.updateThoughts(order, draft => {
		draft.clued = true;
		draft.status = CARD_STATUS.CLUED;
		draft.possible = draft.possible.intersect(['b3', 'o1'].map(expandShortCard));
		draft.inferred = draft.possible.intersect(expandShortCard('b3'));
	});
	assert.ok(!game.me.thinksPlayables(game.state, PLAYER.ALICE).includes(order));
	game.me.updateThoughts(order, draft => { draft.info_lock = draft.inferred; });
	assert.ok(game.me.thinksPlayables(game.state, PLAYER.ALICE).includes(order));
});

test('an Orange finesse physically discards the promised Orange card', async () => {
	const game = setup(HGroup, [
		['xx', 'xx', 'xx', 'xx', 'xx'],
		['g2', 'b1', 'r2', 'r3', 'g5'],
		['r4', 'o2', 'y3', 'y5', 'b3']
	], { level, starting: PLAYER.BOB, variant: orange });
	takeTurn(game, 'Bob clues orange to Cathy');
	takeTurn(game, 'Cathy clues blue to Bob');
	const order = game.state.ourHand[0];
	const move = await game.take_action();
	assert.equal(move.type, ACTION.PLAY);
	assert.equal(move.target, order);
	assert.deepEqual(wireAction(game.state, move), { type: 'discard', order });
	const deck = game.state.deck.map((card, i) => i === order ? expandShortCard('o1') : card);
	assert.equal(performToAction(game.state, move, PLAYER.ALICE, deck).type, 'play');
});

test('Orange chop fixes protect a non-playable Orange and leave playable chop to discard', async () => {
	const hands = [
		['xx', 'xx', 'xx', 'xx', 'xx'],
		['g2', 'b2', 'r2', 'r3', 'o3'],
		['r4', 'g3', 'y3', 'y5', 'b3']
	];
	const game = setup(HGroup, hands, { level, variant: orange });
	const move = await game.take_action();
	assert.deepEqual(wireAction(game.state, move), { type: 'clue', receiverIndex: PLAYER.BOB, clue: { type: 'color', color: 4 } });
	const playable = setup(HGroup, hands, { level, variant: orange, play_stacks: [0, 0, 0, 0, 2] });
	const next = await playable.take_action();
	assert.notDeepEqual(wireAction(playable.state, next), wireAction(game.state, move));
});

test('a rank 1 play uses normal cards when they could play, and reverses for the last Orange 1', async () => {
	for (const onlyOrange of [false, true]) {
		const game = setup(HGroup, [
			['xx', 'xx', 'xx', 'xx', 'xx'],
			['g2', 'b3', 'r2', 'r3', 'g4'],
			['r4', 'g3', 'y3', 'y4', 'b4']
		], { level, variant: orange, starting: PLAYER.CATHY, clue_tokens: 1,
			play_stacks: [0, 0, 0, 0, 0].map((value, i) => onlyOrange && i < 4 ? 1 : value) });
		takeTurn(game, 'Cathy clues 1 to Alice (slot 1)');
		const move = await game.take_action();
		assert.equal(move.type, ACTION.PLAY);
		assert.equal(move.target, game.state.ourHand[0]);
		assert.equal(wireAction(game.state, move).type, onlyOrange ? 'discard' : 'play');
	}
});

test('an Orange Fix Clue Bluff proves the next Orange rank from each seat', async () => {
	const cards = [
		['r4', 'g3', 'y3', 'y4', 'b3'],
		['r1', 'b3', 'r2', 'r3', 'g4'],
		['g2', 'b2', 'r2', 'g3', 'o1']
	];
	const bob = setup(HGroup, cards.with(PLAYER.BOB, Array(5).fill('xx')), {
		level, variant: orange, ourPlayerIndex: PLAYER.BOB, clue_tokens: 2
	});
	takeTurn(bob, 'Alice clues orange to Cathy');
	assert.deepEqual(wireAction(bob.state, await bob.take_action()), { type: 'play', order: bob.state.ourHand[0] });

	const cathy = setup(HGroup, cards.with(PLAYER.CATHY, Array(5).fill('xx')), {
		level, variant: orange, ourPlayerIndex: PLAYER.CATHY, clue_tokens: 2
	});
	const chop = cathy.state.ourHand.at(-1);
	takeTurn(cathy, 'Alice clues orange to Cathy (slot 5)');
	assert.ok(!cathy.me.thinksPlayables(cathy.state, PLAYER.CATHY).includes(chop));
	takeTurn(cathy, 'Bob plays r1', 'y1');
	assert.deepEqual(cathy.me.thoughts[chop].inferred.array.map(({ suitIndex, rank }) => ({ suitIndex, rank })), [expandShortCard('o1')]);
	assert.deepEqual(wireAction(cathy.state, await cathy.take_action()), { type: 'discard', order: chop });
});

test('an Orange trash discharge uses third finesse position and preserves the discard direction', async () => {
	const cards = [
		['r4', 'g3', 'y3', 'y4', 'b3'],
		['r3', 'b3', 'r2', 'g3', 'g4'],
		['g2', 'b2', 'o1', 'r3', 'g3']
	];
	const opts = { level, variant: orange, clue_tokens: 2, play_stacks: [1, 1, 1, 1, 1] };
	const bob = setup(HGroup, cards.with(PLAYER.BOB, Array(5).fill('xx')), { ...opts, ourPlayerIndex: PLAYER.BOB });
	takeTurn(bob, 'Alice clues 1 to Cathy');
	assert.deepEqual(wireAction(bob.state, await bob.take_action()), { type: 'play', order: bob.state.ourHand[2] });

	const cathy = setup(HGroup, cards.with(PLAYER.CATHY, Array(5).fill('xx')), { ...opts, ourPlayerIndex: PLAYER.CATHY });
	const touched = cathy.state.ourHand[2];
	takeTurn(cathy, 'Alice clues 1 to Cathy (slot 3)');
	takeTurn(cathy, 'Bob plays r2', 'y2');
	assert.ok(cathy.me.thoughts[touched].inferred.has(expandShortCard('o1')));
	assert.equal(cathy.me.thoughts[touched].inferred.length, 1);
	assert.ok(cathy.me.thoughts[touched].trash);
});
