/**
 * Pin the CLI runtime's tilde expansion for PI_TEND_HOME / PI_TEND_CODE_DIR.
 *
 * Node never tilde-expands env values. The remote board echoes its state dir as
 * the literal `~/.pi/tend` (tend_state.rs), which round-trips back to the
 * CLI as PI_TEND_HOME. Without expansion, `path.join("~/.pi/tend", …)` is
 * a RELATIVE path and the runtime seeds a stray `<cwd>/~/.pi/...` tree, failing
 * with `EACCES … mkdir '<cwd>/~/.pi/tend/contexts'` (the REMOTE_BOARD_FAILED
 * bug). `expandHome` must turn a leading `~` into an absolute HOME-relative path.
 */

import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { expandHome } from "../tools/tend-runtime.mjs";

const HOME = process.env.HOME || process.env.USERPROFILE || os.homedir();

test("expandHome resolves a leading ~ to an absolute HOME path", () => {
	assert.equal(expandHome("~/.pi/tend"), path.join(HOME, ".pi", "tend"));
	assert.equal(expandHome("~"), HOME);
	const expanded = expandHome("~/.pi/tend");
	assert.ok(path.isAbsolute(expanded), `expected absolute, got ${expanded}`);
	assert.ok(!expanded.includes("/~/"), `tilde must not survive, got ${expanded}`);
});

test("expandHome leaves absolute paths and non-~ values untouched", () => {
	assert.equal(expandHome("/srv/pi/contexts"), "/srv/pi/contexts");
	// A bare `~user` form is NOT home-relative shorthand we support — left as-is.
	assert.equal(expandHome("~devbox/state"), "~devbox/state");
});

test("expandHome passes empty/undefined through so the caller's default applies", () => {
	assert.equal(expandHome(undefined), undefined);
	assert.equal(expandHome(""), "");
});
