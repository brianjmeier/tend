import { Icon, Press, Refusal, Segmented, useScreen } from "tend/kit"

import type { DayDrawLike } from "./presentation"
import type { MeetingBand } from "./calendar/screen"

const completedReview = (meeting: MeetingBand) => meeting.kind === "meeting" && meeting.when === "past" && !meeting.skipped

export const reviewItemCount = (draw: DayDrawLike): number =>
	(draw.needsYou?.total ?? 0) + draw.catchUp.answered.length + draw.calendar.meetings.filter(completedReview).length

export type DaySection = "plan" | "reviews" | "later"

const SECTION_OPTIONS = [
	{ value: "plan", label: "Plan" },
	{ value: "reviews", label: "Reviews" },
	{ value: "later", label: "Later" },
] as const

/** Compact authored navigation between Day's real plan, reviews and Later sections. */
export function DaySectionNav({ value, onChange, reviews, later }: {
	readonly value: DaySection
	readonly onChange: (section: DaySection) => void
	readonly reviews: number
	readonly later: number
}) {
	const phone = useScreen().kind === "phone"
	return <nav aria-label="Day sections" data-day-navigation="" className="sticky top-0 z-20 flex flex-wrap items-center gap-3 border-b border-line bg-paper px-2 py-2">
		<Segmented size={phone ? "touch" : "sm"} className="phone:[&_[role=radio]]:min-h-11" label="Day sections" value={value} options={SECTION_OPTIONS.map((option) => ({ ...option, label: option.value === "reviews" ? `${option.label} · ${reviews}` : option.value === "later" ? `${option.label} · ${later}` : option.label }))} onChange={onChange} />
		<span className="min-w-2 flex-1" />
		<span className="hidden text-note text-muted phone:inline">Plan and review with a Day session</span>
	</nav>
}

/** Completed, classified meetings can be reviewed explicitly; other calendar events remain visible without meeting actions. */
export function MeetingReviews({ meetings, stateOf, onCheckTranscript }: {
	readonly meetings: readonly MeetingBand[]
	readonly stateOf: (meeting: MeetingBand) => { readonly busy: boolean; readonly failure: string }
	readonly onCheckTranscript: (meeting: MeetingBand) => void
}) {
	const phone = useScreen().kind === "phone"
	const completedMeetings = meetings.filter(completedReview)
	if (completedMeetings.length === 0) return null
	return <section aria-labelledby="day-meeting-reviews-title" data-meeting-reviews="" className="mb-3">
		<div className="flex items-center gap-2 border-b border-line py-2">
			<Icon name="clock" size={14} className="text-muted" />
			<h3 id="day-meeting-reviews-title" className="text-row-title font-medium text-ink">Completed meetings</h3>
			<span className="text-note text-muted">{completedMeetings.length}</span>
		</div>
		{completedMeetings.map((meeting) => {
			const state = stateOf(meeting)
			return <div key={meeting.key} data-meeting-review={meeting.key} className="flex flex-wrap items-center gap-2 border-b border-line px-2 py-2">
				<span className="min-w-0 flex-1 truncate text-row-title text-ink" title={meeting.title}>{meeting.title}</span>
				<span className="text-note tabular-nums text-muted">{meeting.spanLabel}</span>
				<Press kind="quiet" size={phone ? "touch" : "sm"} className={phone ? "min-h-11" : undefined} icon="file" busy={state.busy} onClick={() => onCheckTranscript(meeting)}>Review meeting</Press>
				<Refusal text={state.failure} />
			</div>
		})}
	</section>
}
