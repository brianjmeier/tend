// action-titles.ts — every agent-callable action wears a title (Brian, DAY-05 answer 5): the verb the person reads in ⌘K, on the page and in Day's "What the assistant may do". A station names its titles in one table beside its actions; an action that already titles itself keeps its own. A title that names no action is refused, so the table never goes stale. No node import.

import type { ActionSection } from "tend";

export const titled = <Region, Card>(titles: Readonly<Record<string, string>>, actions: Record<string, ActionSection<Region, Card>>): Record<string, ActionSection<Region, Card>> => {
	const stale = Object.keys(titles).filter((name) => !Object.hasOwn(actions, name));
	if (stale.length > 0) throw new Error(`Titles name no action: ${stale.join(", ")}.`);
	return Object.fromEntries(Object.entries(actions).map(([name, action]) => [name, action.title === undefined && Object.hasOwn(titles, name) ? { ...action, title: titles[name] } : action]));
};
