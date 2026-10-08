import type { CommandCenterMode } from "tend/kit";
import { matchesPrFilters, NO_PR_FILTERS, type PrFilters, type PrSearchRecord, prSearchFields } from "./pr-filters";
import { matchSearchFields } from "./lib/search-fields";
import { searchText as prSearchText, searchTerms as prSearchTerms } from "./lib/search-fields";

type PrCommandOptions = {
  readonly records: readonly PrSearchRecord[];
  readonly filters: PrFilters;
  readonly query: string;
  readonly onApply: (filters: PrFilters, query: string) => void;
};

const toggle = <T,>(values: readonly T[], value: T): readonly T[] =>
  values.includes(value) ? values.filter(held => held !== value) : [...values, value];

export function prCommandCenter(options: PrCommandOptions): CommandCenterMode {
  const { records, filters, query, onApply } = options;
  const authors = [...new Set([...records.map(row => row.author).filter(Boolean), ...filters.authors])].sort();
  const statuses = [...new Set([...records.map(row => row.status), ...filters.statuses])].sort();
  const projects = [...new Set([...records.flatMap(row => row.project ? [row.project] : []), ...(filters.projects ?? [])])];
  const applyFacet = (next: PrFilters): CommandCenterMode => {
    onApply(next, "");
    return prCommandCenter({ ...options, filters: next, query: "" });
  };
  return {
    title: "Filter pull requests",
    placeholder: "Search pull requests…",
    query,
    search: (text) => {
      const terms = prSearchTerms(text);
      const matchesChoice = (label: string) => {
        const folded = prSearchText(label);
        return terms.every(term => folded.includes(term));
      };
      const choices = [...new Map(records.map(row => ({ row, labels: matchSearchFields(prSearchFields(row), text) }))
        .filter(match => match.labels !== null).map(match => [match.row.number, match])).values()];
      const matches = [...new Map(records.filter(row => matchesPrFilters(row, filters, text)).map(row => [row.number, row])).values()];
      return [
        { label: "Filter results", rows: terms.length ? [
          { id: "show", title: `Filter by “${text.trim()}”`, subtitle: `${matches.length} matching ${matches.length === 1 ? "pull request" : "pull requests"} · Search all PR details`, icon: "list" as const, onSelect: () => onApply(filters, text) },
        ] : [] },
        { label: "Matches", rows: [
          ...authors.filter(author => terms.length ? matchesChoice(author) : filters.authors.includes(author)).map(author => ({
          id: `author:${author}`, title: `@${author}`, subtitle: "Author", icon: "list" as const,
          checked: filters.authors.includes(author),
          onSelect: () => applyFacet({ ...filters, authors: toggle(filters.authors, author) }),
        })),
          ...projects.filter(project => terms.length ? matchesChoice(project) : (filters.projects ?? []).includes(project)).map(project => ({
          id: `project:${project}`, title: project, subtitle: "Project", icon: "list" as const,
          checked: (filters.projects ?? []).includes(project),
          onSelect: () => applyFacet({ ...filters, projects: toggle(filters.projects ?? [], project) }),
        })),
          ...statuses.filter(status => terms.length ? matchesChoice(status) : filters.statuses.includes(status)).map(status => ({
          id: `status:${status}`, title: status, subtitle: "Status", icon: "list" as const,
          checked: filters.statuses.includes(status),
          onSelect: () => applyFacet({ ...filters, statuses: toggle(filters.statuses, status) }),
        })),
          ...choices.slice(0, 12).map(({ row, labels }) => ({
          id: `filter-pr:${row.number}`, title: `#${row.number} ${row.title}`, subtitle: labels?.length ? labels.join(" · ") : "Pull request", icon: "list" as const,
          checked: (filters.prs ?? []).includes(row.number),
          onSelect: () => applyFacet({ ...filters, prs: toggle(filters.prs ?? [], row.number) }),
        })),
        ] },
        { label: "View", rows: [
          ...(!terms.length ? [{ id: "show", title: "Show matching PRs", subtitle: `${matches.length} matching ${matches.length === 1 ? "pull request" : "pull requests"}`, icon: "list" as const, onSelect: () => onApply(filters, text) }] : []),
          { id: "clear", title: "Clear filters", subtitle: "All pull requests", icon: "list" as const, onSelect: () => applyFacet(NO_PR_FILTERS) },
        ] },
      ];
    },
  };
}
