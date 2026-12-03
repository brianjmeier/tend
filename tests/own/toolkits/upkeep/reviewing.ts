import type { TendyId } from "tend"

import { plantedWith, README_ORDER, repositoryOf, said, TICKETS, type Row } from "./fixtures"

const MINUTE = 60_000

const HEAD = "1111111111111111111111111111111111111111"

export const BASE = "3333333333333333333333333333333333333333"

export const SENSOR = "backlog/shelf-lights/issues/20-motion-sensor.md"

const SENSOR_TITLE = "A motion sensor wakes the lights"

const ONLY_SENSOR = TICKETS.filter((one) => one.status !== "ready-for-agent" || one.path === SENSOR)

export const reviewedWith = async (roles: Parameters<typeof plantedWith>[0]) => {
  const bench = plantedWith(roles)
  bench.serve(repositoryOf(HEAD, ONLY_SENSOR, README_ORDER), [])
  bench.g.choose("automations", "on")
  await bench.g.advance(MINUTE)
  const builder = bench.g.record().starts.find((one) => String(one.role) === "upkeep-builder")?.tendy
  if (builder === undefined) throw new Error("no Builder started")
  bench.g.worktree(builder, "https://github.com/o/shed.git")
  const at = (args: readonly string[]) => ["-C", bench.checkout, ...args]
  const headAt = (sha: string, ahead: string) => {
    bench.g.world.processes.scriptArgs("git", at(["rev-parse", "--verify", "--quiet", `refs/heads/${builder}^{commit}`]), { kind: "ends", output: said(`${sha}\n`) })
    bench.g.world.processes.scriptArgs("git", at(["rev-list", "--count", `origin/main..${sha}`]), { kind: "ends", output: said(`${ahead}\n`) })
    bench.g.world.processes.scriptArgs("git", at(["merge-base", "origin/main", sha]), { kind: "ends", output: said(`${BASE}\n`) })
    bench.g.world.processes.scriptArgs("git", at(["diff", "--binary", BASE, sha]), { kind: "ends", output: said(`diff of ${sha}\n`) })
  }
  const commit = (sha: string, patch: string, ahead: string) => {
    headAt(sha, ahead)
    bench.g.world.processes.scriptOnce("git", at(["patch-id", "--verbatim"]), { kind: "ends", output: said(patch === "" ? "" : `${patch} ${sha}\n`) })
  }
  const handIn = (sha: string) => bench.g.tendOf(builder).call("upkeep.handIn", { commit: sha })
  const reviewers = (): readonly TendyId[] => bench.g.record().starts.filter((one) => String(one.role) === "reviewer").map((one) => one.tendy)
  const rowOf = async (): Promise<Row | undefined> => (await bench.board()).items.find((one) => one.title === SENSOR_TITLE)
  const post = (reviewer: TendyId, verdict: "approve" | "ask for changes", words: string) => bench.g.tendOf(reviewer).call("review.post", { verdict, words })
  const mailsTo = (tendy: TendyId): readonly string[] => bench.g.record().mails.filter((one) => one.to === tendy).map((one) => one.body)
  return { ...bench, builder, headAt, commit, handIn, reviewers, rowOf, post, mailsTo }
}
