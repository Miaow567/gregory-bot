import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';

import { ACTION, CLUE } from '../../../src/constants.js';
import { COLOUR, PLAYER, VARIANTS, expandShortCard, preClue, setup, takeTurn } from '../../test-utils.js';
import * as ExAsserts from '../../extra-asserts.js';
import HGroup from '../../../src/conventions/h-group.js';
import { getVariant } from '../../../src/variants.js';
import { CLUE_INTERP } from '../../../src/conventions/h-group/h-constants.js';
import { get_clue_interp } from '../../../src/conventions/h-group/clue-finder/clue-finder.js';
import { requiredClueAction } from '../../../src/conventions/h-group/advanced/signals.js';

import logger from '../../../src/tools/logger.js';

logger.setLevel(logger.LEVELS.ERROR);

describe('Brown chop saves and Loaded Play Clues', () => {
	const { ALICE, BOB, CATHY, DONALD } = PLAYER;

	/**
	 * Cathy has a clued Red 2, and Bob can play the Red 1 if needed.
	 * @param {import('../../../src/variants.js').Variant} variant
	 * @param {number} seat
	 * @param {number} redStack
	 * @param {boolean} [bobKnowsRedOne]
	 */
	function brownChopPosition(variant, seat, redStack, bobKnowsRedOne = true) {
		const hands = [
			['g1', 'b2', 'r3', 'g4', 'r5'],
			['y2', 'r1', 'g3', 'b4', 'y5'],
			['g2', 'r2', 'y3', 'r4', redStack === 0 ? 'n5' : 'n1'],
			['b3', 'y1', 'g4', 'y4', 'g5']
		];
		return setup(HGroup, hands.map((hand, index) => index === seat ? hand.map(() => 'xx') : hand), {
			variant,
			ourPlayerIndex: seat,
			level: { min: 25 },
			clue_tokens: 5,
			play_stacks: variant.suits.map(suit => suit === 'Red' ? redStack : 0),
			init(game) {
				for (const [player, rank] of bobKnowsRedOne ? [[BOB, 1], [CATHY, 2]] : [[CATHY, 2]]) {
					preClue(game, game.state.hands[player][1], [
						{ type: CLUE.COLOUR, value: COLOUR.RED, giver: DONALD },
						{ type: CLUE.RANK, value: rank, giver: DONALD }
					]);
				}
			}
		});
	}

	for (const suitCount of [5, 6]) {
		it(`saves Brown 5 in ${suitCount} suits when a teammate could load the recipient later`, async () => {
			const variant = await getVariant(`Brown (${suitCount} Suits)`);
			for (const seat of [ALICE, BOB, CATHY, DONALD]) {
				const game = brownChopPosition(variant, seat, 0);
				const order = game.state.hands[CATHY].at(-1);
				if (seat === ALICE) {
					const clue = { type: CLUE.COLOUR, value: variant.suits.indexOf('Brown'), target: CATHY };
					assert.equal(get_clue_interp(game, clue, ALICE, {})?.interp, CLUE_INTERP.SAVE);
				}

				takeTurn(game, 'Alice clues brown to Cathy (slot 5)');

				assert.equal(game.lastMove, CLUE_INTERP.SAVE, `seat ${seat + 1}`);
				assert.equal(requiredClueAction(game), undefined, `seat ${seat + 1} has a blind obligation`);
				assert.ok(game.common.thoughts[order].inferred.has(expandShortCard('n5')));
				assert.ok(!game.players[CATHY].thinksPlayables(game.state, CATHY).includes(order));
			}
		});

		it(`plays Brown 1 in ${suitCount} suits when the recipient already has a known play or discard`, async () => {
			const variant = await getVariant(`Brown (${suitCount} Suits)`);
			for (const redStack of [1, 2]) {
				for (const seat of [ALICE, BOB, CATHY, DONALD]) {
					const game = brownChopPosition(variant, seat, redStack, false);
					const order = game.state.hands[CATHY].at(-1);
					takeTurn(game, 'Alice clues brown to Cathy (slot 5)');

					assert.equal(game.lastMove, CLUE_INTERP.PLAY, `seat ${seat + 1}, Red stack ${redStack}`);
					ExAsserts.cardHasInferences(game.common.thoughts[order], ['n1']);
					assert.ok(game.players[CATHY].thinksPlayables(game.state, CATHY).includes(order));
				}
			}
		});
	}

	it('keeps the save reading when an unsolicited blind play comes from the second finesse position', () => {
		const game = brownChopPosition(VARIANTS.BROWN, CATHY, 0, false);
		takeTurn(game, 'Alice clues brown to Cathy (slot 5)');
		takeTurn(game, 'Bob plays r1 (slot 2)', 'b5');

		const order = game.state.ourHand.at(-1);
		assert.equal(game.lastMove, CLUE_INTERP.SAVE);
		assert.ok(game.me.thoughts[order].inferred.has(expandShortCard('n2')));
	});
});

describe('save clue interpretation', () => {
	it('understands n2/5 save with brown', () => {
		const game = setup(HGroup, [
			['xx', 'xx', 'xx', 'xx', 'xx'],
			['g2', 'b1', 'r2', 'r3', 'g5'],
		], {
			level: { min: 1 },
			starting: PLAYER.BOB,
			variant: VARIANTS.BROWN
		});

		takeTurn(game, 'Bob clues brown to Alice (slot 5)');

		assert.ok(['n2', 'n5'].every(id =>
			game.common.thoughts[game.state.hands[PLAYER.ALICE][4]].inferred.has(expandShortCard(id))));
	});

	it('will save n5 with brown', async () => {
		const game = setup(HGroup, [
			['xx', 'xx', 'xx', 'xx', 'xx'],
			['g2', 'b2', 'r2', 'r3', 'n5'],
		], {
			level: { min: 1 },
			clue_tokens: 5,
			variant: VARIANTS.BROWN
		});

		const action = await game.take_action();

		ExAsserts.objHasProperties(action, { type: ACTION.COLOUR, target: PLAYER.BOB, value: COLOUR.PURPLE });
	});
});

describe('focus connections', () => {
	it('plays the correct card after a delayed play clue', async () => {
		const game = setup(HGroup, [
			['xx', 'xx', 'xx', 'xx', 'xx'],
			['g2', 'b1', 'r2', 'r3', 'n5'],
			['g4', 'n1', 'b3', 'g4', 'y3']
		], {
			level: { min: 1 },
			starting: PLAYER.BOB,
			play_stacks: [0, 0, 0, 0, 3],
			variant: VARIANTS.BROWN
		});

		takeTurn(game, 'Bob clues brown to Alice (slot 2,4,5)');
		takeTurn(game, 'Cathy clues brown to Bob');

		const action = await game.take_action();

		// Alice should play slot 5.
		ExAsserts.objHasProperties(action, { type: ACTION.PLAY, target: game.state.hands[PLAYER.ALICE][4] });
		ExAsserts.cardHasInferences(game.common.thoughts[game.state.hands[PLAYER.ALICE][4]], ['n4']);
	});

	it('plays the correct card after a finesse', async () => {
		const game = setup(HGroup, [
			['xx', 'xx', 'xx', 'xx'],
			['n5', 'b1', 'r2', 'r3'],
			['g3', 'y3', 'r1', 'n1'],
			['n3', 'y1', 'b3', 'g4']
		], {
			level: { min: 1 },
			starting: PLAYER.BOB,
			play_stacks: [0, 0, 0, 0, 2],
			discarded: ['n3'],
			variant: VARIANTS.BROWN,
			clue_tokens: 2, // Make sure Alice doesn't have clues to give.
		});

		takeTurn(game, 'Bob clues brown to Alice (slot 2,3,4)');
		takeTurn(game, 'Cathy clues brown to Bob');
		takeTurn(game, 'Donald plays n3', 'y2');

		const action = await game.take_action();

		// Alice should play slot 4.
		ExAsserts.objHasProperties(action, { type: ACTION.PLAY, target: game.state.hands[PLAYER.ALICE][3] });
		ExAsserts.cardHasInferences(game.common.thoughts[game.state.hands[PLAYER.ALICE][3]], ['n4']);
	});
});

describe('brown tempo clues', () => {
	it('understands a brown tempo clue', async () => {
		const game = setup(HGroup, [
			['xx', 'xx', 'xx', 'xx', 'xx'],
			['g2', 'b1', 'r2', 'r3', 'n5'],
			['g4', 'n1', 'b3', 'g4', 'y3']
		], {
			level: { min: 1 },
			starting: PLAYER.CATHY,
			variant: VARIANTS.BROWN
		});

		takeTurn(game, 'Cathy clues brown to Alice (slots 3,4,5)');
		takeTurn(game, 'Alice clues brown to Bob');
		takeTurn(game, 'Bob clues brown to Alice (slot 3,4,5)');

		takeTurn(game, 'Cathy clues blue to Bob');

		const action = await game.take_action();

		// Alice should play slot 5.
		ExAsserts.objHasProperties(action, { type: ACTION.PLAY, target: game.state.hands[PLAYER.ALICE][4] });
		ExAsserts.cardHasInferences(game.common.thoughts[game.state.hands[PLAYER.ALICE][4]], ['n1']);

		// Slot 2 should not be chop moved.
		assert.equal(game.common.thoughts[game.state.hands[PLAYER.ALICE][1]].status, undefined);
	});
});
