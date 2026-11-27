import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('../', import.meta.url));
const seats = [1, 2, 3];
const args = process.argv.slice(2);
const setup = args.includes('--setup-level-16');
const createAccounts = args.includes('--create-accounts');
const botArgs = setup ? ['level=16'] : args.filter(arg => arg !== '--create-accounts');
const config = path.join(root, '.env');

if (existsSync(config))
	process.loadEnvFile(config);
if (createAccounts)
	process.env.HANABI_CREATE_ACCOUNT = '1';

const accounts = seats.map(index => ({
	username: process.env[`HANABI_USERNAME${index}`] || `greg-bot-${index}`,
	password: process.env[`HANABI_PASSWORD${index}`]
}));

if (accounts.some(account => !account.password) || new Set(accounts.map(a => a.username.toLowerCase())).size !== 3) {
	console.error('Set three passwords and use three different account names. See .env.template.');
	process.exitCode = 1;
}
else {
	const children = accounts.map(({ username, password }) => {
		console.log(`Starting ${username}`);
		return spawn(process.execPath, ['--experimental-strip-types', path.join(root, 'src', 'hanabi-bot.ts'), ...botArgs], {
			cwd: root, env: { ...process.env, HANABI_USERNAME: username, HANABI_PASSWORD: password }, stdio: 'inherit'
		});
	});

	function stop(signal) {
		for (const child of children) {
			if (child.exitCode === null && child.signalCode === null)
				child.kill(signal);
		}
	}
	process.on('SIGINT', () => stop('SIGINT'));
	process.on('SIGTERM', () => stop('SIGTERM'));
	for (const child of children) {
		child.on('error', error => {
			console.error(error.message);
			process.exitCode = 1;
			stop('SIGTERM');
		});
		child.on('exit', code => {
			if (code) {
				process.exitCode = code;
				stop('SIGTERM');
			}
		});
	}
}
