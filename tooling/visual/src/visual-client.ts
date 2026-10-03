import {
  createFakeTendClient,
  type FakeTendClient,
  type FakeTendClientOptions,
  type TendClientState,
} from "../../../packages/protocol/src/client"

export const createVisualTendClient = (
  initialState: TendClientState,
  options?: FakeTendClientOptions,
): FakeTendClient => createFakeTendClient(initialState, options)
