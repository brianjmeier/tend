
import type { DatabaseConnect } from "../pantry-protocol";

export type DatabaseAdapter<Key extends string = string> = {
	readonly repository: string;
	readonly file: string;
	readonly keys: readonly Key[];
	values(connect: DatabaseConnect): ReadonlyMap<Key, string>;
};
