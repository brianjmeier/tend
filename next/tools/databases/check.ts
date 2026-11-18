import { tmpdir } from "node:os"
import { resolve } from "node:path"

import type { World } from "tend"

import { realWorld } from "../../packages/world/src/real"
import { activity, bringUp, inspect, prepare, remove, stopKeeping, type Driver, type Up } from "./supabase"

const BLOCK = 40

type Exit = Awaited<ReturnType<World["processes"]["run"]>>["exit"]

const exitWords = (exit: Exit): string => {
  if (exit.kind === "code") return `exit ${exit.code}`
  if (exit.kind === "signal") return `signal ${exit.signal}`
  return `did not start: ${exit.why}`
}

const logged = (world: World): World => ({
  ...world,
  processes: {
    ...world.processes,
    run: async (cmd, signal) => {
      const output = await world.processes.run(cmd, signal)
      console.log(`  ran ${[cmd.program, ...cmd.args].join(" ")}: ${exitWords(output.exit)}`)
      return output
    },
    pipe: async (cmd) => {
      const started = await world.processes.pipe(cmd)
      const line = [cmd.program, ...cmd.args].join(" ")
      if (started.kind !== "started") {
        console.log(`  ran ${line}: did not start (${started.kind})`)
        return started
      }
      void started.piped.group.wait().then((exit) => console.log(`  ran ${line}: ${exitWords(exit)}`))
      return started
    },
  },
})

const PASSED = ["PATH", "HOME", "DOCKER_HOST", "DOCKER_CONTEXT", "DOCKER_CONFIG"]

const answered = async (world: World, project: string, sql: string): Promise<string> => {
  const env = PASSED.flatMap((name) => {
    const value = world.env.var(name)
    return value === null ? [] : [[name, value] as const]
  })
  const output = await world.processes.run({ program: "docker", args: ["exec", `supabase_db_${project}`, "psql", "postgresql://postgres:postgres@127.0.0.1:5432/postgres", "-tA", "-c", sql], cwd: "/", env, stdin: new Uint8Array() }, null)
  return new TextDecoder().decode(output.stdout).trim()
}

const migrationsIn = async (world: World, worktree: string): Promise<number> => {
  const folder = `${worktree}/supabase/migrations`
  if ((await world.files.kind(folder)).kind !== "folder") return 0
  return (await world.files.list(folder)).filter((path) => /\/\d+_[^/]*\.sql$/.test(path)).length
}

const upWords = (up: Up): string => (up.kind === "up" ? JSON.stringify(up.connect) : `${up.kind}: ${up.why}`)

const step = async <T>(name: string, work: () => Promise<T>): Promise<T> => {
  console.log(`${name}:`)
  return work()
}

const check = async (given: string): Promise<number> => {
  const world = logged(realWorld())
  const worktree = resolve(given)
  const workdir = `${tmpdir()}/databases-check-${process.pid}`
  const project = `databases-check-${process.pid}`
  const driver: Driver = { world, cli: "supabase", signal: null }
  const inspected = await step("reading the supabase folder", () => inspect(world, worktree))
  if (inspected.kind === "refused") {
    console.log(`  refused: ${inspected.why}`)
    return 1
  }
  console.log(`  digest ${inspected.digest}`)
  try {
    await step(`writing ${workdir} in block ${BLOCK}`, () => prepare(world, worktree, workdir, project, BLOCK))
    const first = await step("building a db database", () => bringUp(driver, workdir, project, "db"))
    console.log(`  connects with ${upWords(first)}`)
    if (first.kind !== "up") return 1
    const counted = await step("reading its counters through the probe", () => activity(driver, project, first.connect))
    console.log(`  counters ${JSON.stringify(counted)}`)
    const wanted = await migrationsIn(world, worktree)
    const applied = await step("counting the migrations it applied", () => answered(world, project, "select count(*) from supabase_migrations.schema_migrations"))
    console.log(`  applied ${applied} of ${wanted}`)
    await step("writing a row to find again", () => answered(world, project, "create table databases_check (word text); insert into databases_check values ('kept')"))
    await step("stopping it, keeping its data", () => stopKeeping(driver, workdir))
    const again = await step("starting it again", () => bringUp(driver, workdir, project, "db"))
    console.log(`  connects with ${upWords(again)}`)
    const found = again.kind === "up" ? await step("reading the row back", () => answered(world, project, "select word from databases_check")) : ""
    console.log(`  the row reads ${JSON.stringify(found)}`)
    return typeof counted !== "string" && applied === String(wanted) && found === "kept" ? 0 : 1
  } finally {
    await step("removing it", () => remove(driver, workdir, project)).catch((error: unknown) => console.log(`  could not remove it: ${error instanceof Error ? error.message : String(error)}`))
  }
}

if (import.meta.main) {
  const given = process.argv[2]
  if (given === undefined) {
    console.error("usage: bun next/tools/databases/check.ts <folder that holds a supabase/ folder>")
    process.exit(2)
  }
  process.exit(await check(given))
}
