import { boundedNote } from '../conventions/h-group/review-notes.js';
import { State } from '../basics/State.js';
import type { Game } from '../basics/Game.js';
import { BOT_VERSION, MAX_H_LEVEL } from '../constants.js';
import { getVariant, isSupportedLiveVariant } from '../variants.js';
import { engineAction, wireAction } from './protocol.ts';
import type { GameEvent } from './protocol.ts';
import { CONVENTIONS, infoNote, parseSettingsCommand, parseSettingsFromNote, settingsString } from '../tools/settings.ts';
import type { Settings } from '../tools/settings.ts';
import { globalModify } from '../tools/util.js';
import { logPerformAction } from '../tools/log.js';
import type { TableOptions } from '../types-live.js';

type Table = {
	tableId: number, playerNames: string[], passwordProtected: boolean,
	owner: { username: string, userId: number }, phase: { type: string },
};
type User = { userId: number, username: string };
type Welcome = User & { users: User[], tables: Table[], playingAtTables: number[] };
type Chat = { tableId?: number, text: string, kind: { type: string, recipient?: string, author: { type: string, username?: string } } };
type Init = { playerNames: string[], mode: { type: string, ourPlayerIndex?: number },
	options: TableOptions, variant: { variant: { name: string, id?: number, suits?: string[], stackSize?: number } }, characters?: unknown[] };
type Snapshot = { tableId: number, phase: { type: string, pause?: { pausingPlayerIndex?: number } },
	events: GameEvent[], notes: { username: string, notes: string[] }[] };
type Pending = { resolve: (data: unknown) => void, reject: (error: Error) => void, timer: ReturnType<typeof setTimeout> };

export class NativeBot {
	private readonly socket: { send: (text: string) => void };
	private readonly manual: boolean;
	private readonly controllers: Set<string>;
	private nextRequest = 1;
	private pending = new Map<number, Pending>();
	private queue = Promise.resolve();
	private closed = false;
	private tables = new Map<number, Table>();
	private users = new Map<string, number>();
	private username = '';
	private tableId: number | undefined;
	private stage = 'lobby';
	private initialized: Init | undefined;
	private game: Game | undefined;
	private paused = false;
	private submitted = -1;
	private settings: Settings;
	private gameSettings: Settings | undefined;

	constructor(socket: { send: (text: string) => void }, options: { level?: number, manual?: boolean, controllers?: string[] } = {}) {
		this.socket = socket;
		this.manual = options.manual ?? false;
		this.controllers = new Set((options.controllers ?? []).map(name => name.toLowerCase()));
		this.settings = { convention: 'HGroup', level: options.level ?? 1 };
	}

	private request<T = unknown>(request: string, data: object): Promise<T> {
		if (this.closed)
			return Promise.reject(new Error('The WebSocket is closed.'));
		const id = this.nextRequest++;
		return new Promise<T>((resolve, reject) => {
			const timer = setTimeout(() => {
				this.pending.delete(id);
				reject(new Error(`No reply to ${request}.`));
			}, 15_000);
			this.pending.set(id, { resolve, reject, timer });
			try {
				this.socket.send(JSON.stringify({ id, request, data }));
			}
			catch (error) {
				clearTimeout(timer);
				this.pending.delete(id);
				reject(error);
			}
		});
	}

	/** Resolve replies immediately. Game events and commands execute in arrival order. */
	receive(frame: { reply?: number, event?: string, data?: unknown, error?: unknown }) {
		if (typeof frame.reply === 'number') {
			const pending = this.pending.get(frame.reply);
			if (!pending)
				return;
			clearTimeout(pending.timer);
			this.pending.delete(frame.reply);
			if (frame.error)
				pending.reject(new Error(typeof frame.error === 'string' ? frame.error : JSON.stringify(frame.error)));
			else
				pending.resolve(frame.data);
		}
		else if (typeof frame.event === 'string') {
			this.queue = this.queue.then(() => this.event(frame.event, frame.data)).catch(error => {
				console.error(`Hanab Live ${frame.event}: ${error.message}`);
				if (frame.event === 'gameState' || frame.event === 'gameEvent')
					this.game = undefined;
			});
		}
	}

	close() {
		this.closed = true;
		this.game = undefined;
		for (const { timer, reject } of this.pending.values()) {
			clearTimeout(timer);
			reject(new Error('The WebSocket closed.'));
		}
		this.pending.clear();
	}

	private async event(name: string, payload: unknown) {
		if (this.closed)
			return;
		switch (name) {
			case 'welcome': {
				const data = payload as Welcome;
				this.username = data.username;
				this.tables = new Map(data.tables.map(table => [table.tableId, table]));
				this.users = new Map(data.users.map(user => [user.username, user.userId]));
				const tableId = data.playingAtTables[0];
				if (tableId !== undefined) {
					this.tableId = tableId;
					this.stage = 'playing';
					await this.request('tableReattend', { tableId });
				}
				break;
			}
			case 'table': {
				const table = payload as Table;
				this.tables.set(table.tableId, table);
				break;
			}
			case 'tableRemoved':
				this.tables.delete((payload as { tableId: number }).tableId);
				break;
			case 'user': {
				const user = payload as User;
				this.users.set(user.username, user.userId);
				break;
			}
			case 'tableJoined': {
				const { tableId, stage } = payload as { tableId: number, stage: string };
				this.tableId = tableId;
				this.stage = stage;
				this.game = undefined;
				this.initialized = undefined;
				this.submitted = -1;
				if (stage === 'playing' || stage === 'justStarted') {
					this.initialized = await this.request<Init>('gameInitLoad', { tableId });
					if (this.initialized.mode.type === 'playing')
						await this.request('gameStateLoad', { tableId });
				}
				break;
			}
			case 'gameState':
				await this.load(payload as Snapshot);
				break;
			case 'gameEvent': {
				const { tableId, events } = payload as { tableId: number, events: GameEvent[] };
				if (tableId !== this.tableId || !this.game?.in_progress)
					return;
				this.apply(events);
				this.flushNotes();
				this.maybePlay();
				break;
			}
			case 'pause': {
				const data = payload as { tableId: number, pausingPlayerIndex?: number };
				if (data.tableId === this.tableId) {
					this.paused = data.pausingPlayerIndex !== undefined;
					this.maybePlay();
				}
				break;
			}
			case 'gameFinished': {
				if ((payload as { tableId: number }).tableId === this.tableId) {
					this.game = undefined;
					this.gameSettings = undefined;
					this.stage = 'replay';
				}
				break;
			}
			case 'tableLeft': {
				if ((payload as { tableId: number }).tableId === this.tableId) {
					this.tableId = undefined;
					this.stage = 'lobby';
					this.game = undefined;
					this.gameSettings = undefined;
				}
				break;
			}
			case 'chat':
				await this.chat(payload as Chat);
		}
	}

	private async load(snapshot: Snapshot) {
		const init = this.initialized;
		if (!init || snapshot.tableId !== this.tableId || snapshot.phase.type !== 'playing')
			return;
		const { name, id, suits, stackSize = 5 } = init.variant.variant;
		if (!isSupportedLiveVariant(name) || stackSize !== 5 || init.options.detrimentalCharacters || init.characters?.length)
			throw new Error(`Unsupported table rules for ${name}. Choose No Variant, White, Rainbow, Black, Pink, Brown, Omni or Orange without detrimental characters.`);
		const variant = await getVariant(name);
		if ((id !== undefined && id !== variant.id) ||
			(suits && (suits.length !== variant.suits.length || suits.some((suit, index) => suit !== variant.suits[index]))))
			throw new Error(`The server's suit catalog differs from the installed rules for ${name}.`);
		const notes = snapshot.notes.find(author => author.username === this.username)?.notes;
		const restored = parseSettingsFromNote(notes?.[0]);
		this.gameSettings = restored ?? this.settings;
		const game = new CONVENTIONS[this.gameSettings.convention](
			new State(init.playerNames, init.mode.ourPlayerIndex, variant, init.options), true, undefined, this.gameSettings.level);
		globalModify({ variant, playerNames: init.playerNames, cache: new Map() });

		this.game = game;
		this.stage = 'playing';
		this.paused = snapshot.phase.pause?.pausingPlayerIndex !== undefined;
		game.catchup = true;
		this.apply(snapshot.events);
		this.game.catchup = false;
		this.game.queued_cmds = [];
		const info = infoNote(this.gameSettings);
		const prior = notes?.[0];
		const text = boundedNote(prior?.startsWith(info) ? prior : info);
		this.game.notes[0] = { turn: 0, last: info, full: text };
		await this.request('gameLoaded', { tableId: snapshot.tableId });
		if (!prior?.startsWith(info) && this.game.state.deck[0]) {
			this.request('note', { tableId: snapshot.tableId, order: 0, text }).catch(error => console.error(error.message));
		}
		console.log(`Playing ${name} at table ${snapshot.tableId} with ${settingsString(this.gameSettings)}.`);
		this.maybePlay();
	}

	private apply(events: GameEvent[]) {
		for (const event of events) {
			const action = engineAction(event);
			if (action) {
				// Even if a server or test fixture includes it, never look at an
				// identity the bot is not entitled to see on its own draw.
				if (action.type === 'draw' && action.playerIndex === this.game.state.ourPlayerIndex) {
					action.suitIndex = -1;
					action.rank = -1;
				}
				this.game = this.game.handle_action(action);
			}
		}
	}

	private flushNotes() {
		const cmds = this.game.queued_cmds;
		this.game.queued_cmds = [];
		const currentNotes = new Map<number, string>();
		for (const { cmd, arg } of cmds) {
			if (cmd === 'note' && typeof arg.order === 'number' && typeof arg.note === 'string')
				currentNotes.set(arg.order, boundedNote(arg.note));
		}
		for (const [order, text] of currentNotes)
			this.request('note', { tableId: this.tableId, order, text }).catch(error => console.error(error.message));
	}

	private maybePlay() {
		const game = this.game;
		const tableId = this.tableId;
		if (!game?.in_progress || this.paused || game.state.turn_count === 0 ||
			game.state.currentPlayerIndex !== game.state.ourPlayerIndex || this.submitted === game.state.turn_count)
			return;

		this.submitted = game.state.turn_count;
		// Keep handling server events while the endgame solver is running.
		game.take_action().then(move => {
			if (this.closed || this.game !== game || this.tableId !== tableId)
				return;
			if (this.paused) {
				this.submitted = -1;
				return;
			}
			if (this.manual) {
				console.log('Suggested action', logPerformAction(game, move));
				return;
			}
			return this.request('playerAction', { tableId, action: wireAction(game.state, move) });
		}).catch(error => console.error(`Turn ${game.state.turn_count}: ${error.message}`));
	}

	private async chat(data: Chat) {
		const from = data.kind.author.username;
		if (data.kind.author.type !== 'user' || !from || from === this.username || !data.text.startsWith('/'))
			return;
		const privateMessage = data.kind.type === 'private' && data.kind.recipient === this.username;
		const atOurTable = data.kind.type === 'public' && data.tableId !== undefined && data.tableId === this.tableId;
		if (!privateMessage && !atOurTable)
			return;
		const [verb, ...args] = data.text.trim().split(/\s+/);
		const table = this.tables.get(this.tableId);
		const permitted = this.controllers.size > 0
			? this.controllers.has(from.toLowerCase())
			: this.tableId === undefined || table?.playerNames.includes(from) || table?.owner.username === from;
		const reply = (text: string) => privateMessage ? this.request('chatPm', { text, recipient: from }) :
			this.request('chat', { text, tableId: this.tableId });

		if (verb === '/settings' || verb === '/level' || verb === '/setall') {
			if (!args.length) {
				await reply(`Playing with ${settingsString(this.gameSettings ?? this.settings)} conventions.`);
				return;
			}
			if (!permitted)
				return;
			if (this.stage === 'playing' || this.stage === 'justStarted') {
				await reply('Set the level before the game starts.');
				return;
			}
			const settings = parseSettingsCommand(args);
			if (!settings) {
				await reply(`Use /settings HGroup <1–${MAX_H_LEVEL}> or /level <1–${MAX_H_LEVEL}>.`);
				return;
			}
			this.settings = settings;
			await reply(`Playing with ${settingsString(this.settings)} conventions.`);
			return;
		}
		if (!privateMessage || !permitted)
			return;

		switch (verb) {
			case '/join': {
				if (this.tableId !== undefined) {
					await reply('I am already at a table.');
					return;
				}
				const join = [...this.tables.values()].filter(t => t.phase.type === 'pregame' && t.playerNames.includes(from))
					.sort((a, b) => b.tableId - a.tableId)[0];
				if (!join) {
					await reply('Join a pregame table first.');
					return;
				}
				const password = args.join(' ');
				if (join.passwordProtected && !password) {
					await reply('Send /join followed by the table password.');
					return;
				}
				try {
					await this.request('tableJoin', { tableId: join.tableId, ...(password && { password }) });
				}
				catch {
					await reply('The server declined the table join.');
				}
				break;
			}
			case '/leave':
				if (this.tableId !== undefined) {
					const name = this.stage === 'playing' ? 'tableUnattend' : 'tableLeave';
					await this.request(name, { tableId: this.tableId });
				}
				break;
			case '/rejoin': {
				const join = [...this.tables.values()].find(t =>
					t.phase.type === 'playing' && t.playerNames.includes(this.username));
				if (join)
					await this.request('tableReattend', { tableId: join.tableId });
				break;
			}
			case '/start': {
				if (!table || table.owner.username !== this.username || this.stage !== 'pregame') {
					await reply('The table owner can start the game.');
					return;
				}
				const intendedPlayerIds = table.playerNames.map(name => this.users.get(name));
				if (intendedPlayerIds.some(id => id === undefined)) {
					await reply('Start the game from the table controls.');
					return;
				}
				await this.request('tableStart', { tableId: this.tableId, intendedPlayerIds });
				break;
			}
			case '/create': {
				const [name, count, ...passwordParts] = args;
				const maxPlayers = Number(count);
				if (this.tableId !== undefined || !name || !Number.isInteger(maxPlayers) || maxPlayers < 2 || maxPlayers > 6) {
					await reply('Use /create TABLE_NAME PLAYER_COUNT [PASSWORD] from the lobby.');
					return;
				}
				const password = passwordParts.join(' ');
				await this.request('tableCreate', { settings: { name, maxPlayers, options: {} }, ...(password && { password }) });
				break;
			}
			case '/version':
				await reply(`H-Group bot v${BOT_VERSION}`);
		}
	}
}
