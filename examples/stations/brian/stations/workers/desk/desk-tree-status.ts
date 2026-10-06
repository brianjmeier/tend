
import { useCallback, useEffect, useRef, useState } from "react"

import { refusalOf, useTimers } from "tend/kit"

import { decodeIndexAnswer, decodeStatusAnswer } from "./desk-answers"
import { nextPollDelay } from "../lib/desk-watch"
import type { FileChange, FilesIndexAnswer, FilesStatusAnswer } from "../lib/desk-types"

type Dispatch = (action: string, input: object) => Promise<object>

export type Standing<A> = { readonly kind: "loading" } | { readonly kind: "loaded"; readonly answer: A } | { readonly kind: "failed"; readonly message: string }

export const folderOf = (path: string): string | undefined => (path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : undefined)

export const foldersAbove = (path: string): string[] => {
  const parts = path.split("/")
  parts.pop()
  const folders: string[] = []
  for (const part of parts) folders.push(folders.length === 0 ? part : `${folders[folders.length - 1]!}/${part}`)
  return folders
}

export const repoWordOf = (label: string): string => (label.includes(" · ") ? label.slice(0, label.indexOf(" · ")) : label)


export type TreeStatus = {
  readonly answer: FilesStatusAnswer
  readonly byPath: ReadonlyMap<string, FileChange>
  readonly folders: ReadonlySet<string>
}

export const labelOnBranch = (label: string, status: TreeStatus | null): string =>
  status === null ? repoWordOf(label) : status.answer.kind !== "git" ? label : `${repoWordOf(label)} · ${status.answer.branch ?? "detached"}`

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

export function useTreeStatus(sessionId: string, root: string | null, dispatchRef: { readonly current: Dispatch }, wanted: boolean) {
  const [status, setStatus] = useState<TreeStatus | null>(null)
  const [moved, setMoved] = useState(0)
  const fingerprint = useRef<string | null>(null)
  const wakeRef = useRef<() => void>(() => {})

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
          if (last !== null) {
            changedAt = timers.now()
            setMoved((held) => held + 1)
          }
        }
      } catch {
        failures += 1
      } finally {
        lastRoundTripMs = timers.now() - started
        inFlight = false
        schedule()
      }
    }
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

  const ask = useCallback(() => wakeRef.current(), [])

  return { status, moved, ask }
}


export type FileIndex = Standing<FilesIndexAnswer>

export function useFileIndex(sessionId: string, root: string | null, dispatchRef: { readonly current: Dispatch }, wanted: boolean, moved: string | undefined) {
  const [index, setIndex] = useState<FileIndex | null>(null)
  const generation = useRef(0)
  const ask = useCallback(() => {
    if (root === null) return
    const mine = ++generation.current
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
