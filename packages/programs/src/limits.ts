import { LIMITS_REPORTED as REPORTED, type LimitKind } from "../../protocol/src/index"
import type { AdapterKind } from "./index"

export const LIMITS_REPORTED: Readonly<Record<AdapterKind, readonly LimitKind[]>> = REPORTED
