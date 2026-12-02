import type { Json } from "tend"

import type { PrFacts } from "../github/facts"
import type { PrRef } from "./reads"
import type { PrRecord } from "./record"
import type { Rulings } from "./rulings"
import type { Train } from "./train"

export const TRAIN_NAME = "The merge train"

export const TRAIN_NONE = "No pull request is on this garden's train yet."

export type Seen = { readonly pull: PrRef; readonly facts: PrFacts | null; readonly record: PrRecord; readonly holder: string | null }

export const drawTrain = (_train: Train, _seen: readonly Seen[], _rulings: Rulings): Json => ({ name: TRAIN_NAME, none: TRAIN_NONE, nodes: [], edges: [] })
