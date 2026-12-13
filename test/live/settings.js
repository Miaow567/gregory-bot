import assert from 'node:assert/strict';
import { test } from 'node:test';

import { parseHGroupLevel, parseSettingsCommand, parseSettingsFromNote } from '../../src/tools/settings.ts';
import { engineAction } from '../../src/live/protocol.ts';
import { CLUE } from '../../src/constants.js';
import { getLiveVariant } from '../../src/variants.js';

test('level commands and reconnect notes accept every integer 1–25', () => {
	for (let level = 1; level <= 25; level++) {
		const settings = { convention: 'HGroup', level };
		assert.deepEqual(parseSettingsCommand(['HGroup', String(level)]), settings);
		assert.deepEqual(parseSettingsCommand([String(level)]), settings);
		assert.deepEqual(parseSettingsFromNote(`[INFO: v1.13.0-hgroup25, HGroup${level}] | T1 played`), settings);
	}
	for (const invalid of ['0', '26', '3.5', '1e1', 'foo', 'Infinity', 'NaN', '0x10', '']) {
		assert.equal(parseHGroupLevel(invalid), undefined);
		assert.equal(parseSettingsCommand(['HGroup', invalid]), undefined);
	}
	assert.equal(parseSettingsFromNote('[INFO: v1.13.0-hgroup25, HGroup999]'), undefined);
	assert.equal(parseSettingsFromNote('[INFO: invalid'), undefined);
});

test('modern game events preserve clue touches, card orders, hidden draws and misplays', () => {
	assert.deepEqual(engineAction({ type: 'clue', playerIndex: 1, receiverIndex: 0, orders: [2, 4], clue: { type: 'color', color: 0 } }),
		{ type: 'clue', giver: 1, target: 0, list: [2, 4], clue: { type: CLUE.COLOUR, value: 0 } });
	assert.deepEqual(engineAction({ type: 'draw', playerIndex: 0, order: 14 }),
		{ type: 'draw', playerIndex: 0, order: 14, suitIndex: -1, rank: -1 });
	assert.deepEqual(engineAction({ type: 'misplay', playerIndex: 2, order: 11, identity: { suitIndex: 3, rank: 5 } }),
		{ type: 'discard', failed: true, playerIndex: 2, order: 11, suitIndex: 3, rank: 5 });
});

test('live variant IDs allow renamed variants and still validate the advertised rules', async () => {
	const white = { id: 22, name: 'White', recipe: 'r-y-g-b-wh', suits: ['Red', 'Yellow', 'Green', 'Blue', 'White'] };
	assert.equal((await getLiveVariant(white)).name, 'White (5 Suits)');
	assert.equal((await getLiveVariant({ name: 'White (5 Suits)' })).id, 22);
	await assert.rejects(getLiveVariant({ ...white, stackSize: 4 }), /Unsupported variant rules/);
	await assert.rejects(getLiveVariant({ ...white, recipe: 'r-y-g-b-wh:2' }), /catalog differs/);
	await assert.rejects(getLiveVariant({ ...white, suits: white.suits.toReversed() }), /catalog differs/);
});
