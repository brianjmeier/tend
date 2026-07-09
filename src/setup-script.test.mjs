import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
	chmodSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

test("machine setup script installs packages and links the Pi Tend commands", () => {
	const script = readFileSync("scripts/setup-machine.sh", "utf8");
	assert.match(script, /set -euo pipefail/);
	assert.match(script, /--dry-run/);
	assert.match(script, /--preflight/);
	assert.match(script, /--skip-pi-packages/);
	assert.match(script, /PACKAGE_MANIFEST="\$\{PACKAGE_MANIFEST:-\$ROOT\/package-manifest\.json\}"/);
	assert.match(script, /Command OK/);
	assert.match(script, /Pi package manifest OK/);
	assert.match(script, /pi install "\$package"/);
	assert.match(script, /npm install --prefix "\$pi_web_access_root" "\$dependency"/);
	assert.match(script, /bun install --cwd "\$ROOT"/);
	assert.match(script, /Link OK/);
	assert.match(script, /Link create/);
	assert.match(script, /Refusing to replace non-symlink path/);
	assert.match(script, /agent\/permissions\.json/);
	assert.match(script, /agent\/contexts/);
	assert.match(script, /"\$BIN_DIR\/tend"/);
	assert.match(script, /"\$BIN_DIR\/tend-app"/);
	assert.doesNotMatch(script, /rm -rf|curl|wget|sudo/);
});

test("tend-app helper runs the Tauri app without requiring the Tauri CLI", () => {
	const script = readFileSync("scripts/tend-app", "utf8");
	const pkg = JSON.parse(readFileSync("package.json", "utf8"));
	assert.match(script, /cargo run --manifest-path "\$MANIFEST"/);
	assert.match(script, /cargo check --manifest-path "\$MANIFEST"/);
	assert.match(script, /cargo test --manifest-path "\$MANIFEST"/);
	assert.equal(pkg.scripts["app:dev"], "bash scripts/tend-app run");
	assert.equal(pkg.scripts["app:check"], "bash scripts/tend-app check");
	assert.equal(pkg.scripts.setup, "bash scripts/setup-machine.sh");
	assert.equal(pkg.scripts["setup:preflight"], "bash scripts/setup-machine.sh --preflight");
	assert.equal(pkg.scripts["setup:dry-run"], "bash scripts/setup-machine.sh --dry-run");
});

test("machine setup preflight reports commands, manifest, and links without mutating", () => {
	const manifest = writeManifest({
		packages: ["npm:pi-web-access", "npm:pi-mcp-adapter"],
		workarounds: [
			{
				id: "pi-web-access-typebox",
				package: "npm:pi-web-access",
				reason: "pi-web-access imports typebox without declaring it.",
				dependency: "typebox",
			},
		],
	});
	const root = mkdtempSync(path.join(tmpdir(), "pi-tend-preflight-"));
	const commandBin = path.join(root, "bin-stubs");
	const piHome = path.join(root, "pi-home");
	const binDir = path.join(root, "local-bin");
	mkdirSync(commandBin);
	for (const command of ["npm", "bun", "pi"]) {
		writeExecutable(path.join(commandBin, command));
	}

	const result = runSetup(["--preflight"], {
		BIN_DIR: binDir,
		PACKAGE_MANIFEST: manifest,
		PATH: `${commandBin}:${process.env.PATH}`,
		PI_HOME: piHome,
	});

	assert.equal(result.status, 0, result.stderr);
	assert.match(result.stdout, /Tend setup preflight/);
	assert.match(result.stdout, /Command OK: npm/);
	assert.match(result.stdout, /Command OK: bun/);
	assert.match(result.stdout, /Command OK: pi/);
	assert.match(result.stderr, /Pi package manifest OK: .*2 packages, 1 workarounds/);
	assert.match(result.stdout, /Link create: .*\/pi-home\/agent\/AGENTS\.md -> .*\/agent\/AGENTS\.md/);
	assert.match(result.stdout, /Preflight OK\./);
	assert.doesNotMatch(result.stdout, /^\+/m);
	assert.equal(existsSync(path.join(piHome, "agent", "AGENTS.md")), false);
	assert.equal(existsSync(path.join(binDir, "tend")), false);
});

test("machine setup dry-run validates and prints the Pi package install plan", () => {
	const manifest = writeManifest({
		packages: ["npm:pi-web-access", "npm:pi-mcp-adapter"],
		workarounds: [
			{
				id: "pi-web-access-typebox",
				package: "npm:pi-web-access",
				reason: "pi-web-access imports typebox without declaring it.",
				dependency: "typebox",
			},
		],
	});

	const result = runSetup(["--dry-run", "--skip-deps", "--skip-links"], {
		PACKAGE_MANIFEST: manifest,
	});

	assert.equal(result.status, 0, result.stderr);
	assert.match(result.stderr, /Pi package manifest OK: .*2 packages, 1 workarounds/);
	assert.match(result.stdout, /\+ pi install npm:pi-web-access/);
	assert.match(result.stdout, /\+ pi install npm:pi-mcp-adapter/);
	assert.match(result.stdout, /\+ npm install --prefix .*pi-web-access.* typebox/);
	assert.match(result.stdout, /Tend setup complete\./);
});

test("machine setup dry-run installs the React renderer root dependencies", () => {
	const root = mkdtempSync(path.join(tmpdir(), "pi-tend-root-deps-"));
	const commandBin = path.join(root, "bin-stubs");
	mkdirSync(commandBin);
	for (const command of ["npm", "bun"]) {
		writeExecutable(path.join(commandBin, command));
	}

	const result = runSetup(["--dry-run", "--skip-links", "--skip-pi-packages"], {
		PATH: `${commandBin}:${process.env.PATH}`,
	});

	assert.equal(result.status, 0, result.stderr);
	assert.match(result.stdout, /\+ bun install --cwd .*\/tend$/m);
	assert.match(result.stdout, /\+ npm install --prefix .*\/tend\/agent\/extensions$/m);
	assert.match(result.stdout, /\+ bun install --cwd .*\/tend\/tools$/m);
	assert.match(result.stdout, /Tend setup complete\./);
});

test("machine setup dry-run reports already-correct links as no-op evidence", () => {
	const root = mkdtempSync(path.join(tmpdir(), "pi-tend-links-"));
	const piHome = path.join(root, "pi-home");
	const binDir = path.join(root, "local-bin");
	const linkedAgentFile = path.join(piHome, "agent", "AGENTS.md");
	mkdirSync(path.dirname(linkedAgentFile), { recursive: true });
	mkdirSync(binDir, { recursive: true });
	symlinkSync(path.resolve("agent/AGENTS.md"), linkedAgentFile);

	const result = runSetup(["--dry-run", "--skip-deps", "--skip-pi-packages"], {
		BIN_DIR: binDir,
		PI_HOME: piHome,
	});

	assert.equal(result.status, 0, result.stderr);
	assert.match(result.stdout, /Link OK: .*\/pi-home\/agent\/AGENTS\.md -> .*\/agent\/AGENTS\.md/);
	assert.match(result.stdout, /Link create: .*\/pi-home\/agent\/mcp\.json -> .*\/agent\/mcp\.json/);
	assert.doesNotMatch(result.stdout, /^\+ ln -sfn .*AGENTS\.md .*AGENTS\.md$/m);
	assert.match(result.stdout, /^\+ ln -sfn .*mcp\.json .*mcp\.json$/m);
	assert.match(result.stdout, /Tend setup complete\./);
});

test("machine setup rejects an invalid manifest before planning installs", () => {
	const manifest = writeManifest({
		packages: ["npm:pi-web-access", ""],
		workarounds: [],
	});

	const result = runSetup(["--dry-run", "--skip-links"], {
		PACKAGE_MANIFEST: manifest,
	});

	assert.equal(result.status, 1);
	assert.match(result.stderr, /Invalid package manifest:/);
	assert.match(result.stderr, /manifest\.packages\[1\] must be a non-empty string/);
	assert.doesNotMatch(result.stdout, /\+ npm install/);
	assert.doesNotMatch(result.stdout, /\+ bun install/);
	assert.doesNotMatch(result.stdout, /\+ pi install/);
});

function writeManifest(contents) {
	const root = mkdtempSync(path.join(tmpdir(), "pi-tend-setup-"));
	const manifest = path.join(root, "package-manifest.json");
	writeFileSync(manifest, JSON.stringify(contents), "utf8");
	return manifest;
}

function writeExecutable(file) {
	writeFileSync(file, "#!/usr/bin/env sh\nexit 0\n", "utf8");
	chmodSync(file, 0o755);
}

function runSetup(args, env = {}) {
	return spawnSync("bash", ["scripts/setup-machine.sh", ...args], {
		cwd: process.cwd(),
		encoding: "utf8",
		env: {
			...process.env,
			...env,
		},
	});
}
