import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ACTION, CLUE } from '../../src/constants.js';
import { CARD_STATUS } from '../../src/basics/Card.js';
import HGroup from '../../src/conventions/h-group.js';
import { requiredPriorityAction } from '../../src/conventions/h-group/advanced/priority.js';
import { determine_playable_card } from '../../src/conventions/h-group/action-helper.js';
import { COLOUR, PLAYER, setup, takeTurn } from '../test-utils.js';
import logger from '../../src/tools/logger.js';

logger.setLevel(logger.LEVELS.ERROR);

/**
 * @param {string} chop
 * @param {number} [level]
 */
function blueFinesse(chop, level = 10) {
	const game = setup(HGroup, [
		['xx', 'xx', 'xx', 'xx'],
		['p4', 'g2', 'g4', chop],
		['p4', 'b2', 'b3', 'y4'],
		['b4', 'y2', 'b3', 'r4']
	], { level: { min: level, max: level }, starting: PLAYER.DONALD, clue_tokens: 5 });
	takeTurn(game, 'Donald clues blue to Cathy');
	const [order] = game.state.ourHand;
	assert.ok(determine_playable_card(game, game.me.thinksPlayables(game.state, PLAYER.ALICE))[0].includes(order));
	return { game, order };
}

test('a ready finesse precedes a routine 2 save', async () => {
	const { game, order } = blueFinesse('r2');
	assert.deepEqual(await game.take_action(), { type: ACTION.PLAY, target: order });
});

test('an imminent 5 save can defer a certain finesse', async () => {
	const { game, order } = blueFinesse('p5');
	assert.equal(game.me.thoughts[order].status, CARD_STATUS.FINESSED);
	assert.deepEqual(await game.take_action(), { type: ACTION.RANK, target: PLAYER.BOB, value: 5 });
});

test('a ready finesse still plays during the final round', async () => {
	const { game, order } = blueFinesse('r2');
	game.state.cardsLeft = 0;
	game.state.endgameTurns = 2;
	assert.deepEqual(await game.take_action(), { type: ACTION.PLAY, target: order });
});

test('a pending Load Clue cannot defer a ready finesse', async () => {
	const { game, order } = blueFinesse('r2', 25);
	const { ALICE, BOB, DONALD } = PLAYER;
	const { GREEN } = COLOUR;
	const targetOrder = game.state.hands[BOB][1];
	const clue = { type: CLUE.COLOUR, value: GREEN };
	game.state.play_stacks[GREEN] = 1;
	game.advanced.priority.push({ turn: game.state.turn_count - 1, giver: DONALD, seat: BOB, order: targetOrder,
		id: { suitIndex: GREEN, rank: 2 }, kind: 'load clue', loadBy: ALICE,
		load: { type: 'clue', clue, target: BOB, giver: ALICE, list: game.state.clueTouched(game.state.hands[BOB], clue) } });
	assert.deepEqual(requiredPriorityAction(game), { type: ACTION.COLOUR, target: BOB, value: GREEN });
	assert.deepEqual(await game.take_action(), { type: ACTION.PLAY, target: order });
});
