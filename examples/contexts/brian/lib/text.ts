/**
 * The two words every context says the same way: a clipped line and an age.
 */

/** Text cut to fit, ending in an ellipsis when it had to be cut. */
export const clip = (text: string, limit: number): string =>
	text.length <= limit ? text : `${text.slice(0, limit - 1)}…`;

/** Hours read as hours this long; past it a row says days — '1d', never
 *  '31h' (PR-07; PR design ruling 11, the same day the kit's ageOf turns).
 *  The prs lane clock and the Workers rows switch on the same hour, so one
 *  constant for both. */
export const DAYS_FROM_HOURS = 24;

/** An age in hours as the glance prints it. Past two days, hours stop meaning
 *  anything and the age prints in days (Brian's ruling: "83d", no tooltip). */
export const hoursWord = (hours: number): string =>
	hours >= 48 ? `${Math.floor(hours / 24)}d` : `${Math.max(0, Math.floor(hours))}h`;
