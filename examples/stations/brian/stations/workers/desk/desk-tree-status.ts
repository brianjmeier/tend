/**
 * What the daemon says about the Worker's tree as a whole, asked while the
 * desk is looking — never a watcher, Tend has none. Two facts: what git
 * says of it (`filesStatus` — the branch, the head, every changed path,
 * polled at the cadence `desk-watch.ts` sets) and every path under it as
 * one list (`filesIndex`, for finding a file from anywhere). Both are asked
 * again when the tree is said to have moved; git's own answer changing is
 * itself that word, from the other side of the agent's `filesMoved`.
 */

import { useCallback, useEffect, useRef, useState } from "react"

import { refusalOf, useTimers } from "tend/kit"

import { decodeIndexAnswer, decodeStatusAnswer } from "./desk-answers"
import { nextPollDelay } from "../lib/desk-watch"
import type { FileChange, FilesIndexAnswer, FilesStatusAnswer } from "../lib/desk-types"

type Dispatch = (action: string, input: object) => Promise<object>

/** Something asked of the daemon: on its way, answered, or refused. */
export type Standing<A> = { readonly kind: "loading" } | { readonly kind: "loaded"; readonly answer: A } | { readonly kind: "failed"; readonly message: string }

/** The folder a path sits in, or undefined at the root. */
export const folderOf = (path: string): string | undefined => (path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : undefined)

/** Every folder above a path, nearest the root first: `a`, `a/b`, … */
export const foldersAbove = (path: string): string[] => {
  const parts = path.split("/")
  parts.pop()
  const folders: string[] = []
  for (const part of parts) folders.push(folders.length === 0 ? part : `${folders[folders.length - 1]!}/${part}`)
  return folders
}

/** `monorepo · main` as the roster labels a clone, `tend · shared` a
 *  checkout: the word before the dot is the repository's. */
export const repoWordOf = (label: string): string => (label.includes(" · ") ? label.slice(0, label.indexOf(" · ")) : label)

/* ————— what git says ————— */

/** The tree as git sees it, read by the tree's rows and its eyebrow. */
export type TreeStatus = {
  readonly answer: FilesStatusAnswer
  /** Each changed path's change; a deleted file is not in the tree, but it
   *  is here so a folder can still say something moved under it. */
  readonly byPath: ReadonlyMap<string, FileChange>
  /** Every folder with a change somewhere under it. */
  readonly folders: ReadonlySet<string>
}

/** The label with the branch git says it is on in place of the one the
 *  clone was cut on — once git has answered; the label as given until then. */
export const labelOnBranch = (label: string, status: TreeStatus | null): string =>
  status === null || status.answer.kind !== "git" ? label : `${repoWordOf(label)} · ${status.answer.branch ?? "detached"}`

const treeStatusOf = (answer: FilesStatusAnswer): TreeStatus => {
  const byPath = new Map<string, FileChange>()
  const folders = new Set<string>()
  if (answer.kind === "git") {
    for (const change of answer.changes) {
      byPath.set(change.path, change)
      for (const folder of foldersAbove(change.path)) folders.add(folder)
    }
  }
  return { answer, byPath, folders }
}

/**
 * The Worker's tree as git sees it, asked for while something on the desk
 * is looking and the window is visible. `moved` counts the answers whose
 * fingerprint differed from the one before: the same signal an agent's
 * `filesMoved` is, so the tree lists its folders again and the editor reads
 * its file again.
 */
export function useTreeStatus(sessionId: string, root: string | null, dispatchRef: { readonly current: Dispatch }, wanted: boolean) {
  const [status, setStatus] = useState<TreeStatus | null>(null)
  const [moved, setMoved] = useState(0)
  const fingerprint = useRef<string | null>(null)
  /* The running poll's "ask now", for the tree's refresh press. */
  const wakeRef = useRef<() => void>(() => {})

  /* A new root is a new tree: what git said about the one before is not
     this one's. */
  useEffect(() => {
    fingerprint.current = null
    setStatus(null)
  }, [root])

  const timers = useTimers()
  useEffect(() => {
    if (!wanted || root === null) return
    let stopped = false
    let inFlight = false
    let timer: unknown
    let failures = 0
    let changedAt: number | null = null
    let lastRoundTripMs = 0
    const focused = () => document.visibilityState === "visible" && (typeof document.hasFocus !== "function" || document.hasFocus())
    const schedule = () => {
      if (stopped || document.visibilityState !== "visible") return
      const delay = nextPollDelay({ focused: focused(), sinceChangeMs: changedAt === null ? null : timers.now() - changedAt, failures, lastRoundTripMs })
      if (delay !== null) timer = timers.setTimeout(() => void poll(), delay)
    }
    const poll = async () => {
      if (stopped || inFlight) return
      inFlight = true
      const started = timers.now()
      try {
        const answer = decodeStatusAnswer(await dispatchRef.current("filesStatus", { sessionId, root }))
        if (stopped) return
        failures = 0
        const last = fingerprint.current
        const next = answer.kind === "git" ? answer.fingerprint : "none"
        if (last !== next) {
          fingerprint.current = next
          setStatus(treeStatusOf(answer))
          /* The first answer describes the tree as first listed: nothing has
             moved yet. Every later difference has. */
          if (last !== null) {
            changedAt = timers.now()
            setMoved((held) => held + 1)
          }
        }
      } catch {
        /* A refusal (no such action on an older daemon, git timing out) is
           counted and backed off from; the tree stands as last listed. */
        failures += 1
      } finally {
        lastRoundTripMs = timers.now() - started
        inFlight = false
        schedule()
      }
    }
    /* Coming back to the window is the moment a change made elsewhere is
       most likely to be waiting: ask at once, and forgive earlier refusals. */
    const wake = () => {
      if (document.visibilityState !== "visible") return
      failures = 0
      timers.clearTimeout(timer)
      void poll()
    }
    document.addEventListener("visibilitychange", wake)
    window.addEventListener("focus", wake)
    wakeRef.current = wake
    void poll()
    return () => {
      stopped = true
      timers.clearTimeout(timer)
      wakeRef.current = () => {}
      document.removeEventListener("visibilitychange", wake)
      window.removeEventListener("focus", wake)
    }
  }, [sessionId, root, wanted, dispatchRef, timers])

  /** Ask now, out of turn — the tree's own refresh press. */
  const ask = useCallback(() => wakeRef.current(), [])

  return { status, moved, ask }
}

/* ————— every path under the root ————— */

export type FileIndex = Standing<FilesIndexAnswer>

/**
 * The Worker's files as one list, asked for while something wants to find
 * one (⌘P, the tree's filter) and again whenever the tree is said to have
 * moved — the same word that re-lists the folders, so the two never
 * describe different trees for long.
 */
export function useFileIndex(sessionId: string, root: string | null, dispatchRef: { readonly current: Dispatch }, wanted: boolean, moved: string | undefined) {
  const [index, setIndex] = useState<FileIndex | null>(null)
  const generation = useRef(0)
  const ask = useCallback(() => {
    if (root === null) return
    const mine = ++generation.current
    /* A list already held stands while the next one is on its way: a
       tree that moved is still mostly the tree it was. */
    setIndex((held) => (held?.kind === "loaded" ? held : { kind: "loading" }))
    void dispatchRef.current("filesIndex", { sessionId, root }).then(
      (answer) => {
        if (generation.current !== mine) return
        try {
          setIndex({ kind: "loaded", answer: decodeIndexAnswer(answer) })
        } catch (failure) {
          setIndex({ kind: "failed", message: refusalOf(failure) })
        }
      },
      (failure: unknown) => {
        if (generation.current === mine) setIndex({ kind: "failed", message: refusalOf(failure) })
      },
    )
  }, [sessionId, root, dispatchRef])
  /* A new root is a new list; an old one's answer lands nowhere. */
  useEffect(() => {
    generation.current += 1
    setIndex(null)
  }, [root])
  useEffect(() => {
    if (!wanted) return
    ask()
  }, [wanted, moved, ask])
  return { index, ask }
}
