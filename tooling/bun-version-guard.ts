import { bunVersionRefusal } from "./bun-version";

const refusal = bunVersionRefusal(Bun.version);
if (refusal !== undefined) throw new Error(refusal);
