import { packedHere } from "../../apps/daemon/src/machines/placer";
import { realWorld } from "../../packages/world/src/real";

// Run under the same Bun as the app. Gzip output changed between Bun 1.4 and 1.5.
const [daemon, code, runtime] = process.argv.slice(2);
if (!daemon || !code)
  throw new Error("Expected the peer daemon and code folder");
console.log(
  (await packedHere(realWorld().files, daemon, code, runtime)).sha256,
);
