import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { cardCount, cardTouched, getVariant, hasInvertedSuit, isInverted } from '../../src/variants.js';
import { CLUE } from '../../src/constants.js';

const names = ['gregory-bot-1', 'gregory-bot-2', 'gregory-bot-3'];
const tableId = 21;
const table = { tableId, playerNames: names, passwordProtected: false, owner: { username: names[0], userId: 1 },
	phase: { type: 'pregame' } };

test('level-25 launcher starts three Gregory processes with independent notes', { timeout: 45_000 }, t =>
	playOpening(t, 25));

test('level-16 setup uses the existing credentials for all three bots', { timeout: 45_000 }, t =>
	playOpening(t, 16));

for (const variant of ['Rainbow', 'Black', 'Pink', 'Brown', 'Omni', 'Orange', 'White']) {
	for (const suits of variant === 'White' ? [3, 4, 5, 6] : [5, 6]) {
		const name = `${variant} (${suits} Suits)`;
		test(`three level-16 bots play ${name} over WebSocket`, { timeout: 45_000 }, t => playOpening(t, 16, name));
		test(`three level-25 bots play ${name} over WebSocket`, { timeout: 45_000 }, t => playOpening(t, 25, name));
	}
}

/**
 * @param {import('node:test').TestContext} t
 * @param {16 | 25} level
 * @param {string} [variantName]
 */
async function playOpening(t, level, variantName = 'No Variant') {
	const bootstrap = variantName === 'No Variant';
	const variant = await getVariant(variantName);
	if (variantName === 'White (3 Suits)')
		Object.assign(variant, { recipe: 'r-y-wh', suits: ['Red', 'Yellow', 'White'], shortForms: ['r', 'y', 'w'] });
	else if (variantName === 'White (4 Suits)')
		Object.assign(variant, { recipe: 'r-y-g-wh', suits: ['Red', 'Yellow', 'Green', 'White'], shortForms: ['r', 'y', 'g', 'w'] });
	const { id, recipe, suits } = variant;
	const wireVariant = { id, recipe, suits, name: variantName.replace(/ \(5 Suits\)$/, '') };
	const special = variant.shortForms.at(-1);
	const first = [`${special}2`, 'r1', 'b3', 'y2', 'g4', 'y4', 'b1', 'r2', 'g1', `${special}1`, `${special}5`, 'g2', 'y1', 'r3', 'b2'];
	const substitute = { y: 'r', g: 'r', b: 'y' };
	const deck = first.map(([suit, rank]) => ({
		suitIndex: variant.shortForms.indexOf(variant.shortForms.includes(suit) ? suit : substitute[suit]),
		rank: Number(rank)
	}));
	for (let suitIndex = 0; suitIndex < variant.suits.length; suitIndex++) {
		for (let rank = 1; rank <= 5; rank++) {
			const id = { suitIndex, rank };
			const copies = cardCount(variant, id) - deck.filter(card => card.suitIndex === suitIndex && card.rank === rank).length;
			deck.push(...Array.from({ length: copies }, () => id));
		}
	}
	const hands = names.map((_, i) => Array.from({ length: 5 }, (__, j) => i * 5 + j).reverse());
	const stacks = variant.suits.map(() => 0);
	let nextDraw = 15, turn = 0, clues = 8, active = 0;
	let connected = 0, confirmed = 0, loaded = 0;
	let output = '';
	const moves = [];
	const sockets = new Map();
	const submittedNotes = new Map();
	const server = createServer(async (req, res) => {
		try {
			assert.equal(req.url, '/login');
			assert.equal(req.method, 'POST');
			let body = '';
			for await (const chunk of req)
				body += chunk;
			const form = new URLSearchParams(body);
			const seat = names.indexOf(form.get('username'));
			assert.ok(seat >= 0);
			assert.equal(form.get('client'), 'bot');
			assert.equal(form.get('password'), `fixture-${seat}`);
			assert.equal(form.get('createAccount'), null);
			res.writeHead(200, { 'Set-Cookie': `mock-session=${seat}; HttpOnly` });
			res.end('{}');
		}
		catch {
			res.writeHead(400);
			res.end();
		}
	});
	const wss = new WebSocketServer({ server });
	const emit = (seat, event, data) => sockets.get(seat).send(JSON.stringify({ event, data }));
	const ack = (seat, reply, data) => sockets.get(seat).send(JSON.stringify({ reply, data }));
	/**
	 * @param {number} seat
	 * @param {number} order
	 * @param {number} playerIndex
	 * @returns {import('../../src/live/protocol.ts').GameEvent}
	 */
	const noteFor = (seat, order, playerIndex) => ({
		type: 'draw', order, playerIndex, ...(seat !== playerIndex ? { identity: deck[order] } : {})
	});
	const sendLevel = seat => emit(seat, 'chat', {
		text: bootstrap ? '/settings' : `/level ${level}`, kind: { type: 'private', recipient: names[seat], author: { type: 'user', username: 'Operator' } }
	});

	t.after(async () => {
		for (const ws of wss.clients)
			ws.terminate();
		wss.close();
		await new Promise(resolve => server.close(resolve));
	});

	const run = Promise.withResolvers();
	wss.on('connection', (socket, req) => {
		try {
			assert.equal(req.url, '/ws?client=bot');
			assert.match(req.headers.cookie, /^mock-session=[0-2]$/);
			const seat = Number(req.headers.cookie.at(-1));
			sockets.set(seat, socket);
			connected++;
			emit(seat, 'welcome', { username: names[seat], userId: seat + 1, playingAtTables: [], users: [], tables: [table] });
			if (connected === 3)
			{for (const i of sockets.keys())
				sendLevel(i);}

			socket.on('message', raw => {
				try {
					const { id, request, data } = JSON.parse(raw.toString());
					assert.ok(Number.isInteger(id) && id > 0);
					if (request === 'chatPm') {
						assert.ok(data.text.includes(`HGroup${level} conventions`));
						assert.equal(data.recipient, 'Operator');
						ack(seat, id);
						if (++confirmed === 3)
						{for (const i of sockets.keys())
							emit(i, 'tableJoined', { tableId, stage: 'justStarted' });}
						return;
					}
					assert.equal(data.tableId, tableId);
					switch (request) {
						case 'gameInitLoad':
							ack(seat, id, { playerNames: names, mode: { type: 'playing', ourPlayerIndex: seat },
								variant: { variant: wireVariant }, options: {}, characters: [] });
							break;
						case 'gameStateLoad': {
							const events = hands.flatMap((hand, playerIndex) =>
								hand.toReversed().map(order => noteFor(seat, order, playerIndex)));
							events.push({ type: 'turn', turn: 0, currentPlayerIndex: 0 });
							emit(seat, 'gameState', { tableId, events, notes: [], phase: { type: 'playing', pause: { pausingPlayerIndex: 0 } } });
							ack(seat, id);
							break;
						}
						case 'gameLoaded':
							ack(seat, id);
							if (++loaded === 3)
							{for (const i of sockets.keys())
								emit(i, 'pause', { tableId, queued: false });}
							break;
						case 'note':
							assert.ok(Number.isInteger(data.order));
							assert.ok([...data.text].length <= 300);
							submittedNotes.set(`${seat}:${data.order}`, data.text);
							ack(seat, id);
							if (moves.length >= 8 && noteChecks())
								run.resolve();
							break;
						case 'playerAction': {
							ack(seat, id);
							if (moves.length === 8)
								return;
							assert.equal(seat, active);
							const move = data.action;
							moves.push({ seat, move });
							/** @type {import('../../src/live/protocol.ts').GameEvent[]} */
							const events = [];
							if (move.type === 'clue') {
								assert.notEqual(move.receiverIndex, seat);
								assert.ok(clues > 0);
								clues--;
								const clue = move.clue.type === 'rank' ? { type: CLUE.RANK, value: move.clue.rank }
									: { type: CLUE.COLOUR, value: move.clue.color };
								const orders = hands[move.receiverIndex].filter(order => cardTouched(deck[order], variant, clue));
								assert.ok(orders.length > 0);
								events.push({ type: 'clue', clue: move.clue, playerIndex: seat, receiverIndex: move.receiverIndex, orders });
							}
							else {
								assert.ok(move.type === 'play' || move.type === 'discard');
								assert.ok(hands[seat].includes(move.order));
								hands[seat].splice(hands[seat].indexOf(move.order), 1);
								const id = deck[move.order];
								const plays = (move.type === 'play') !== isInverted(variant, id);
								if (move.type === 'discard' && !hasInvertedSuit(variant))
									assert.ok(clues < 8);
								if (plays) {
									assert.equal(id.rank, stacks[id.suitIndex] + 1, `Unexpected misplay in the opening after ${JSON.stringify(moves)}\n${output}`);
									stacks[id.suitIndex]++;
									if (id.rank === 5)
										clues = Math.min(8, clues + 1);
								}
								else {
									clues = Math.min(8, clues + 1);
								}
								events.push({ type: plays ? 'play' : 'discard', playerIndex: seat, order: move.order, identity: id });
								hands[seat].unshift(nextDraw);
								nextDraw++;
							}
							active = (active + 1) % 3;
							turn++;
							for (const i of sockets.keys()) {
								const batch = [...events];
								if (move.type !== 'clue')
									batch.push(noteFor(i, nextDraw - 1, seat));
								batch.push({ type: 'turn', turn, currentPlayerIndex: active });
								emit(i, 'gameEvent', { tableId, events: batch });
							}
							if (moves.length === 8 && noteChecks())
								run.resolve();
							break;
						}
						default:
							assert.fail(`Unexpected request ${request}`);
					}
				}
				catch (error) {
					run.reject(error);
				}
			});
		}
		catch (error) {
			run.reject(error);
		}
	});

	function noteChecks() {
		return names.every((_, seat) => submittedNotes.get(`${seat}:0`)?.includes(`HGroup${level}`)) &&
			[...submittedNotes].some(([key, note]) => {
				const [seat, order] = key.split(':').map(Number);
				return order > 0 && order < 15 && Math.floor(order / 5) !== seat &&
					/Expected play|Likely known|as expected/.test(note);
			});
	}

	server.listen(0, '127.0.0.1');
	await once(server, 'listening');
	const projectRoot = fileURLToPath(new URL('../../', import.meta.url));
	const root = bootstrap ? await mkdtemp(join(projectRoot, '.gregory-launcher-test-')) : projectRoot;
	if (bootstrap) {
		t.after(() => rm(root, { recursive: true, force: true }));
		await Promise.all(['src', 'scripts', 'package.json'].map(name =>
			cp(join(projectRoot, name), join(root, name), { recursive: true })));
		await writeFile(join(root, '.env'), names.map((_, i) => `HANABI_PASSWORD${i + 1}=fixture-${i}`).join('\n'), { mode: 0o600 });
	}
	const { port } = /** @type {import('node:net').AddressInfo} */ (server.address());
	const env = { ...process.env, HANABI_HOSTNAME: '127.0.0.1', HANABI_PORT: String(port), SSL_ENABLED: 'false',
		HANABI_USERNAME1: names[0], HANABI_USERNAME2: names[1], HANABI_USERNAME3: names[2],
		HANABI_CREATE_ACCOUNT: '0', HANABI_CONTROLLERS: 'Operator', LOG_LEVEL: '3' };
	for (const [index] of names.entries()) {
		const key = `HANABI_PASSWORD${index + 1}`;
		if (bootstrap)
			delete env[key];
		else
			env[key] = `fixture-${index}`;
	}
	const { scripts } = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
	const options = bootstrap ? scripts[`gregory:${level}`].split(' ').slice(1) : ['scripts/run-gregory.mjs', 'level=1'];
	const child = spawn(process.execPath, options, { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'] });
	t.after(() => { child.kill('SIGTERM'); });
	child.stdout.on('data', chunk => { output = (output + chunk).slice(-5000); });
	child.stderr.on('data', chunk => { output = (output + chunk).slice(-5000); });
	child.once('exit', code => run.reject(new Error(`Launcher exited (${code})\n${output}`)));
	const deadline = setTimeout(() => run.reject(new Error(`Only ${moves.length} moves were received.\n${output}`)), 30_000);
	try {
		await run.promise;
		assert.equal(new Set(moves.map(move => move.seat)).size, 3);
		assert.equal(moves.length, 8);
	}
	finally {
		clearTimeout(deadline);
	}
}
