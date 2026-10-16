import type { SessionPeerRef } from "tend";

import { projectOfSession } from "./index";

/** What a session on a project does with the project's other sessions, as
 *  every station's brief says it: `backlog` is the Backlog station whose
 *  `ticketNote` it calls. */
export const projectPeerGuidance = (backlog: string): string => [
	"## Your project's other sessions",
	"",
	"Your `project` ref names your project. Other sessions work its other tickets on Backlog, Workers and Pull Requests; the project lead is one of them.",
	"",
	"- Find them: `sessions.peers` with `{ref: {kind: \"project\", id: \"<your project ref's id>\"}}`. Read what one did with `sessions.transcript`.",
	"- Tell one what changes its ticket, by its callsign: `sessions.send` with `{id: \"brave-heron\", body, delivery: \"steer\", when: \"now\"}`. Send `delivery: \"queue\"` only when your words cannot change its work in flight.",
	"- One that may be resting: send `when: \"running\"`, so you never wake it. Refused, it is not running: leave a ticket note instead.",
	`- A ticket no session works on now: \`actions.${backlog}.ticketNote\` with \`{ticket: "THE-123", body}\`. It reaches whoever holds the ticket, or becomes a comment on it in Linear.`,
	"- Your ticket is your scope. A project is not a mandate: never start, take, rank or suggest a ticket, and never urge anyone to hurry the project or be done with it.",
].join("\n");

/** `brief` with the project guidance after it when `refs` wear a project. */
export const withProjectPeers = (brief: string, refs: readonly SessionPeerRef[], backlog: string): string =>
	projectOfSession(refs) === null ? brief : `${brief}\n\n${projectPeerGuidance(backlog)}`;

/** The line a station lead reads beside a page that names projects. */
export const STATION_LEAD_ON_PROJECTS = "You are on no project. A row's project is where the page files it: the sessions on it and its project lead talk among themselves, and `sessions.peers` refuses a project ref you do not wear.";
