import { createRequire } from "node:module";

const READY = Symbol.for("tend.test-dom.ready");

if (Reflect.get(globalThis, READY) !== true) {
  const req = createRequire(import.meta.url);
  req("../apps/app/test-support/test-dom.ts");
  Reflect.set(globalThis, READY, true);
}
