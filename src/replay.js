import * as https from 'https';
import * as fs from 'fs';

import HGroup from './conventions/h-group.js';
import RefSieve from './conventions/ref-sieve.js';
import PlayfulSieve from './conventions/playful-sieve.js';

import { getVariant } from './variants.js';

import { initBaseConsole } from './tools/console.js';
import { logPerformAction } from './tools/log.js';
import { replayHistory } from './tools/replay-history.js';
import * as Utils from './tools/util.js';
import { State } from './basics/State.js';
import { HANABI_HOSTNAME } from './constants.js';

const conventions = {
	HGroup,
	RefSieve,
	PlayfulSieve
};

/**
 * Fetches a replay from hanab.live, given its id.
 * @param {string} id
 */
function fetchReplay(id) {
	return new Promise((resolve, reject) => {
		const req = https.request(`https://${HANABI_HOSTNAME}/export/${id}`, (res) => {
			console.log(`Request status code: ${res.statusCode}`);
			let raw_data = '';

			res.on('data', (chunk) => raw_data += chunk);
			res.on('end', () => {
				try {
					const data = JSON.parse(raw_data);
					resolve(data);
				}
				catch (err) {
					reject(err);
				}
			});
		});

		req.on('error', (error) => {
			reject(`Request error: ${error}`);
			return;
		});

		req.end();
	});
}

async function main() {
	if (Number(process.versions.node.split('.')[0]) < 22)
		throw new Error(`This program requires Node v22 or above! Currently using Node v${process.versions.node}.`);

	const { id, file, level, index, turns, convention = 'HGroup' } = Utils.parse_args();

	let game_data;

	if ((id === undefined) === (file === undefined))
		throw new Error('Provide exactly one replay source with id= or file=.');

	try {
		game_data = id !== undefined ? await fetchReplay(id) : JSON.parse(fs.readFileSync(file, 'utf8'));
	}
	catch (err) {
		throw new Error(err);
	}

	const { playerNames: players = game_data.players, deck, actions, options = {} } = game_data;
	if (!Array.isArray(players) || players.length < 2 || players.length > 6)
		throw new Error('The replay needs between two and six players.');
	const variant = await getVariant(options.variantId ?? options.variant ?? 'No Variant');
	Utils.globalModify({ variant, playerNames: players, cache: new Map() });

	const ourPlayerIndex = Number(index ?? 0);

	if (!Number.isInteger(ourPlayerIndex) || ourPlayerIndex < 0 || ourPlayerIndex >= players.length)
		throw new Error(`Replay only has ${players.length} players!`);

	if (!(convention in conventions))
		throw new Error(`Convention ${convention} is not supported.`);

	const state = new State(players, ourPlayerIndex, variant, options);
	const initial = new conventions[/** @type {keyof typeof conventions} */(convention)](state, true, undefined, Number(level ?? 1));
	const game = replayHistory(initial, deck, actions, turns === undefined ? undefined : Number(turns));
	if (turns !== undefined && game.in_progress && game.state.strikes < 3 && !game.state.ended &&
		game.state.currentPlayerIndex === ourPlayerIndex) {
		const suggested = await game.take_action();
		console.log(`Suggested move on turn ${game.state.turn_count}: ${logPerformAction(game, suggested)}`);
	}
	if (process.stdin.isTTY)
		initBaseConsole({ game });
}

main().catch(error => {
	console.error(error);
	process.exitCode = 1;
});
