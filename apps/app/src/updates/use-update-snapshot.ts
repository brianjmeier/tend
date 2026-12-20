import { useEffect, useRef, useState } from "react";

import { newerVersion } from "../../../../packages/protocol/src/index";
import type { UpdateSnapshot, UpdatesPort } from "./updates";

const failureWords = (error: unknown): string => {
  if (error instanceof Error && error.message !== "") return error.message;
  if (typeof error === "string" && error !== "") return error;
  return "Tend could not complete the update request.";
};

export type Followed = {
  readonly snapshot: UpdateSnapshot | null;
  readonly failure: string | null;
  readonly reconnect: () => void;
  readonly accept: (next: UpdateSnapshot) => void;
  readonly fail: (error: unknown) => void;
};

export const useUpdateSnapshot = (port: UpdatesPort): Followed => {
  const [attempt, setAttempt] = useState(0);
  const [snapshot, setSnapshot] = useState<UpdateSnapshot | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const latest = useRef<UpdateSnapshot | null>(null);
  const alive = useRef(false);
  const accept = (next: UpdateSnapshot): void => {
    if (
      !alive.current ||
      (latest.current !== null && next.revision <= latest.current.revision)
    )
      return;
    latest.current = next;
    setSnapshot(next);
    setFailure(null);
  };
  const fail = (error: unknown): void => {
    if (alive.current) setFailure(failureWords(error));
  };
  useEffect(() => {
    alive.current = true;
    let active = true;
    let dispose: (() => void) | null = null;
    void port
      .subscribe((next) => {
        if (active) accept(next);
      })
      .then((release) => {
        if (!active) return release();
        dispose = release;
        return port.state().then((next) => {
          if (active) accept(next);
        });
      })
      .catch((error: unknown) => {
        if (active) fail(error);
      });
    return () => {
      active = false;
      alive.current = false;
      if (dispose !== null) dispose();
    };
  }, [port, attempt]);
  const reconnect = () => {
    setFailure(null);
    setAttempt((value) => value + 1);
  };
  const shown: UpdateSnapshot | null =
    snapshot?.phase === "available" &&
    !newerVersion(snapshot.version, snapshot.currentVersion)
      ? {
          ...snapshot,
          phase: "idle",
          version: null,
          token: null,
          notes: null,
          message: null,
        }
      : snapshot;
  return { snapshot: shown, failure, accept, fail, reconnect };
};
