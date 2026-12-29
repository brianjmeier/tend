import { packedHere } from "../../apps/daemon/src/machines/placer";
import { realWorld } from "../../packages/world/src/real";

const [daemon, code, runtime] = process.argv.slice(2);
if (!daemon || !code)
  throw new Error("Expected the peer daemon and code folder");
console.log(
  (await packedHere(realWorld().files, daemon, code, runtime)).sha256,
);
