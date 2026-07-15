import {
  createFakeTendClient,
  type FakeTendClientOptions,
  type TendClientPort,
  type TendClientState,
} from "./client"

/**
 * The visual canvas uses the same stateful in-memory client as component tests,
 * so archive and transfer complete visibly instead of stopping at a mock RPC.
 */
export const createVisualTendClient = (
  initialState: TendClientState,
  options?: FakeTendClientOptions,
): TendClientPort => createFakeTendClient(initialState, options)
