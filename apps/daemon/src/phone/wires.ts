import type { Served } from "../../../../packages/world/src/index"
import { PROVEN_ON, WIRE_0_1_76 } from "./wire-0-1-76"

export type PhoneWire = { served(path: string, served: Served): Served }

export type PhoneWires = { readonly asked: PhoneWire; readonly unasked: PhoneWire }

const THIS_WIRE: PhoneWire = { served: (_path, served) => served }

export const phoneWires = (current: string): PhoneWires => ({ asked: THIS_WIRE, unasked: current === PROVEN_ON ? WIRE_0_1_76 : THIS_WIRE })
