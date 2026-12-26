import { createContext, useEffect, useMemo, useRef, useState } from "react";

import type { Client } from "../../../../packages/client/src/index";
import {
  changesWhatIsSaid,
  type FoundIn,
  type Row,
  type TendyId,
} from "../../../../packages/protocol/src/index";
import type { Transcript } from "../conversation/transcript";
import { useTimers } from "../kit/timers";
import { outcomeOf } from "../outcome";

/** A message that says the words: its row, in the conversation that holds it. */
export type Hit = { readonly tendy: TendyId; readonly row: number };

type Looked =
  | { readonly kind: "nothing" }
  | {
      readonly kind: "found";
      readonly words: string;
      readonly hits: readonly Hit[];
      readonly near: readonly string[];
    }
  | { readonly kind: "failed"; readonly words: string; readonly why: string };

export type Finding = {
  readonly tendy: TendyId;
  readonly asked: number;
  readonly words: string;
  readonly say: (words: string) => void;
  /** Newest first. Null until the words as they stand were looked up. */
  readonly hits: readonly Hit[] | null;
  /** The words to mark in them when none says exactly what was looked for. */
  readonly near: readonly string[];
  /** The message gone to, a new one each time it is gone to again. */
  readonly hit: Hit | null;
  readonly at: number;
  readonly why: string | null;
  readonly older: () => void;
  readonly newer: () => void;
  readonly close: () => void;
};

export const FinderContext = createContext<Finding | null>(null);

const LOOKS_AFTER_MS = 150;

export const NO_WORDS: readonly string[] = [];

const NOTHING: Looked = { kind: "nothing" };

const newestFirst = (found: readonly FoundIn[]): readonly Hit[] =>
  found
    .flatMap((one) => one.rows.map((row) => ({ tendy: one.tendy, row })))
    .reverse();

const placeOf = (hits: readonly Hit[], hit: Hit | null): number =>
  hits.findIndex((one) => one.tendy === hit?.tendy && one.row === hit.row);

const lastSaid = (rows: readonly Row[]): number | null => {
  for (let at = rows.length - 1; at >= 0; at -= 1)
    if (changesWhatIsSaid(rows[at]!.row)) return rows[at]!.n;
  return null;
};

export type Finder = {
  readonly finding: Finding | null;
  /** With the words to look for, or null to leave them as they were. */
  readonly open: (words: string | null) => void;
};

export const useFinder = (
  client: Client,
  tendy: TendyId,
  transcript: Transcript,
): Finder => {
  const timers = useTimers();
  const [asked, setAsked] = useState(0);
  const [words, setWords] = useState("");
  const [looked, setLooked] = useState<Looked>(NOTHING);
  const [hit, setHit] = useState<Hit | null>(null);
  const opened = asked > 0;
  const wanted = opened && words.trim() !== "" ? words : null;
  const newest = useMemo(
    () =>
      wanted === null || transcript.kind !== "read"
        ? null
        : lastSaid(transcript.rows),
    [wanted, transcript],
  );
  const latest = useRef(wanted);
  latest.current = wanted;
  useEffect(() => {
    if (wanted === null) return setLooked(NOTHING);
    const timer = timers.setTimeout(() => {
      void client
        .call("tendies.find", { tendy, words: wanted })
        .then((called) => {
          if (latest.current !== wanted) return;
          const outcome = outcomeOf(called);
          if (outcome.kind !== "answer")
            return setLooked({
              kind: "failed",
              words: wanted,
              why: outcome.why,
            });
          const { found, near } = outcome.answer;
          const hits = newestFirst(found);
          setLooked({ kind: "found", words: wanted, hits, near });
          setHit((was) => (placeOf(hits, was) >= 0 ? was : (hits[0] ?? null)));
        });
    }, LOOKS_AFTER_MS);
    return () => timers.clearTimeout(timer);
  }, [client, tendy, timers, wanted, newest]);
  const finding = useMemo((): Finding | null => {
    if (!opened) return null;
    const settled = looked.kind !== "nothing" && looked.words === wanted;
    const hits = settled && looked.kind === "found" ? looked.hits : null;
    const at = hits === null ? -1 : placeOf(hits, hit);
    const step = (by: number) => (): void => {
      if (hits === null || hits.length === 0) return;
      setHit({ ...hits[(at + by + hits.length) % hits.length]! });
    };
    return {
      tendy,
      asked,
      words,
      say: setWords,
      hits,
      near: settled && looked.kind === "found" ? looked.near : NO_WORDS,
      hit: hits === null ? null : hit,
      at,
      why: settled && looked.kind === "failed" ? looked.why : null,
      older: step(1),
      newer: step(-1),
      close: () => {
        setAsked(0);
        setHit(null);
      },
    };
  }, [opened, tendy, asked, words, wanted, looked, hit]);
  return {
    finding,
    open: (words) => {
      if (words !== null) setWords(words);
      setAsked((was) => was + 1);
    },
  };
};
