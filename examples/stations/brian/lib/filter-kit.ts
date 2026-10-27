import { useState, type ReactNode } from "react";
import * as kit from "tend/kit";
import type { CommandCenterMode, IconName, RegionStage } from "tend/kit";

export type FilterClause = Readonly<Record<string, readonly string[]>>;
export type Filter = { readonly clauses: readonly FilterClause[]; readonly text: string; readonly options: Readonly<Record<string, string>> };
export type StoredFilter = { readonly current: Filter; readonly saved: Filter | null };
export type PageFilterStore = {
	readonly read: (page: string) => Promise<StoredFilter | null>;
	readonly write: (page: string, stored: StoredFilter) => Promise<void>;
};
export type FilterFacet = { readonly id: string; readonly label: string; readonly icon: IconName; readonly multi: boolean; readonly any: string };
export type FilterChoice = { readonly value: string; readonly title: string; readonly subtitle?: string };
export type FilterOption = { readonly id: string; readonly label: string; readonly icon: IconName; readonly choices: readonly FilterChoice[]; readonly initial: string };
export type FilterAdapter<Item> = {
	readonly title: string;
	readonly placeholder: string;
	readonly facets: readonly FilterFacet[];
	readonly choices: (facet: string) => readonly FilterChoice[];
	readonly word: (facet: string, value: string) => string;
	readonly options: readonly FilterOption[];
	readonly clauses: "one" | "many";
	readonly matching:
		| { readonly kind: "items"; readonly values: (item: Item, facet: string) => readonly string[]; readonly text: ((item: Item) => readonly string[]) | null }
		| { readonly kind: "query" };
};
export type PageFilter = { readonly stored: StoredFilter; readonly ready: boolean; readonly failure: string | null; readonly change: (next: StoredFilter) => void };

export type FilterKit = {
	readonly store: PageFilterStore;
	readonly EMPTY_FILTER: Filter;
	readonly EMPTY_STORED_FILTER: StoredFilter;
	readonly filterCommandCenter: <Item>(adapter: FilterAdapter<Item>, stored: StoredFilter, onChange: (next: StoredFilter) => void, query?: string) => CommandCenterMode;
	readonly matchFilter: <Item>(adapter: FilterAdapter<Item>, filter: Filter, item: Item) => boolean;
	readonly narrowsItems: (filter: Filter) => boolean;
	readonly usePageFilter: (store: PageFilterStore, page: string, opening: { readonly seed: StoredFilter | null; readonly override: Filter | null }) => PageFilter;
	readonly FiltersButton: <Item>(props: { readonly adapter: FilterAdapter<Item>; readonly stored: StoredFilter; readonly onOpen: () => void; readonly disabled?: boolean }) => ReactNode;
	readonly FilterReadout: <Item>(props: { readonly adapter: FilterAdapter<Item>; readonly filter: PageFilter }) => ReactNode;
};

const LIBRARY = ["EMPTY_FILTER", "EMPTY_STORED_FILTER", "filterCommandCenter", "matchFilter", "narrowsItems", "usePageFilter", "FiltersButton", "FilterReadout"] as const;

export const filterKitOf = (stage: RegionStage): FilterKit | null => {
	const store = (stage as { readonly filters?: PageFilterStore }).filters;
	const found = kit as unknown as Partial<Record<(typeof LIBRARY)[number], unknown>>;
	if (store === undefined || LIBRARY.some((name) => found[name] === undefined)) return null;
	return { ...(found as Omit<FilterKit, "store">), store };
};

const memoryFilterStore = (): PageFilterStore => {
	const pages = new Map<string, StoredFilter>();
	return { read: async (page) => pages.get(page) ?? null, write: async (page, stored) => { pages.set(page, stored); } };
};

export const usePageFilterStore = (stage: RegionStage): PageFilterStore => {
	const [unkept] = useState(memoryFilterStore);
	return stage.filters ?? unkept;
};
