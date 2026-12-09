import { stampOf, type Trouble } from "tend"

export const ROUNDS_AT_MOST = 3

export const UNREADABLE_LOOP = "the review loop could not read what it keeps for your work, so nothing was handed in: it is not in the shape the loop writes. The person ends this Builder and starts its work again with review-loop.start"

const ANSWER_WITHIN_MS = 24 * 60 * 60 * 1000

export const NOT_A_PULL_REQUEST = "pullRequest is the link of your work's pull request, as https://github.com/<owner>/<repository>/pull/<number>: nothing is handed in"

export const NOT_IN_A_LOOP = "no review loop started you, so nothing is handed in: a Builder the head of a garden starts with review-loop.start hands its work in"

export const notTendedWords = (link: string, tended: readonly string[]): string =>
  `${link} is not a pull request you tend, so nothing is handed in: ${tended.length === 0 ? "you tend none" : `you tend ${tended.join(", ")}`}. Hand in the one pr.open opened for your work`

export const draftLetter = (link: string, why: string): string => `Your pull request ${link} stays a draft: ${why}`

export const APPROVED_ALREADY = "this work is approved, and an approval is of the pull request its Reviewer read: nothing more is handed in on it. New work is a new Builder, started by the head of the garden"

export const handedInWords = "Your work is handed in, and a Reviewer reads it now. You are woken once it finishes: end your turn rather than wait in it."

export const NO_MORE_ROUNDS = `${ROUNDS_AT_MOST} rounds of review ran on your work, and no more start by themselves: the person is asked what comes next.`

export const reviewerGoneTrouble = (name: string, now: number): Trouble => ({
  key: "reviewer-gone",
  holdsUp: `the review of ${name}'s work`,
  context: `The Reviewer of ${name}'s work ended before it posted its review, so that work is not reviewed.`,
  questions: [
    {
      question: `What should ${name} do?`,
      options: [
        { label: "Hand it in again", consequence: `${name} hands its work in again, and a new Reviewer reads it.`, lean: true, whole: null },
        { label: "Go on unreviewed", consequence: `${name} carries on, and no review starts.`, lean: false, whole: null },
      ],
      several: false,
    },
  ],
  wait: { kind: "blocks" },
  answerBy: stampOf(now + ANSWER_WITHIN_MS),
  field: { kind: "choice" },
})

export const roundsTrouble = (name: string, now: number): Trouble => ({
  key: "rounds-of-review",
  holdsUp: `${name}'s work, which waits for another review`,
  context: `${name} handed its work in again after ${ROUNDS_AT_MOST} rounds of review, and no fourth review starts by itself.`,
  questions: [
    {
      question: `What should ${name} do?`,
      options: [
        { label: "Wait for me", consequence: `${name} waits while you read its work yourself.`, lean: true, whole: null },
        { label: "Go on unreviewed", consequence: `${name} carries on, and no review starts.`, lean: false, whole: null },
      ],
      several: false,
    },
  ],
  wait: { kind: "blocks" },
  answerBy: stampOf(now + ANSWER_WITHIN_MS),
  field: { kind: "choice" },
})

export const START_SAYS = `Starts a Builder in your garden for one ticket of a plan the person agreed: call it once for each ticket they asked to build, with a key of that ticket's own and a brief that holds all the Builder needs, since it starts from that brief alone. Asked again with the same key and brief it answers the Builder it started and starts none. Its work is reviewed when it hands it in, and approved work leaves draft once its checks pass. After your last start, tell the person in one line that the Builders stand on your board's graph, where they speak to each one: do not relay what a Builder says.`

export const FLOW_NAME = "Who builds what"

export const FLOW_PROPOSED = `${FLOW_NAME}: each Builder, its Reviewer and where it stands`

export const NOTHING_STARTED = "No Builder yet: agree a plan with this garden's Tendy, and one Builder starts for each ticket."

export const FLOW_SAYS = "The Builders you started with review-loop.start and their Reviewers, as the person sees them on your board: each one's id and where its work stands, and who started or reviews whom. The person reads the same graph, so do not tell them what it shows."

export const PLAN_TO_BUILDERS = "from-a-plan-to-builders"

export const PLAN_TO_BUILDERS_WHEN = "Read when the person agrees a plan of tickets, or asks you to build some of them: how one Builder is started for each ticket, and what you do after."

export const PLAN_TO_BUILDERS_BODY = `When the person agrees a plan, start one Builder for each ticket with \`review-loop.start\`. When they ask for some tickets only, start those only. Start nothing before they agree, and nothing for a question about the plan: what is left, what a ticket means or how long it takes is answered in words.

Each start takes:

- key: that ticket's own name, as its id or a few words, and another ticket takes another key. The same key and brief again starts no second Builder.
- brief: all the Builder needs to build that ticket alone, since it starts from the brief and not from this conversation: what the ticket asks and why, what done looks like, where in the code to begin, and what must not change.

Start every Builder asked for in one turn. After the starts your part is done. Each Builder hands its work to a Reviewer through the loop, and an approved pull request leaves draft by itself once its checks pass. Tell the person in one line that the Builders stand on this garden's graph, then stop. Do not follow the Builders, do not relay what a Builder or Reviewer says, and do not answer for them: the person speaks to each one directly. When you need to know where each stands, read \`review-loop.flow\`.`

export const reviewedWords = (reviewer: string, verdict: string, summary: string): string => `${reviewer} finished: ${verdict}: ${summary}`
