import { scriptedFraming, windowNonce } from "../../../../apps/app/src/regions/framing"

Object.defineProperty(globalThis, "tendFraming", { value: Object.freeze({ scriptedFraming, windowNonce }) })
