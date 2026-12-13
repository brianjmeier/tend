import type { Served } from "../../../../packages/world/src/index"
import { HEALTH_PATH } from "../../../../packages/protocol/src/health"
import { healthFor, PROVEN_ON, WIRE_0_1_76 } from "./wire-0-1-76"

export type PhoneWire = { served(path: string, served: Served): Served }

export const BEFORE_PUSH = "n6jqaehej3aug"

const prior: PhoneWire = { served: (path, served) => path === HEALTH_PATH && served.status === 200 ? healthFor(BEFORE_PUSH)(served) : served }

export type PhoneWires = { readonly prior: PhoneWire; readonly asked: PhoneWire; readonly unasked: PhoneWire }

const THIS_WIRE: PhoneWire = { served: (_path, served) => served }

export const phoneWires = (current: string): PhoneWires => ({ prior: current === PROVEN_ON ? prior : THIS_WIRE, asked: THIS_WIRE, unasked: current === PROVEN_ON ? WIRE_0_1_76 : THIS_WIRE })
