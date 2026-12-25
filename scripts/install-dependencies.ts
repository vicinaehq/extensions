import path from 'path';
import { spawnSync } from 'child_process';
import fsp from 'fs/promises';

export async function findLockfile(extensionPath: string): Promise<string> {
	const hasNpmLockfile = await fsp.exists(path.join(extensionPath, 'package-lock.json'));
	const hasPnpmLockfile = await fsp.exists(path.join(extensionPath, 'pnpm-lock.yaml'));

	if (hasNpmLockfile && hasPnpmLockfile) {
		throw new Error('Only one lockfile is allowed. Please keep either package-lock.json or pnpm-lock.yaml.');
	}

	if (!hasNpmLockfile && !hasPnpmLockfile) {
		throw new Error(`A package-lock.json or pnpm-lock.yaml file is required. Please use 'npm install' or 'pnpm install' to generate one.`);
	}

	return hasPnpmLockfile ? 'pnpm-lock.yaml' : 'package-lock.json';
}

export async function installDependencies(extensionPath: string): Promise<boolean> {
	let lockfile: string;

	try {
		lockfile = await findLockfile(extensionPath);
	} catch (error) {
		console.error(`❌ ${(error as Error).message}`);
		return false;
	}

	if (lockfile === 'pnpm-lock.yaml') {
		// npx refuses to run inside the extension directory if devEngines only allows pnpm
		const pnpmRes = spawnSync('npx', ['--yes', 'pnpm', '--dir', extensionPath, 'install', '--frozen-lockfile'], {
			stdio: 'inherit'
		});

		return pnpmRes.status === 0;
	}

	const npmRes = spawnSync('npm', ['ci', '--legacy-peer-deps'], {
		cwd: extensionPath,
		stdio: 'inherit'
	});

	return npmRes.status === 0;
}

// Main execution
if (import.meta.main) {
	const extensionName = process.argv[2];

	if (!extensionName) {
		console.error('Usage: bun scripts/install-dependencies.ts <extension>');
		console.error('Example: bun scripts/install-dependencies.ts port-killer');
		process.exit(1);
	}

	const success = await installDependencies(path.join(process.cwd(), 'extensions', extensionName));

	if (!success) {
		process.exit(1);
	}
}
