import { BOT_VERSION, MAX_H_LEVEL } from '../constants.js';
import HGroup from '../conventions/h-group.js';
import PlayfulSieve from '../conventions/playful-sieve.js';
import RefSieve from '../conventions/ref-sieve.js';

export const CONVENTIONS = { HGroup, RefSieve, PlayfulSieve } as const;

export type Settings = {
	convention: keyof typeof CONVENTIONS,
	level: number | undefined;
};

export function settingsString(settings: Settings) {
	return settings.convention + (settings.convention === 'HGroup' ? `${settings.level}` : '');
}

export function infoNote(settings: Settings) {
	return `[INFO: v${BOT_VERSION}, ${settingsString(settings)}]`;
}

export function parseHGroupLevel(value: string | number | undefined): number | undefined {
	if (value === undefined || !/^[0-9]+$/.test(String(value)))
		return undefined;
	const level = Number(value);
	return Number.isInteger(level) && level >= 1 && level <= MAX_H_LEVEL ? level : undefined;
}

export function parseSettingsCommand(args: string[]): Settings | undefined {
	if (args.length === 1) {
		const level = parseHGroupLevel(args[0]);
		if (level !== undefined)
			return { convention: 'HGroup', level };
	}
	const convention = Object.keys(CONVENTIONS).find(name => name.toLowerCase() === args[0]?.toLowerCase()) as Settings['convention'] | undefined;
	if (convention === 'HGroup') {
		const level = args.length === 1 ? 1 : parseHGroupLevel(args[1]);
		if (level !== undefined && args.length <= 2)
			return { convention, level };
	}
	else if (convention && args.length === 1) {
		return { convention, level: undefined };
	}
}

export function parseSettingsFromNote(note: string | undefined): Settings | undefined {
	const match = /^\[INFO: v[^,\]]+,\s*(HGroup[0-9]+|RefSieve|PlayfulSieve)\]/.exec(note ?? '');
	if (!match)
		return;
	const name = match[1];
	return name.startsWith('HGroup')
		? parseSettingsCommand(['HGroup', name.slice('HGroup'.length)])
		: parseSettingsCommand([name]);
}
