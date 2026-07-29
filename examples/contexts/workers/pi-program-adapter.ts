import {
  buildPiPersonalSubscriptionLaunch,
  defaultPiPersonalSubscriptionExtensions,
  type PiProfileExtensions,
} from "../../profiles/pi-personal-subscription/profile"
import type { WorkerHarnessAdapter } from "./worker-session"

const workerPrompt = (sessionId: string, task: string): string => `
You are ${sessionId}, a Tend worker. Work from the dedicated workspace Tend
prepared for this session. Inspect the repository before changing it, keep
changes focused, and report the verification you ran.

Your assigned task:
${task}
`.trim()

export interface CreatePiWorkerHarnessAdapterOptions {
  /**
   * Where each worker's isolated pi conversation history lives. Required: the
   * entry file passes `join(tend.stateDirectory("workers"), "sessions")`;
   * tests pass a stub absolute path.
   */
  readonly sessionRoot: string
  readonly extensions?: PiProfileExtensions
}

export const createPiWorkerHarnessAdapter = ({
  sessionRoot,
  extensions = defaultPiPersonalSubscriptionExtensions(),
}: CreatePiWorkerHarnessAdapterOptions): WorkerHarnessAdapter => ({
  launch: ({ sessionId, task }) =>
    buildPiPersonalSubscriptionLaunch({
      sessionId,
      sessionRoot,
      ...(task === undefined ? {} : { initialPrompt: workerPrompt(sessionId, task) }),
      extensions,
    }),
})
