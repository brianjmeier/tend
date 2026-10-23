import { speakably } from "../../../../packages/protocol/src/errors"
import type { UpdateRequestInput, UpdateSnapshotAnswer, UpdateStatusAnswer } from "../../../../packages/tend/src/index"

export type UpdateLine = {
  report(line: string): void
  status(): UpdateStatusAnswer
  install(input: UpdateRequestInput): Promise<UpdateSnapshotAnswer>
  switch(input: UpdateRequestInput): Promise<UpdateSnapshotAnswer>
}

/** The Tend app's own update owner, reached from the daemon. Each answer is
 *  the app's update snapshot, or null when no app listens. */
export type AppUpdates = {
  state(): Promise<unknown>
  install(token: string): Promise<unknown>
  switchNow(): Promise<unknown>
}

export const NO_APP_ATTACHED = "Install from the Mac app; this daemon has no app attached."
const NOTHING_READY = "Nothing is ready to install; run install:local first."

type AppSnapshot = UpdateSnapshotAnswer & { token?: string }

const record = (value: unknown): Record<string, unknown> | undefined =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : undefined

const snapshotOf = (value: unknown): AppSnapshot => {
  if (value === null) speakably(NO_APP_ATTACHED)
  const row = record(value)
  if (row === undefined || typeof row.phase !== "string" || typeof row.currentVersion !== "string") {
    throw new Error("The Tend app answered with an unreadable update state.")
  }
  const staged = record(row.staged)
  const waiting = record(row.waiting)
  return {
    phase: row.phase,
    currentVersion: row.currentVersion,
    ...(typeof row.version === "string" ? { version: row.version } : {}),
    ...(typeof row.token === "string" ? { token: row.token } : {}),
    ...(staged !== undefined && typeof staged.buildId === "string" ? { staged: { buildId: staged.buildId, untested: staged.untested === true } } : {}),
    ...(waiting !== undefined && typeof waiting.conversations === "number" && typeof waiting.remote === "number"
      ? { waiting: { conversations: waiting.conversations, remote: waiting.remote, deploy: typeof waiting.deploy === "string" ? waiting.deploy : null } }
      : {}),
    ...(typeof row.message === "string" ? { message: row.message } : {}),
  }
}

const answerOf = (value: unknown): UpdateSnapshotAnswer => {
  const { token: _token, ...answer } = snapshotOf(value)
  return answer
}

export const createUpdateLine = (app: AppUpdates): UpdateLine => {
  let reported: string | undefined
  const offered = async (build: string | undefined): Promise<AppSnapshot> => {
    const snapshot = snapshotOf(await app.state())
    const ready = snapshot.staged?.buildId
    if (build !== undefined && ready !== undefined && ready !== build) speakably(`The ready build is ${ready}, not ${build}.`)
    return snapshot
  }
  return {
    report: line => { reported = line },
    status: () => reported === undefined
      ? speakably("The Tend app has not reported its update state to this daemon.")
      : { line: reported },
    install: async ({ build }) => {
      const snapshot = await offered(build)
      if (snapshot.phase === "waiting") speakably(`${snapshot.staged?.buildId ?? snapshot.version} already waits to install; tend update switch switches now.`)
      if (snapshot.phase !== "staged" || snapshot.token === undefined) speakably(NOTHING_READY)
      return answerOf(await app.install(snapshot.token))
    },
    switch: async ({ build }) => {
      const snapshot = await offered(build)
      if (snapshot.phase === "staged") speakably(`${snapshot.staged?.buildId ?? snapshot.version} is ready but not installing; tend update install starts it.`)
      if (snapshot.phase !== "waiting") speakably(NOTHING_READY)
      return answerOf(await app.switchNow())
    },
  }
}

export const createRemoteUpdateLine = (machineId: string): UpdateLine => {
  const refuse = (): never => speakably(`Tend's update state is known only to the daemon on the computer that runs the Tend app; this daemon runs on ${machineId}.`)
  const unattached = async (): Promise<never> => speakably(NO_APP_ATTACHED)
  return { report: refuse, status: refuse, install: unattached, switch: unattached }
}
