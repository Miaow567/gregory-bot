import * as https from 'https';
import * as http from 'http';

import { Bot } from './command-handler.ts';
import { NativeBot } from './live/native-bot.ts';
import { parseHGroupLevel } from './tools/settings.ts';
import { initConsole } from './tools/console.js';
import * as Utils from './tools/util.js';
import { CUSTOM_PORT, HANABI_HOSTNAME, HANABI_PORT, SSL_ENABLED } from './constants.js';

async function loginError(response: http.IncomingMessage, username: string) {
	let body = '';
	for await (const chunk of response) {
		if (body.length < 4096)
			body += String(chunk).slice(0, 4096 - body.length);
	}
	let code: unknown;
	try {
		code = JSON.parse(body)?.code;
	}
	catch {
		// A proxy can return a non-JSON error.
	}
	const hint = code === 'noAccount' ? 'Use --create-accounts only for a new username.' :
		response.statusCode === 401 ? 'Check the saved account name and password in .env.' : '';
	return new Error(`${username} could not sign in to Hanab Live (HTTP ${response.statusCode}).${hint ? ' ' + hint : ''}`);
}

/** Logs in and returns the session cookie. */
function connect(bot_index = '') {
	const u_field = `HANABI_USERNAME${bot_index}`, p_field = `HANABI_PASSWORD${bot_index}`;

	if (!process.env[u_field] || !process.env[p_field])
		throw new Error(`Missing ${u_field} and ${p_field} environment variables.`);

	const username = process.env[u_field];
	const form = new URLSearchParams({ username, password: process.env[p_field], client: 'bot', version: 'bot' });
	if (process.env.HANABI_CREATE_ACCOUNT === '1')
		form.set('createAccount', 'true');
	const data = form.toString();

	const options = {
		hostname: HANABI_HOSTNAME,
		port: HANABI_PORT,
		path: '/login',
		method: 'POST',
		headers: {
			'Content-Type': 'application/x-www-form-urlencoded',
			'Content-Length': data.length
		}
	};

	return new Promise<string>((resolve, reject) => {
		// Send login request to hanab.live
		const protocol = SSL_ENABLED ? https : http;
		const req = protocol.request(options, (res) => {
			const cookies = res.headers['set-cookie'];
			if (!cookies?.length || !(res.statusCode >= 200 && res.statusCode < 400)) {
				loginError(res, username).then(reject, reject);
				return;
			}
			res.resume();
			resolve(cookies.map(cookie => cookie.split(';', 1)[0]).join('; '));
		});

		req.on('error', (error) => {
			reject(`Request error: ${error}`);
			return;
		});

		req.setTimeout(15_000, () => req.destroy(new Error('Login request timed out.')));

		// Write data body to POST request
		req.write(data);
		req.end();
	});
}

declare var WebSocket: typeof import("undici-types").WebSocket;

async function main() {
	if (Number(process.versions.node.split('.')[0]) < 22)
		throw new Error(`This program requires Node v22 or above! Currently using Node v${process.versions.node}.`);

	const { index, manual, level: argumentLevel } = Utils.parse_args();
	const level = parseHGroupLevel(argumentLevel ?? process.env.HANABI_LEVEL ?? '1');
	if (level === undefined)
		throw new Error('Use level=1 through level=25, or set HANABI_LEVEL.');
	const cookie = await connect(index);
	const host = HANABI_HOSTNAME + (CUSTOM_PORT ? ':' + HANABI_PORT : '');
	const ws = new WebSocket(`${SSL_ENABLED ? 'wss' : 'ws'}://${host}/ws?client=bot`, {
		headers: { Cookie: cookie, Origin: `${SSL_ENABLED ? 'https' : 'http'}://${host}` }
	});
	let modern: NativeBot | undefined;
	let legacy: Bot | undefined;
	let legacyQueue = Promise.resolve();

	ws.addEventListener('open', () => console.log('Connected to Hanab Live.'));
	ws.addEventListener('error', () => console.error('Hanab Live WebSocket error.'));
	ws.addEventListener('close', event => {
		modern?.close();
		console.log(`Hanab Live closed the connection (${event.code}).`);
	});

	ws.addEventListener('message', event => {
		const message = event.data.toString().trimStart();
		try {
			if (message.startsWith('{')) {
				const frame = JSON.parse(message);
				modern ??= new NativeBot(ws, {
					level, manual: manual !== undefined,
					controllers: (process.env.HANABI_CONTROLLERS ?? '').split(',').map(name => name.trim()).filter(Boolean)
				});
				modern.receive(frame);
				return;
			}
			const split = message.indexOf(' ');
			if (split < 1)
				return;
			if (!legacy) {
				legacy = new Bot(ws, manual !== undefined, level);
				initConsole(legacy);
			}
			const command = message.slice(0, split);
			const data = JSON.parse(message.slice(split + 1));
			legacyQueue = legacyQueue.then(() => legacy.handle_msg(command, data)).catch(error => console.error(error.message));
		}
		catch (error) {
			console.error(`Invalid Hanab Live frame: ${error.message}`);
		}
	});
}

main().catch(error => {
	console.error(error.message ?? error);
	process.exitCode = 1;
});
