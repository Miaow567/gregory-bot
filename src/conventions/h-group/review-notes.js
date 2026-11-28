import { logCard } from '../../tools/log.js';
import { produce } from '../../StateProxy.js';
import { isInverted } from '../../variants.js';
import { publicPlays, safeOrders, visibleIdentity } from './advanced/table.js';
import { clueSignalExpired } from './advanced/signals.js';

/** @typedef {import('../h-group.js').default} Game */
/** @typedef {import('../../basics/Action.ts').ClueAction | import('../../basics/Action.ts').PlayAction | import('../../basics/Action.ts').DiscardAction} Move */
/** @typedef {{order: number, text: string}} Entry */

/**
 * The server keeps 300 characters per note. Keep the settings marker on
 * card 0 for reconnect, and keep the newest annotations on all cards.
 * @param {string} text
 */
export function boundedNote(text) {
	const limit = 300;
	if ([...text].length <= limit)
		return text;
	const lines = text.split(' | ');
	const header = lines[0].startsWith('[INFO:') ? lines.shift() + ' | ' : '';
	while (lines.length > 1 && [...header, ...lines.join(' | ')].length > limit)
		lines.shift();
	return header + [...lines.join(' | ')].slice(0, limit - [...header].length).join('');
}

/**
 * @param {Game} game
 * @param {number} seat
 */
function expectedPlays(game, seat) {
	const { state, common } = game;
	const hand = state.hands[seat];
	/** @type {{order: number, reason: string, immediate: boolean}[]} */
	const calls = [];

	for (const next of game.advanced.followups) {
		if (next.seat === seat && hand.includes(next.order))
			calls.push({ order: next.order, reason: next.kind, immediate: true });
	}
	for (const clue of game.advanced.clues) {
		const step = clue.plan?.steps[clue.step];
		if (!clue.confirmed && !clueSignalExpired(state, clue) && step?.seat === seat && hand.includes(step.order) &&
			(!step.id || state.isPlayable(step.id)))
			calls.push({ order: step.order, reason: clue.plan.kind, immediate: step.immediate ?? false });
	}
	for (const discard of game.advanced.discards) {
		const step = discard.steps[discard.step];
		if (step?.seat === seat && hand.includes(step.order) && (!step.id || state.isPlayable(step.id)))
			calls.push({ order: step.order, reason: discard.kind, immediate: true });
	}
	for (const priority of game.advanced.priority) {
		if (priority.seat === seat && hand.includes(priority.order) && priority.kind !== 'load clue' && state.isPlayable(priority.id))
			calls.push({ order: priority.order, reason: priority.kind, immediate: false });
	}
	for (const order of publicPlays(game, seat)) {
		if (calls.some(call => call.order === order))
			continue;
		const { blind_playing, hidden, trash } = common.thoughts[order];
		if (!trash)
		{calls.push({ order, reason: blind_playing ? (hidden ? 'layered finesse' : 'finesse') : 'inferred playable',
			immediate: false });}
	}
	return calls;
}

/**
 * Describe a move using the beliefs immediately before it. A known misplay
 * or lost card is factual. A missed call is recorded as this bot's reading.
 * @param {Game} game
 * @param {Move} move
 * @returns {Entry[]}
 */
export function reviewMove(game, move) {
	const { state, common } = game;
	if (move.type === 'clue') {
		const overdue = expectedPlays(game, move.giver).filter(call => call.immediate);
		return overdue.map(({ order, reason }) => ({
			order, text: `I expected ${state.playerNames[move.giver]} to play this here (${reason})`
		}));
	}

	const { playerIndex: seat, order, suitIndex, rank } = move;
	const who = state.playerNames[seat], id = { suitIndex, rank };
	const called = expectedPlays(game, seat);
	const entries = [];
	if (move.type === 'discard' && move.failed && suitIndex !== -1) {
		const needed = logCard({ suitIndex, rank: state.play_stacks[suitIndex] + 1 });
		const detail = state.isBasicTrash(id) ? 'this card was already trash' : `the stack needed ${needed}`;
		entries.push({ order, text: `${who} misplayed ${logCard(id)}. ${detail[0].toUpperCase() + detail.slice(1)}` });
	}
	else if (move.type === 'discard' && state.isCritical(id)) {
		entries.push({ order, text: `${who} discarded the last ${logCard(id)}. It was still useful` });
	}
	else if (move.type === 'play') {
		const thought = common.thoughts[order];
		const expected = called.find(call => call.order === order);
		if (expected && (!thought.inferred.length || thought.inferred.has(id)))
			entries.push({ order, text: `${who} played ${logCard(id)} as expected (${expected.reason})` });
		else if (thought.inferred.length && !thought.inferred.has(id) && thought.saved)
			entries.push({ order, text: `${who} played ${logCard(id)}. My earlier read was ${thought.getNote()}` });
	}

	const playedExpected = move.type === 'play' && called.some(call => call.order === order);
	const strongMiss = called.filter(call => call.immediate && call.order !== order);
	const safeOther = state.clue_tokens >= 2 && !state.discard_state && !state.dda &&
		!state.inEndgame() && state.hands.every((hand, other) => {
		if (other === seat || safeOrders(game, other).length)
			return true;
		const chop = common.chop(hand);
		const chopId = visibleIdentity(game, state.ourPlayerIndex, chop);
		return chopId === undefined || !state.isCritical(chopId);
	});
	const ordinarySkip = move.type === 'discard' && !playedExpected && strongMiss.length === 0 && called.length === 1 &&
		called[0].order !== order && (move.failed || (safeOther && !state.isBasicTrash(id))) ? called : [];
	for (const { order, reason } of strongMiss.concat(ordinarySkip))
		entries.push({ order, text: `I expected ${who} to play this here (${reason})` });
	return entries;
}

/**
 * @param {Game} game
 * @param {Game['notes']} notes
 * @param {Entry[]} entries
 * @param {number} turn
 */
export function appendReview(game, notes, entries, turn) {
	if (!entries.length)
		return notes;

	return produce(notes, draft => {
		for (const { order, text } of entries) {
			draft[order] ??= { last: '', turn: 0, full: '' };
			const part = `T${turn} ${text}`;
			const current = draft[order].full;
			if (current.split(' | ').includes(part))
				continue;
			const full = boundedNote(current ? current + ' | ' + part : part);
			draft[order].full = full;
			if (!game.catchup && game.in_progress)
				game.queued_cmds.push({ cmd: 'note', arg: { order, note: full } });
		}
	});
}

/**
 * @param {Game} game
 * @param {Game['notes']} notes
 */
export function annotateHands(game, notes) {
	const { state, common } = game;
	const annotations = [];
	for (const [seat, hand] of state.hands.entries()) {
		const expected = expectedPlays(game, seat);
		for (const order of hand) {
			const thought = common.thoughts[order];
			const id = game.players[seat].thoughts[order].identity({ infer: true, symmetric: true });
			const play = expected.find(call => call.order === order);
			const pending = game.advanced.clues.find(record => !record.confirmed && !clueSignalExpired(state, record) &&
				record.plan?.steps.slice(record.step + 1).some(step => step.seat === seat && step.order === order));
			const elimination = game.advanced.elimination.filter(note => note.seat === seat && note.orders.includes(order));
			let label;
			if (thought.trash && id && isInverted(state.variant, id))
				label = 'Orange trash. Use the play command to discard it';
			else if (thought.trash)
				label = 'Safe to discard';
			else if (play)
				label = `Expected play (${play.reason})${id && isInverted(state.variant, id) ? ' via the discard command' : ''}`;
			else if (pending)
				label = `Wait for the preceding play (${pending.plan.kind})`;
			else if (elimination.length)
				label = `Elimination candidate ${elimination.map(note => logCard(note.id)).join('/')}`;
			else if (game.players[seat].chopMoveNeedsConfirmation(state, order))
				label = thought.possible.every(id => state.isBasicTrash(id)) ? 'Safe to discard' : 'Chop moved. Wait for clearer play information';
			else if (thought.saved && id)
				label = `Likely known to ${state.playerNames[seat]} as ${logCard(id)}`;

			if (label && notes[order]?.annotation !== label)
				annotations.push({ order, text: label });
		}
	}
	const updated = appendReview(game, notes, annotations, state.turn_count);
	return produce(updated, draft => {
		for (const { order, text } of annotations)
			draft[order].annotation = text;
	});
}
