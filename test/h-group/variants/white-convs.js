import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import * as ExAsserts from '../../extra-asserts.js';

import { ACTION, CLUE } from '../../../src/constants.js';
import { PLAYER, VARIANTS, expandShortCard, preClue, setup, takeTurn } from '../../test-utils.js';
import { CARD_STATUS } from '../../../src/basics/Card.js';
import HGroup from '../../../src/conventions/h-group.js';
import { CLUE_INTERP } from '../../../src/conventions/h-group/h-constants.js';
import { get_clue_interp } from '../../../src/conventions/h-group/clue-finder/clue-finder.js';
import { requiredClueAction } from '../../../src/conventions/h-group/advanced/signals.js';
import { getVariant } from '../../../src/variants.js';

import logger from '../../../src/tools/logger.js';

logger.setLevel(logger.LEVELS.ERROR);

describe('loaded play clues', () => {
	const { ALICE, BOB, CATHY, DONALD } = PLAYER;

	/**
	 * @param {number} rank
	 * @param {number} seat
	 * @param {number} redStack
	 * @param {number} whiteStack
	 * @param {number} level
	 */
	function whiteChopPosition(rank, seat, redStack, whiteStack, level) {
		const hands = [
			['g1', 'b2', 'r3', 'g4', 'r5'],
			['y2', 'r1', 'g3', 'b4', 'y5'],
			['g2', 'r2', 'y1', 'b1', `w${rank}`],
			['b1', 'y1', 'g4', 'y4', 'g5']
		];
		return setup(HGroup, hands.map((hand, player) => player === seat ? hand.map(() => 'xx') : hand), {
			ourPlayerIndex: seat,
			level: { min: level, max: level },
			variant: VARIANTS.WHITE,
			clue_tokens: 5,
			play_stacks: [redStack, 0, 0, 0, whiteStack],
			discarded: rank === 3 || rank === 4 ? [redStack === 0 ? `w${rank}` : `b${rank}`] : [],
			init(game) {
				for (const [player, rank] of [[BOB, 1], [CATHY, 2]]) {
					preClue(game, game.state.hands[player][1], [
						{ type: CLUE.COLOUR, value: 0, giver: DONALD },
						{ type: CLUE.RANK, value: rank, giver: DONALD }
					]);
				}
			}
		});
	}

	for (const level of [16, 25]) {
		it(`saves a critical White 3 at H${level} when another player could load the recipient later`, () => {
			for (const seat of [ALICE, BOB, CATHY, DONALD]) {
				const game = whiteChopPosition(3, seat, 0, 0, level);
				const chop = game.state.hands[CATHY].at(-1);
				if (seat === ALICE) {
					const clue = { type: CLUE.RANK, value: 3, target: CATHY };
					assert.equal(get_clue_interp(game, clue, ALICE, {})?.interp, CLUE_INTERP.SAVE);
				}
				takeTurn(game, 'Alice clues 3 to Cathy (slot 5)');
				assert.equal(game.lastMove, CLUE_INTERP.SAVE, `seat ${seat + 1}`);
				assert.ok(game.common.thoughts[chop].inferred.has(expandShortCard('w3')));
				assert.ok(!game.players[CATHY].thinksPlayables(game.state, CATHY).includes(chop));
			}
		});

		it(`plays a White 3 or 4 from chop at H${level} when the recipient is already loaded`, () => {
			for (const [rank, redStack] of [[3, 1], [4, 2]]) {
				for (const seat of [ALICE, BOB, CATHY, DONALD]) {
					const game = whiteChopPosition(rank, seat, redStack, rank - 1, level);
					const chop = game.state.hands[CATHY].at(-1);
					if (seat === ALICE) {
						const clue = { type: CLUE.RANK, value: rank, target: CATHY };
						assert.equal(get_clue_interp(game, clue, ALICE, {})?.interp, CLUE_INTERP.PLAY);
					}
					takeTurn(game, `Alice clues ${rank} to Cathy (slot 5)`);
					assert.equal(game.lastMove, CLUE_INTERP.PLAY, `seat ${seat + 1}, rank ${rank}`);
					assert.ok(game.common.thoughts[chop].inferred.has(expandShortCard(`w${rank}`)));
				}
			}
		});

		it(`keeps rank 2 and 5 saves for loaded players at H${level}`, () => {
			for (const rank of [2, 5]) {
				const game = whiteChopPosition(rank, CATHY, 1, 0, level);
				const chop = game.state.hands[CATHY].at(-1);
				takeTurn(game, `Alice clues ${rank} to Cathy (slot${rank === 2 ? 's 1,2,5' : ' 5'})`);
				assert.equal(game.lastMove, CLUE_INTERP.SAVE);
				assert.ok(game.common.thoughts[chop].inferred.has(expandShortCard(`w${rank}`)));
				assert.ok(!game.players[CATHY].thinksPlayables(game.state, CATHY).includes(chop));
			}
		});
	}

	it('interprets 3 loaded', () => {
		const game = setup(HGroup, [
			['xx', 'xx', 'xx', 'xx', 'xx'],
			['g2', 'b1', 'r2', 'r3', 'g5'],
		], {
			level: { min: 2 },
			discarded: ['w3'],
			starting: PLAYER.BOB,
			variant: VARIANTS.WHITE
		});

		takeTurn(game, 'Bob clues 1 to Alice (slot 2)');
		takeTurn(game, 'Alice clues 5 to Bob');
		takeTurn(game, 'Bob clues 3 to Alice (slot 5)');

		// Since Alice is loaded, this finesses slot 1.
		assert.equal(game.common.thoughts[game.state.hands[PLAYER.ALICE][0]].status, CARD_STATUS.FINESSED);

		takeTurn(game, 'Alice plays r1 (slot 2)');

		// SLot 2 (used to be slot 1) should now be r2.
		ExAsserts.cardHasInferences(game.common.thoughts[game.state.hands[PLAYER.ALICE][1]], ['r2']);
	});
});

describe('three-suit White', () => {
	for (const level of [16, 25]) {
		it(`finesses White 4 through a rank 5 clue at H${level}`, async () => {
			const variant = await getVariant('White (3 Suits)');
			for (const earlyGame of [true, false]) {
				const game = setup(HGroup, [
					['b1', 'r2', 'r3', 'b3', 'b4'],
					['xx', 'xx', 'xx', 'xx', 'xx'],
					earlyGame ? ['b1', 'r1', 'r2', 'b4', 'w5'] : ['b1', 'r1', 'r2', 'w5', 'b4']
				], {
					ourPlayerIndex: PLAYER.BOB,
					variant,
					level: { min: level, max: level },
					play_stacks: [0, 0, 3],
					clue_tokens: 1,
					init: g => { g.state.early_game = earlyGame; }
				});
				const order = game.state.ourHand[0];
				takeTurn(game, 'Alice clues 5 to Cathy');
				assert.equal(game.lastMove, CLUE_INTERP.PLAY);
				ExAsserts.cardHasInferences(game.me.thoughts[order], ['w4']);
				assert.deepEqual(await game.take_action(), { type: ACTION.PLAY, target: order });
			}
		});
	}

	it('does not turn a colour clue on a 5 into a 5 Color Ejection', async () => {
		const game = setup(HGroup, [
			['b1', 'w2', 'b3', 'b4', 'w5'],
			['xx', 'xx', 'xx', 'xx', 'xx'],
			['r5', 'b2', 'w3', 'b3', 'w4']
		], { variant: await getVariant('White (3 Suits)'), ourPlayerIndex: PLAYER.BOB, level: { min: 16 } });

		takeTurn(game, 'Alice clues red to Cathy');
		assert.equal(requiredClueAction(game), undefined);
	});

	it('does not give a 3 Bluff on a White 3 two ranks away', async () => {
		const game = setup(HGroup, [
			['xx', 'xx', 'xx', 'xx', 'xx'],
			['b1', 'r2', 'b2', 'r4', 'b4'],
			['b5', 'w3', 'r2', 'b2', 'r1']
		], { variant: await getVariant('White (3 Suits)'), level: { min: 16 } });
		const clue = { type: CLUE.RANK, value: 3, target: PLAYER.CATHY };
		assert.equal(get_clue_interp(game, clue, PLAYER.ALICE, {}), undefined);
	});
});
