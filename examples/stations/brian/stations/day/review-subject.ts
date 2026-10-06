/** Resolve a review from Day's current facts, never from a caller-supplied title.
 * Session/board rendering remains the ordinary Tend session surface. */
import type { State } from './memory'
import { clip, oneLine } from './lib/text'
import { eligibleMeetings, occurrenceKeyOf } from './calendar/occurrence'
import { heldMeetingOf } from './lib/meeting-transcript'
import { readIdOf } from './meeting-transcripts'
import { proposalLineOf, titleOfProposal } from './assistant-proposal'
import type { PlanningClock, Instant } from './time'
import type { ReviewKind, ReviewSubject } from './review-sessions'
import type { DrawnCatchUp } from './presentation'

export const reviewSubjectOf = (state: State, kind: ReviewKind, id: string | undefined, clock: PlanningClock, at: Instant): ReviewSubject => {
  const day = clock.dayOf(at)
  if (kind === 'transcript') {
    if (!id) throw new Error('Choose a meeting to review.')
    const meeting = eligibleMeetings(state.calendar.occurrences, state.calendar.selectedCalendarIds, []).find((candidate) =>
      occurrenceKeyOf(candidate) === id || readIdOf(heldMeetingOf(candidate)) === id)
    if (!meeting) throw new Error('This calendar entry has no confirmed meeting information. Choose a meeting from the current Day view.')
    if (meeting.end > at) throw new Error('This meeting has not ended. Open its review after it finishes.')
    return {
      kind, id: occurrenceKeyOf(meeting), title: `${clip(oneLine(meeting.title || 'Meeting'), 155)} — working notes`,
      details: [
        `Calendar title: ${meeting.title || 'Untitled meeting'}.`,
        `Calendar occurrence: ${occurrenceKeyOf(meeting)}.`,
        `Starts: ${new Date(meeting.start).toISOString()}. Ends: ${new Date(meeting.end).toISOString()}.`,
        'Verify the recording against this exact occurrence before reading it. A calendar entry is not proof that a transcript exists.',
        'If no recording matches, explain that here and wait for the person. Do not create a polling monitor, delegate a hidden reader, or choose a different recording.',
      ].join('\n'),
    }
  }
  if (kind === 'proposal') {
    if (!id) throw new Error('Choose a proposal to review.')
    const proposal = state.assistantProposals.find((entry) => entry.id === id)
    if (!proposal) throw new Error('This proposal is no longer waiting. Reopen Day to see the current proposals.')
    return {
      kind, id: proposal.id, title: `${clip(oneLine(titleOfProposal(proposal)), 155)} — review`,
      details: `Review this current proposal with the person.\n${proposalLineOf(proposal, clock)}\n${JSON.stringify(proposal).length > 12_000 ? `${JSON.stringify(proposal).slice(0, 12_000)}\n[Source preview truncated. Ask for any missing detail before forming a conclusion.]` : JSON.stringify(proposal)}\nRead the current Day again before proposing a revision; do not apply it yourself.`,
    }
  }
  if (id !== undefined && id !== '' && id !== day) throw new Error('That planning day is no longer current. Reopen Day before starting this review.')
  const titles: Record<Exclude<ReviewKind, 'transcript' | 'proposal'>, string> = {
    planning: 'Planning — working notes', catchup: 'Catch up — working notes', wrapup: 'Wrap up — working notes',
  }
  const directions: Record<Exclude<ReviewKind, 'transcript' | 'proposal'>, string> = {
    planning: 'Read today’s goals, actual calendar, blocks and Later. Discuss priorities and conflicts before proposing a plan.',
    catchup: 'Read the current Day and explain what is known about work while the person was away. Distinguish decisions from proposals and missing evidence; ask rather than inventing an account.',
    wrapup: 'Discuss unfinished work, what to keep for later and tomorrow, and possible overnight work. Prepare proposals together. Opening this conversation does not end the day, start night work, publish a report, or contact anyone.',
  }
  return { kind, id: day, title: titles[kind], details: `Planning day: ${day}.\n${directions[kind]}` }
}

/** The same authored catch-up facts shown to the person, with account provenance explicit. */
export const catchUpReviewProse = (catchUp: DrawnCatchUp): string => [
  'Catch up:',
  ...[...catchUp.waiting, ...catchUp.answered].map((row) => [
    `${row.id} · ${row.state} · ${row.workerTitle}`,
    `Question: ${row.question}`,
    `Recorded answer: ${row.answer || '(none)'}`,
    `Reason: ${row.reason}`,
    row.reading ? `Agent’s evidence account (not independently verified here): ${row.reading}` : '',
    row.undo ? `How to revisit: ${row.undo}` : '',
  ].filter(Boolean).join('\n')),
  ...(!catchUp.waiting.length && !catchUp.answered.length ? ['No decisions waiting in the current catch-up view.'] : []),
].join('\n\n')
