import { expect, test } from "bun:test"

import { DIALING_MACHINE } from "../../../../packages/protocol/src/index"
import { homeOlderWords, homeRefusedThereWords, homeStoppedThereWords, homeUnansweredWords, homeUnlinkedWords, homeUnreadWords, homeUntakenWords, homeWaitsWords, leftUnheldWords, secretsAgainWords, stopUnansweredWords, unlinkMovingWords } from "./home-move"
import { homeAlreadyMovingWords, homeArrivingWords, homeMovingWords, homeRunsWords, homeThereWords, homeWritesWaitWords } from "./index"

type Said = (...said: readonly string[]) => string

const BUILT: readonly Said[] = [
  homeOlderWords,
  (to) => homeRefusedThereWords(to, "another"),
  (to) => homeRefusedThereWords(to, "unread"),
  (to) => homeRefusedThereWords(to, "behind"),
  homeStoppedThereWords,
  leftUnheldWords,
  homeArrivingWords,
  homeUnansweredWords,
  homeUnlinkedWords,
  homeUnreadWords,
  homeUntakenWords,
  homeWaitsWords,
  stopUnansweredWords,
  unlinkMovingWords,
  homeAlreadyMovingWords,
  homeMovingWords,
  homeRunsWords,
  homeThereWords,
  homeWritesWaitWords,
]

const sentencesOn = (machine: string): readonly string[] => [...BUILT.map((build) => build(machine, "its disk is full")), secretsAgainWords(machine, ["GitHub token"])]

test("every sentence of Home's move names the machine you sit at in the page's words and never by its id, and names a linked machine by its name", () => {
  const sat = sentencesOn(DIALING_MACHINE)
  const linked = sentencesOn("box")
  expect(sat.filter((sentence) => new RegExp(`\\b${DIALING_MACHINE}\\b`).test(sentence))).toEqual([])
  expect(linked.filter((sentence) => !sentence.includes("box"))).toEqual([])
})
