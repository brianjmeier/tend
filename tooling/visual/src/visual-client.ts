import {
  createFakeTendClient,
  type FakeTendClient,
  type FakeTendClientOptions,
  type TendClientState,
} from "../../../packages/protocol/src/client"

/**
 * The visual board uses the same stateful in-memory client as component
 * tests — `publish` included, so a harness scenario can move the board the
 * way production snapshots do.
 */
export const createVisualTendClient = (
  initialState: TendClientState,
  options?: FakeTendClientOptions,
): FakeTendClient => createFakeTendClient(initialState, options)
