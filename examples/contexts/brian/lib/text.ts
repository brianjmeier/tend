/**
 * The two words every context says the same way: a clipped line and an age.
 */

/** Text cut to fit, ending in an ellipsis when it had to be cut. */
export const clip = (text: string, limit: number): string =>
	text.length <= limit ? text : `${text.slice(0, limit - 1)}…`;

/** Hours read as hours this long; past it a row says days — '35h' beside
 *  '2d' is a sum, not a glance (PR-07). The prs lane clock and the Workers
 *  rows switch on the same hour, so one constant for both. */
export const DAYS_FROM_HOURS = 36;

/** An age in hours as the glance prints it. Past two days, hours stop meaning
 *  anything and the age prints in days (Brian's ruling: "83d", no tooltip). */
export const hoursWord = (hours: number): string =>
	hours >= 48 ? `${Math.floor(hours / 24)}d` : `${Math.max(0, Math.floor(hours))}h`;
