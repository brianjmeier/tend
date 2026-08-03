import {
  createFakeTendClient,
  type FakeTendClient,
  type FakeTendClientOptions,
  type TendClientState,
} from "./client"

/**
 * The visual canvas uses the same stateful in-memory client as component
 * tests — `publish` included, so a harness scenario can move the canvas the
 * way production snapshots do.
 */
export const createVisualTendClient = (
  initialState: TendClientState,
  options?: FakeTendClientOptions,
): FakeTendClient => createFakeTendClient(initialState, options)
