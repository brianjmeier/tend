
import type { DatabaseConnect, Need, StorageAdvertise } from "../pantry-protocol";

export type DatabaseAdapter<Key extends string = string> = {
	readonly repository: string;
	readonly file: string;
	readonly keys: readonly Key[];
	values(connect: DatabaseConnect): ReadonlyMap<Key, string>;
	readonly seed?: { readonly command: readonly string[]; readonly needs: Need; readonly timeoutMs: number; readonly requires: { readonly path: string; readonly fix: string } };
	readonly storage?: { readonly compose: string; readonly service: string; readonly port: number; readonly key: Key; readonly advertise?: StorageAdvertise };
};
