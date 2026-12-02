import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';

import { ACTION, CLUE } from '../../src/constants.js';
import { CARD_STATUS } from '../../src/basics/Card.js';
import HGroup from '../../src/conventions/h-group.js';
import { classifyClue } from '../../src/conventions/h-group/advanced/clue-signals.js';
import { clueContext } from '../../src/conventions/h-group/advanced/clue-context.js';
import { addElimination } from '../../src/conventions/h-group/advanced/elimination.js';
import { requiredClueAction } from '../../src/conventions/h-group/advanced/signals.js';
import { requiredPriorityAction } from '../../src/conventions/h-group/advanced/priority.js';
import { CLUE_INTERP } from '../../src/conventions/h-group/h-constants.js';
import { find_focus_possible } from '../../src/conventions/h-group/clue-interpretation/focus-possible.js';
import { determine_focus } from '../../src/conventions/h-group/hanabi-logic.js';
import logger from '../../src/tools/logger.js';
import { COLOUR, PLAYER, VARIANTS, parseAction, preClue, setup, takeTurn } from '../test-utils.js';

logger.setLevel(logger.LEVELS.ERROR);

const { ALICE, BOB, CATHY, DONALD } = PLAYER;
const { RED, BLUE, GREEN } = COLOUR;
const rank = value => ({ type: CLUE.RANK, value, giver: ALICE });
const color = value => ({ type: CLUE.COLOUR, value, giver: ALICE });

function view(cards, seat, level, options = {}) {
	return setup(HGroup, cards.map((hand, i) => i === seat ? hand.map(() => 'xx') : hand),
		{ ourPlayerIndex: seat, level: { min: level, max: level }, clue_tokens: 7, ...options });
}

function interpretation(game, action) {
	const parsed = parseAction(game.state, action);
	assert.equal(parsed.type, 'clue');
	return classifyClue(game, clueContext(game, parsed));
}

function inference(game, order) {
	return game.common.thoughts[order].inferred.array.map(id => [id.suitIndex, id.rank]);
}

function play(order) {
	return { type: ACTION.PLAY, target: order };
}

describe('level 12 context', () => {
	it('inverts a color focus after explicit negative information, while level 11 stays on chop', () => {
		for (const level of [11, 12]) {
			const game = view([
				['y1', 'r3', 'g3', 'p2', 'y4'],
				['b1', 'g4', 'r4', 'p3', 'b2'],
				['p1', 'b4', 'g5', 'y3', 'r5']
			], CATHY, level, { init: g => {
				const chop = g.common.chop(g.state.hands[BOB]);
				g.common.updateThoughts(chop, draft => {
					draft.possible = draft.possible.subtract({ suitIndex: BLUE, rank: 1 });
					draft.inferred = draft.possible;
				});
			} });
			const action = parseAction(game.state, 'Alice clues blue to Bob');
			assert.equal(action.type, 'clue');
			const { state, common } = game;
			assert.equal(determine_focus(game, state.hands[BOB], common, action.list, ALICE, BOB, action.clue).focus,
				state.hands[BOB][level === 12 ? 0 : 4]);
		}
	});

	it('plays the newer 1 when the old one duplicates it after the early-game discard', async () => {
		const game = view([
			['g4', 'p3', 'p4', 'b3', 'y3'],
			['y5', 'p2', 'b4', 'r4', 'g3'],
			['r1', 'g3', 'g4', 'r1', 'p5']
		], CATHY, 12);
		const [fresh, , , stale] = game.state.ourHand;
		takeTurn(game, 'Alice discards y3', 'y2');
		takeTurn(game, 'Bob clues 1 to Cathy (slots 1,4)');
		assert.equal(game.common.thoughts[stale].trash, true);
		assert.deepEqual(await game.take_action(), play(fresh));
	});
});

describe('level 15 double bluffs', () => {
	const cards = [
		['g3', 'y2', 'b3', 'p4'],
		['b1', 'p4', 'r3', 'y3'],
		['y1', 'g4', 'b3', 'p2'],
		['g2', 'r4', 'p3', 'b4']
	];
	const options = { play_stacks: [1, 0, 0, 0, 0] };

	it('calls both successive blind plays only at or above level 15', async () => {
		const earlier = view(cards, BOB, 14, options);
		assert.equal(interpretation(earlier, 'Alice clues red to Donald'), undefined);
		const bob = view(cards, BOB, 15, options);
		const first = bob.state.ourHand[0];
		takeTurn(bob, 'Alice clues red to Donald');
		assert.deepEqual(await bob.take_action(), play(first));

		const cathy = view(cards, CATHY, 15, options);
		const second = cathy.state.ourHand[0];
		takeTurn(cathy, 'Alice clues red to Donald');
		takeTurn(cathy, 'Bob plays b1', 'p1');
		assert.deepEqual(await cathy.take_action(), play(second));
	});

	it('reads the focus from two revealed plays without reading the recipient’s hand', () => {
		const game = view(cards, DONALD, 16, options);
		const focus = game.state.ourHand[1];
		takeTurn(game, 'Alice clues red to Donald (slot 2)');
		takeTurn(game, 'Bob plays b1', 'p1');
		takeTurn(game, 'Cathy plays y1', 'g1');
		assert.deepEqual(inference(game, focus), [[RED, 4]]);
	});

	it('skips Double Bluff when the next player has no finesse position', () => {
		const bob = view(cards, BOB, 15, { ...options, init: game => {
			for (const order of game.state.ourHand)
				preClue(game, order, [rank(5)]);
		} });
		assert.equal(interpretation(bob, 'Alice clues red to Donald'), undefined);
	});

	it('cancels the two immediate plays when the first player defers', () => {
		const game = view(cards, CATHY, 15, options);
		takeTurn(game, 'Alice clues red to Donald');
		takeTurn(game, 'Bob discards y3', 'p1');
		assert.equal(game.advanced.clues.find(r => r.turn === 1).plan, undefined);
	});

	it('ignores an expired blind-play call even when the original order is still in hand', () => {
		const game = view(cards, BOB, 16, options);
		takeTurn(game, 'Alice clues red to Donald');
		assert.deepEqual(requiredClueAction(game), play(game.state.ourHand[0]));
		const later = game.handle_action({ type: 'turn', num: 9, currentPlayerIndex: BOB });
		assert.equal(requiredClueAction(later), undefined);
	});

	it('uses the second play to remove both misleading suits in a Pestilent Double Bluff', () => {
		const game = view([
			['g3', 'y2', 'b3', 'p4'],
			['g1', 'p4', 'r3', 'y3'],
			['b1', 'g4', 'b3', 'p2'],
			['g2', 'r2', 'p3', 'b4']
		], DONALD, 15);
		const focus = game.state.ourHand[1];
		takeTurn(game, 'Alice clues 2 to Donald (slots 1,2)');
		// The clue focuses on the newer 2 when chop is untouched.
		const actualFocus = game.state.ourHand[0];
		takeTurn(game, 'Bob plays g1', 'p1');
		takeTurn(game, 'Cathy plays b1', 'p1');
		assert.ok(inference(game, actualFocus).length > 0);
		assert.ok(inference(game, actualFocus).every(([suit]) => suit !== GREEN && suit !== BLUE));
		assert.notEqual(actualFocus, focus);
	});
});

describe('level 16 ejection and discharge', () => {
	const cards = [
		['p4', 'b4', 'y3', 'p1', 'g4'],
		['y2', 'r1', 'b2', 'p3', 'b4'],
		['g3', 'y3', 'r5', 'y4', 'g5']
	];

	it('ejects the second finesse position even if a prior slot is clued', async () => {
		const game = view(cards, BOB, 16, { init: g => preClue(g, g.state.ourHand[0], [rank(2)]) });
		const action = 'Alice clues red to Cathy';
		const plan = interpretation(game, action);
		assert.equal(plan?.kind, '5 color ejection');
		takeTurn(game, action);
		assert.deepEqual(await game.take_action(), play(game.state.ourHand[2]));
	});

	it('learns that the color focus is a 5 from the position of the blind-play', () => {
		const game = view(cards, CATHY, 16);
		const focus = game.state.ourHand[2];
		takeTurn(game, 'Alice clues red to Cathy (slot 3)');
		takeTurn(game, 'Bob plays r1', 'g1');
		assert.deepEqual(inference(game, focus), [[RED, 5]]);
	});

	it('prefers a normal finesse when a 5 only needs one blind connection', () => {
		const game = view(cards, BOB, 16, { play_stacks: [3, 0, 0, 0, 0] });
		assert.notEqual(interpretation(game, 'Alice clues red to Cathy')?.kind, '5 color ejection');
	});

	it('discharges unknown trash and preserves useful side touches', () => {
		const game = view([
			['p4', 'r2', 'r3', 'r4', 'g4'],
			['y2', 'g3', 'b2', 'p3', 'b4'],
			['p3', 'r1', 'r5', 'y4', 'g5']
		], CATHY, 16, { play_stacks: [1, 1, 1, 1, 1] });
		const [, focus, side] = game.state.ourHand;
		takeTurn(game, 'Alice clues red to Cathy (slots 2,3)');
		takeTurn(game, 'Bob plays b2', 'g1');
		assert.deepEqual(inference(game, focus), [[RED, 1]]);
		assert.equal(game.common.thoughts[focus].status, CARD_STATUS.CALLED_TO_DC);
		assert.ok(inference(game, side).every(([suit, rank]) => suit === RED && rank > 1));
	});

	it('distinguishes an in-hand duplication from a cross-hand duplicate', () => {
		const cards = [
			['p4', 'b4', 'y3', 'p1', 'g4'],
			['y2', 'g3', 'b1', 'p3', 'b4'],
			['r2', 'r2', 'r4', 'y4', 'g5']
		];
		const game = view(cards, BOB, 16);
		assert.equal(interpretation(game, 'Alice clues red to Cathy')?.kind, 'unknown dupe discharge');

		const receiver = view(cards, CATHY, 16);
		const focus = receiver.state.ourHand[0];
		takeTurn(receiver, 'Alice clues red to Cathy (slots 1,2,3)');
		takeTurn(receiver, 'Bob plays b1', 'g1');
		assert.equal(receiver.common.thoughts[focus].status, CARD_STATUS.CALLED_TO_DC);
	});
});

describe('levels 17–20', () => {
	it('chop moves the tail after a duplicated direct focus plays', () => {
		const game = view([
			['p4', 'b4', 'y4', 'p1', 'g4'],
			['y5', 'r3', 'g4', 'p3', 'b4'],
			['r3', 'r4', 'y3', 'b5', 'g5']
		], BOB, 17, { play_stacks: [2, 2, 2, 2, 2], init: g =>
			preClue(g, g.state.hands[CATHY][0], [rank(3), color(RED)], true) });
		const tail = game.state.ourHand.slice(2);
		takeTurn(game, 'Alice clues 3 to Bob (slot 2)');
		takeTurn(game, 'Bob plays r3 (slot 2)');
		assert.ok(tail.every(o => game.common.thoughts[o].status === CARD_STATUS.CM));
	});

	it('singles out an elimination note by negative information', async () => {
		const game = view([
			['p4', 'b4', 'y4', 'p1', 'g4'],
			['y5', 'g5', 'b4', 'p3', 'p2'],
			['r3', 'r4', 'y3', 'b5', 'g5']
		], BOB, 18, { play_stacks: [1, 0, 0, 0, 0] });
		const old = game.state.ourHand[4];
		addElimination(game, BOB, { suitIndex: RED, rank: 2 }, 'discard elimination', game.state.ourHand.slice(1));
		takeTurn(game, 'Alice clues 5 to Bob (slots 2,3,4)');
		assert.deepEqual(inference(game, old), [[RED, 2]]);
		assert.deepEqual(await game.take_action(), play(old));
	});

	it('pulls the card to the right of a low-score rank 5', async () => {
		const game = view([
			['p4', 'b4', 'y3', 'p1', 'g4'],
			['g1', 'y1', 'g3', 'p3', 'b4'],
			['r5', 'b1', 'y4', 'g5', 'r3']
		], CATHY, 19, { play_stacks: [2, 0, 0, 0, 0] });
		const pulled = game.state.ourHand[1];
		takeTurn(game, 'Alice clues 5 to Cathy (slot 1)');
		takeTurn(game, 'Bob discards b4', 'g3');
		assert.deepEqual(await game.take_action(), play(pulled));
	});

	it('waits for the second play of a clandestine 5 Pull Finesse', async () => {
		const cards = [
			['p4', 'b4', 'y3', 'p1', 'g4'],
			['r1', 'g1', 'g4', 'y4', 'g5'],
			['b4', 'b1', 'b5', 'g2', 'b2']
		];
		const game = view(cards, CATHY, 25, { init: g => { g.state.early_game = false; } });
		const pulled = game.state.ourHand[3];
		takeTurn(game, 'Alice clues 5 to Cathy (slot 3)');
		takeTurn(game, 'Bob plays r1', 'y3');
		assert.equal(game.advanced.clues.find(record => record.plan?.kind === '5 pull clandestine finesse')?.step, 1);
		assert.notDeepEqual(await game.take_action(), play(pulled));
		takeTurn(game, 'Cathy discards b2 (slot 5)');
		takeTurn(game, 'Alice discards g4', 'b3');
		takeTurn(game, 'Bob plays g1', 'r3');
		assert.deepEqual(inference(game, pulled), [[GREEN, 2]]);
		assert.ok(game.me.thinksPlayables(game.state, CATHY).includes(pulled));
	});

	it('allows the second blind play of a 5 Pull Double Finesse after the target', async () => {
		const cards = [
			['p4', 'b4', 'r3', 'p1'],
			['y1', 'g1', 'g4', 'g5'],
			['b4', 'b5', 'y3', 'b2'],
			['y2', 'r4', 'p3', 'p2']
		];
		const options = { init: g => { g.state.early_game = false; } };
		const bob = view(cards, BOB, 25, options);
		assert.equal(interpretation(bob, 'Alice clues 5 to Cathy')?.kind, '5 pull double finesse');
		takeTurn(bob, 'Alice clues 5 to Cathy');
		assert.deepEqual(await bob.take_action(), play(bob.state.ourHand[0]));

		const cathy = view(cards, CATHY, 25, options);
		const pulled = cathy.state.ourHand[2];
		takeTurn(cathy, 'Alice clues 5 to Cathy (slot 2)');
		takeTurn(cathy, 'Bob plays y1', 'p3');
		assert.notDeepEqual(await cathy.take_action(), play(pulled));
		takeTurn(cathy, 'Cathy discards b2 (slot 4)');
		takeTurn(cathy, 'Donald plays y2', 'r4');
		assert.ok(cathy.me.thinksPlayables(cathy.state, CATHY).includes(pulled));
	});

	it('uses a second-position play for a low-score number 5 ejection', async () => {
		const game = view([
			['p4', 'b4', 'y3', 'p1', 'g4'],
			['p3', 'r1', 'g3', 'p3', 'b4'],
			['r5', 'r3', 'y1', 'g1', 'g4']
		], BOB, 19);
		assert.equal(interpretation(game, 'Alice clues 5 to Cathy')?.kind, '5 number ejection');
		takeTurn(game, 'Alice clues 5 to Cathy');
		assert.deepEqual(await game.take_action(), play(game.state.ourHand[1]));
	});

	it('does not turn a rank 5 save on chop into a 5 pull', () => {
		const game = view([
			['p4', 'b4', 'y3', 'p1', 'g4'],
			['p3', 'r1', 'g3', 'p3', 'b4'],
			['r4', 'r3', 'y1', 'g1', 'r5']
		], BOB, 19);
		assert.equal(interpretation(game, 'Alice clues 5 to Cathy'), undefined);
	});

	it('reserves low-score rank 5 for special meanings while allowing colour and normal-score plays', () => {
		for (const [level, stacks, allowed] of /** @type {[number, number[], boolean][]} */ ([
			[18, [4, 0, 0, 0, 0], true],
			[19, [4, 0, 0, 0, 0], false],
			[19, [4, 2, 2, 2, 0], true]
		])) {
			const game = view([
				['p4', 'b4', 'y3', 'p1', 'g4'],
				['r5', 'b3', 'y3', 'g3', 'p2'],
				['g4', 'b4', 'r3', 'p3', 'y3']
			], ALICE, level, { play_stacks: stacks, init: g => {
				g.state.early_game = false;
				preClue(g, g.state.hands[BOB][0], [rank(5)]);
			} });
			const rankFive = parseAction(game.state, 'Alice clues 5 to Bob');
			const red = parseAction(game.state, 'Alice clues red to Bob');
			assert.equal(rankFive.type, 'clue');
			assert.equal(red.type, 'clue');
			for (const [action, expected] of /** @type {const} */ ([[rankFive, allowed], [red, true]])) {
				const { state, common } = game;
				const focus = determine_focus(game, state.hands[BOB], common, action.list, ALICE, BOB, action.clue);
				const possible = find_focus_possible(game, action, focus, new Set(), false, focus.focus_interp);
				assert.equal(possible.some(fp => fp.suitIndex === RED && fp.rank === 5 && fp.interp === CLUE_INTERP.PLAY),
					expected, `level ${level} score ${state.score} clue ${action.clue.type}`);
			}
		}
	});

	it('does not propose a 5 Pull when the visible next-seat card cannot play', () => {
		const game = view([
			['p4', 'b4', 'y3', 'p1', 'g4'],
			['r5', 'g3', 'b4', 'y4', 'p2'],
			['g1', 'y1', 'b3', 'b4', 'r4']
		], ALICE, 19);
		assert.equal(interpretation(game, 'Alice clues 5 to Bob'), undefined);
	});

	it('gives the next seat an out-of-order fix before the original focus is played', async () => {
		const game = view([
			['y2', 'g2', 'b3', 'p3', 'g4'],
			['p3', 'r2', 'g3', 'g5', 'b4'],
			['r4', 'r1', 'r2', 'r3', 'y1']
		], BOB, 20);
		takeTurn(game, 'Alice clues red to Cathy');
		assert.deepEqual(await game.take_action(), { type: ACTION.RANK, target: CATHY, value: 4 });
	});
});

describe('levels 21–25', () => {
	it('ignites a new trash clue when the giver and recipient both know the rank is trash', () => {
		const game = view([
			['y3', 'g4', 'b3', 'r5'],
			['r2', 'y2', 'g3', 'b5'],
			['g2', 'b2', 'p4', 'y4'],
			['r1', 'y1', 'g1', 'p1']
		], ALICE, 21, { play_stacks: [1, 1, 1, 1, 1], init: g => { g.state.early_game = false; } });
		assert.equal(interpretation(game, 'Alice clues 1 to Donald')?.kind, 'trash double ignition');
	});

	it('replays a known playable to ignite two blind plays outside a stall', async () => {
		const game = view([
			['y2', 'g2', 'b3', 'p3'],
			['p1', 'r2', 'g3', 'g5'],
			['r4', 'r3', 'g1', 'y4'],
			['y1', 'b1', 'r2', 'p5']
		], BOB, 21, { init: g => {
			g.state.early_game = false;
			preClue(g, g.state.hands[CATHY][2], [rank(1), color(GREEN)], true);
		} });
		assert.equal(interpretation(game, 'Alice clues green to Cathy')?.kind, 'replay double ignition');
		game.state.clue_tokens = 8;
		game.state.turn_count = 4;
		assert.equal(interpretation(game, 'Alice clues green to Cathy'), undefined);
		game.state.clue_tokens = 7;
		game.state.turn_count = 1;
		assert.equal(interpretation(game, 'Alice clues 1 to Cathy')?.kind, 'replay double ignition');
		takeTurn(game, 'Alice clues 1 to Cathy');
		assert.deepEqual(await game.take_action(), play(game.state.ourHand[0]));
	});

	it('echo screams past a loaded player to a critical chop', () => {
		const game = view([
			['b2', 'g4', 'p3', 'p4'],
			['p1', 'r2', 'g3', 'g4'],
			['r4', 'r3', 'g2', 'y5'],
			['y2', 'b4', 'r2', 'b3']
		], DONALD, 22, { clue_tokens: 0, play_stacks: [0, 0, 0, 1, 0], init: g => {
			preClue(g, g.state.hands[ALICE][0], [rank(2), color(BLUE)], true);
			preClue(g, g.state.hands[BOB][0], [rank(1), color(COLOUR.PURPLE)], true);
		} });
		const bob = game.state.hands[BOB][3];
		const cathy = game.state.hands[CATHY][3];
		takeTurn(game, 'Alice discards p4', 'b5');
		assert.equal(game.common.thoughts[bob].status, CARD_STATUS.CM);
		assert.equal(game.common.thoughts[cathy].status, CARD_STATUS.CM);
	});

	it('uses the fourth position for a charm only when double bluffing is unavailable', async () => {
		const game = view([
			['b3', 'g4', 'p3', 'p4'],
			['p1', 'r2', 'g3', 'b1'],
			['r4', 'y3', 'g2', 'y5'],
			['y2', 'b4', 'b2', 'b3']
		], BOB, 23);
		takeTurn(game, 'Alice clues 4 to Cathy');
		assert.deepEqual(await game.take_action(), play(game.state.ourHand[3]));
	});

	it('converts a trash finesse off chop into a chop move', () => {
		const game = view([
			['p4', 'g4', 'g3', 'p3', 'y3'],
			['r2', 'b3', 'p4', 'b4', 'p5'],
			['g4', 'p3', 'b4', 'b2', 'y5']
		], CATHY, 24, { play_stacks: [1, 2, 2, 2, 2] });
		const chop = game.state.ourHand[4];
		takeTurn(game, 'Alice clues 2 to Cathy (slot 4)');
		takeTurn(game, 'Bob plays r2', 'p1');
		assert.equal(game.common.thoughts[chop].status, CARD_STATUS.CM);
	});

	it('reads a higher-rank play with lower Priority as a prompt', async () => {
		const game = view([
			['r1', 'b2', 'g4', 'p3', 'y3'],
			['b3', 'y3', 'p4', 'b4', 'p5'],
			['g4', 'p3', 'b4', 'y4', 'y5']
		], BOB, 25, { play_stacks: [0, 0, 0, 1, 0], init: g => {
			preClue(g, g.state.hands[ALICE][0], [rank(1), color(RED)], true);
			preClue(g, g.state.hands[ALICE][1], [rank(2), color(BLUE)], true);
			preClue(g, g.state.ourHand[0], [rank(3)]);
			preClue(g, g.state.ourHand[1], [rank(3)]);
		} });
		takeTurn(game, 'Alice plays b2', 'g1');
		assert.deepEqual(await game.take_action(), play(game.state.ourHand[0]));
		// A competing copy has already supplied the successor.
		game.state.play_stacks[BLUE] = 3;
		assert.equal(requiredPriorityAction(game), undefined);
	});
});

describe('focus and signal lifetime', () => {
	it('does not find chop-move candidates on a clue that only retouches a card', () => {
		const game = view([
			['p4', 'b4', 'y3', 'p1', 'g4'],
			['r2', 'b3', 'y3', 'g3', 'p2'],
			['g4', 'b4', 'r3', 'p3', 'y3']
		], ALICE, 25, { init: g => preClue(g, g.state.hands[BOB][0], [color(RED)]) });
		const action = parseAction(game.state, 'Alice clues red to Bob');
		assert.equal(action.type, 'clue');
		const ctx = clueContext(game, action);
		assert.equal(ctx.repeated, true);
		assert.deepEqual(ctx.chopMove, []);
	});

	it('applies Pink Promise to the 5 one away from chop at the ordinary level', () => {
		const game = view([
			['i4', 'b4', 'y3', 'i1', 'g4'],
			['r5', 'y3', 'b3', 'i5', 'g4'],
			['b2', 'y4', 'b4', 'b1', 'g5']
		], BOB, 16, { variant: VARIANTS.PINK, init: g => { g.state.early_game = false; } });
		const [newer, , , promised, chop] = game.state.ourHand;
		takeTurn(game, 'Alice clues 5 to Bob (slots 1,4)');
		assert.equal(game.lastMove, CLUE_INTERP.CM_5);
		assert.equal(game.common.thoughts[chop].status, CARD_STATUS.CM);
		assert.ok(inference(game, promised).every(([, rank]) => rank === 5));
		assert.ok(inference(game, newer).some(([, rank]) => rank !== 5));
	});

	it('promises the older touched Pink 5 in the pull and plays the pulled card', async () => {
		const game = view([
			['i4', 'b4', 'y3', 'i2', 'g4'],
			['r5', 'i5', 'b1', 'y3', 'g4'],
			['g1', 'y1', 'g3', 'b3', 'b4']
		], BOB, 19, { variant: VARIANTS.PINK });
		const [newer, promised, pulled] = game.state.ourHand;
		takeTurn(game, 'Alice clues 5 to Bob (slots 1,2)');
		assert.equal(game.advanced.clues.at(-1).plan.kind, '5 pull');
		assert.ok(inference(game, promised).every(([, rank]) => rank === 5));
		assert.ok(inference(game, newer).some(([, rank]) => rank !== 5));
		assert.deepEqual(await game.take_action(), play(pulled));
	});
});


describe('card review and additional interactions', () => {
	it('explains a failed play on the removed card and marks the play it expected', () => {
		const game = view([
			['p4', 'g4', 'g3', 'p3', 'y3'],
			['b2', 'g4', 'p4', 'b4', 'p5'],
			['g5', 'p3', 'r4', 'y2', 'y5']
		], ALICE, 1, { play_stacks: [0, 0, 0, 1, 0] });
		const [wanted, wrong] = game.state.hands[BOB];
		takeTurn(game, 'Alice clues 2 to Bob');
		takeTurn(game, 'Bob bombs g4', 'r1');
		assert.match(game.notes[wrong].full, /Bob misplayed g4.*needed g1/);
		assert.match(game.notes[wanted].full, /Alice|Expected play|I expected Bob/);
		assert.match(game.notes[wanted].full, /I expected Bob to play this here/);
	});

	it('keeps a normal prompt or delayed connection ahead of a possible Pestilent Double Bluff', () => {
		const game = view([
			['g3', 'y2', 'b3', 'p4', 'y4'],
			['p4', 'b1', 'r3', 'y3', 'p3'],
			['y1', 'b2', 'g3', 'y3', 'g4']
		], BOB, 25, { init: g => {
			const hand = g.state.ourHand;
			preClue(g, hand[1], [color(BLUE), rank(1)]);
		} });
		assert.equal(interpretation(game, 'Alice clues 2 to Cathy'), undefined);
	});

	it('plays through a Blaze Discard at the shared finesse index', async () => {
		const cards = [
			['r2', 'p4', 'g3', 'p3', 'g4'],
			['y3', 'b2', 'g4', 'p2', 'y4'],
			['g1', 'r2', 'p3', 'b4', 'g5']
		];
		const options = { play_stacks: [1, 1, 1, 1, 1], init: g =>
			preClue(g, g.state.hands[ALICE][0], [rank(2), color(RED)], true) };
		const bob = view(cards, BOB, 23, options);
		takeTurn(bob, 'Alice discards r2', 'r4');
		assert.deepEqual(await bob.take_action(), play(bob.state.ourHand[1]));

		const cathy = view(cards, CATHY, 23, options);
		takeTurn(cathy, 'Alice discards r2', 'r4');
		takeTurn(cathy, 'Bob plays b2', 'p1');
		assert.deepEqual(inference(cathy, cathy.state.ourHand[1]), [[RED, 2]]);
		assert.deepEqual(await cathy.take_action(), play(cathy.state.ourHand[1]));
	});

	it('retains the settings marker and latest note at the server length limit', async () => {
		const { boundedNote } = await import('../../src/conventions/h-group/review-notes.js');
		const info = '[INFO: v1.13.0-hgroup25, HGroup25]';
		const note = boundedNote([info, ...Array.from({ length: 20 }, (_, turn) => `T${turn} Expected play from the previous clue`)].join(' | '));
		assert.ok([...note].length <= 300);
		assert.ok(note.startsWith(info));
		assert.match(note, /T19 Expected play/);
	});

	it('selects a legal opening at every configured level', async () => {
		for (let level = 1; level <= 25; level++) {
			const game = view([
				['y2', 'b3', 'r3', 'g4', 'p3'],
				['r1', 'g2', 'b4', 'p4', 'y3'],
				['b1', 'g1', 'b2', 'p3', 'y4']
			], ALICE, level);
			const action = await game.take_action();
			assert.equal(game.level, level);
			assert.ok((action.type === ACTION.COLOUR || action.type === ACTION.RANK), `Level ${level} has an available play clue`);
			const type = action.type === ACTION.RANK ? CLUE.RANK : CLUE.COLOUR;
			assert.ok(game.state.allValidClues(action.target).some(clue => clue.type === type && clue.value === action.value));
		}
	});
});

describe('additional convention precedence', () => {
	it('keeps a low-score number discharge separate from a pull after the third-position response', () => {
		const game = view([
			['p4', 'b4', 'y3', 'p1', 'g4'],
			['y2', 'g3', 'b2', 'p3', 'b4'],
			['b5', 'r1', 'g2', 'g4', 'y1']
		], CATHY, 19, { play_stacks: [1, 1, 1, 1, 1], init: g => {
			g.state.early_game = false;
		} });
		const pulled = game.state.ourHand[1];
		takeTurn(game, 'Alice clues 5 to Cathy (slot 1)');
		takeTurn(game, 'Bob plays b2', 'r3');
		assert.ok(inference(game, pulled).every(([, rank]) => rank === 1));
		assert.equal(game.common.thoughts[pulled].trash, true);
	});

	it('finesse positions skip a 5-number-ejected card for a card that was already playable', () => {
		const game = view([
			['p4', 'b4', 'y3', 'p1', 'g4'],
			['p3', 'r1', 'g3', 'p3', 'b4'],
			['r5', 'r3', 'y1', 'g1', 'g4']
		], CATHY, 19, { init: g => { g.state.early_game = false; } });
		const [five, pushed, next] = game.state.ourHand;
		takeTurn(game, 'Alice clues 5 to Cathy (slot 1)');
		takeTurn(game, 'Bob plays r1', 'p1');
		assert.equal(game.common.thoughts[pushed].status, CARD_STATUS.CM);
		assert.equal(game.common.find_finesse(game.state, CATHY, [], [], { suitIndex: BLUE, rank: 1 }), next);
		assert.equal(game.common.find_finesse(game.state, CATHY, [], [], { suitIndex: RED, rank: 3 }), pushed);
		assert.ok(game.state.deck[five].clued);
	});

	it('interprets a rank 5 just left of chop as chop move ignition once Bob reacts', async () => {
		const game = view([
			['y4', 'p3', 'g4', 'p4', 'p2'],
			['r4', 'y3', 'g3', 'b3', 'r2'],
			['b4', 'g3', 'b4', 'b5', 'b1']
		], CATHY, 21, { play_stacks: [3, 0, 0, 0, 0], init: g => { g.state.early_game = false; } });
		const chop = game.state.ourHand[4];
		takeTurn(game, 'Alice clues 5 to Cathy (slot 4)');
		assert.equal(game.common.thoughts[chop].status, CARD_STATUS.CM);
		takeTurn(game, 'Bob plays r4', 'p1');
		assert.equal(game.common.thoughts[chop].status, CARD_STATUS.FINESSED);
		assert.deepEqual(await game.take_action(), play(chop));
	});

	it('uses the rank fix to preserve the original out-of-order focus', async () => {
		const game = view([
			['y2', 'g2', 'b3', 'p3', 'g4'],
			['p3', 'r2', 'g3', 'g5', 'b4'],
			['r4', 'r1', 'r2', 'r3', 'y1']
		], CATHY, 20);
		const [focus, first] = game.state.ourHand;
		takeTurn(game, 'Alice clues red to Cathy (slots 1,2,3,4)');
		takeTurn(game, 'Bob clues 4 to Cathy (slot 1)');
		assert.deepEqual(inference(game, focus), [[RED, 4]]);
		assert.deepEqual(inference(game, first), [[RED, 1]]);
		assert.deepEqual(await game.take_action(), play(first));
	});

	it('loads the real successor from off finesse position without playing the old position', async () => {
		const cards = [
			['r2', 'b2', 'g4', 'p3', 'y3'],
			['r4', 'g2', 'p4', 'b4', 'p5'],
			['y4', 'y3', 'r1', 'g3', 'b3']
		];
		const options = { play_stacks: [1, 0, 0, 1, 0], init: g => {
			preClue(g, g.state.hands[ALICE][0], [rank(2), color(RED)], true);
			preClue(g, g.state.hands[ALICE][1], [rank(2), color(BLUE)], true);
		} };
		const bob = view(cards, BOB, 25, options);
		takeTurn(bob, 'Alice plays b2', 'g1');
		const load = await bob.take_action();
		assert.equal(load.target, CATHY);
		assert.ok(load.type === ACTION.RANK && load.value === 3 || load.type === ACTION.COLOUR && load.value === BLUE);

		const cathy = view(cards, CATHY, 25, options);
		const chop = cathy.state.ourHand[4];
		takeTurn(cathy, 'Alice plays b2', 'g1');
		takeTurn(cathy, 'Bob clues 3 to Cathy (slots 2,4,5)');
		assert.deepEqual(inference(cathy, chop), [[BLUE, 3]]);
		assert.deepEqual(await cathy.take_action(), play(chop));
	});
});

describe('out-of-order follow-up', () => {
	it('waits for a reverse connection before giving the fix', async () => {
		const game = view([
			['p3', 'y2', 'g4', 'p4', 'b4'],
			['r3', 'r2', 'g3', 'p4', 'y4'],
			['r1', 'b3', 'y3', 'g4', 'b4']
		], ALICE, 20);
		takeTurn(game, 'Alice clues red to Bob');
		takeTurn(game, 'Bob discards y4', 'p1');
		takeTurn(game, 'Cathy plays r1', 'g2');
		assert.deepEqual(await game.take_action(), { type: ACTION.RANK, target: BOB, value: 2 });
	});

	it('rules out the immediately playable identity on side touches after an unrelated blind play', () => {
		const game = view([
			['p4', 'b4', 'y3', 'p1', 'g4'],
			['g1', 'y3', 'b4', 'p3', 'b2'],
			['p3', 'r4', 'r5', 'y4', 'g5']
		], CATHY, 20, { play_stacks: [2, 0, 0, 0, 0] });
		const side = game.state.ourHand[2];
		takeTurn(game, 'Alice clues red to Cathy (slots 2,3)');
		takeTurn(game, 'Bob plays g1', 'b1');
		assert.ok(inference(game, side).length > 0);
		assert.ok(inference(game, side).every(([, rank]) => rank !== 3));
	});
});
