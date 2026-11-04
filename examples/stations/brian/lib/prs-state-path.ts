export const siblingStatePath = (statePath: string, station: string) => [...statePath.split("/").slice(0, -2), station, "prs.json"].join("/");
