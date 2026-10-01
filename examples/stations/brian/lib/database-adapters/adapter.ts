// adapter.ts — how one repository is pointed at a database Pantry granted.
// Every Worker answers the same `configure` (lib/pantry-protocol.ts); what it
// writes differs per repository, and that difference is one object of this
// shape in one file beside this one, registered in ./index.ts.

import type { DatabaseConnect } from "../pantry-protocol";

export type DatabaseAdapter<Key extends string = string> = {
	/** The repository as the Workers catalog keys it (`owner/name` → `name`). */
	readonly repository: string;
	/** The env file, relative to the clone's root, the keys are written into.
	 *  Other lines in it are kept. A tracked file is refused by `done` when a
	 *  Worker's diff changes one of these keys. */
	readonly file: string;
	/** Every key the adapter owns in that file. */
	readonly keys: readonly Key[];
	/** The value of each key for one granted database. */
	values(connect: DatabaseConnect): Record<Key, string>;
};
