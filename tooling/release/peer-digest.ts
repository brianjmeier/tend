import { packedHere } from "../../apps/daemon/src/machines/placer";
import { realWorld } from "../../packages/world/src/real";

// Run under the same Bun as the app. Gzip output changed between Bun 1.4 and 1.5.
const [runtime, code] = process.argv.slice(2);
if (!runtime || !code)
  throw new Error("Expected the peer runtime and code folder");
console.log((await packedHere(realWorld().files, runtime, code)).sha256);
