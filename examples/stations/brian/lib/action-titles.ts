
import type { ActionEffect, ActionSection } from "tend";

const refuseStale = (table: Readonly<Record<string, unknown>>, actions: Readonly<Record<string, unknown>>, what: string): void => {
	const stale = Object.keys(table).filter((name) => !Object.hasOwn(actions, name));
	if (stale.length > 0) throw new Error(`${what} name no action: ${stale.join(", ")}.`);
};

export const titled = <Region, Card>(titles: Readonly<Record<string, string>>, effects: Readonly<Record<string, ActionEffect>>, actions: Record<string, ActionSection<Region, Card>>): Record<string, ActionSection<Region, Card>> => {
	refuseStale(titles, actions, "Titles");
	refuseStale(effects, actions, "Effects");
	return Object.fromEntries(Object.entries(actions).map(([name, action]) => [name, {
		...action,
		...(action.title === undefined && Object.hasOwn(titles, name) ? { title: titles[name] } : {}),
		...(Object.hasOwn(effects, name) ? { effect: effects[name] } : {}),
	}]));
};
