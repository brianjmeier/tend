/** Someone Brian may name as a reviewer: a GitHub login and its display name when GitHub has one. */
export type Person = { login: string; name: string | null };
/** The logins Brian's answer chooses, the PRs it chooses them for, and a line for each name in it that matched no one or more than one. */
export type ReadAnswer = { chosen: readonly string[]; prs: readonly number[]; unclear: readonly string[] };

const WORD = /@?[A-Za-z0-9][A-Za-z0-9-]*/g;
const NEGATED = /\b(?:not|except|without|minus)\s+$/i;
const REFUSES = /\b(?:nope|nah|don'?t|do not|never|skip|wait|hold off|later|not now|not yet)\b/i;
const QUIET = new Set(["i", "yes", "no", "not", "ok", "okay", "pr", "and", "also", "too", "please", "thanks", "but", "only", "both", "all"]);

const keyOf = (login: string): string => login.trim().replace(/^@/, "").toLowerCase();
const escaped = (text: string): string => text.replace(/[.*+?^$|()[\]{}\\/]/g, "\\$&");
const orList = (logins: readonly string[]): string => (logins.length === 1 ? logins[0]! : `${logins.slice(0, -1).join(", ")} or ${logins.at(-1)!}`);
const startsSentence = (before: string): boolean => /(?:^|[.!?])\s*$/.test(before);
const isNameLike = (word: string, before: string): boolean =>
	word.startsWith("@") || (/^[A-Z]/.test(word) && !QUIET.has(word.toLowerCase()) && !startsSentence(before));

const loginsNamed = (said: string, pool: readonly Person[]): readonly string[] => {
	const exact = pool.find((person) => keyOf(person.login) === keyOf(said));
	if (exact !== undefined) return [exact.login];
	if (!/^[A-Z]/.test(said) || QUIET.has(said.toLowerCase())) return [];
	const word = said.toLowerCase();
	return pool.filter((person) => person.name !== null && person.name.trim().split(/\s+/)[0]!.toLowerCase() === word).map((person) => person.login);
};

/** What Brian's answer to a reviewer question chooses: a No, a refusal anywhere or another PR chooses nobody; PRs he names narrow it to them, less any after "not"; otherwise the asked logins he named (all of them on a Yes or a "not X"), plus anyone he added, less anyone after "not". A name counts only when it is one person's login, display name or first name. */
export const readReviewerAnswer = (answer: string, asked: readonly string[], prs: readonly number[], people: readonly Person[]): ReadAnswer => {
	const named = [...answer.matchAll(/#(\d+)/g)].map((match) => ({ pr: Number(match[1]), negated: NEGATED.test(answer.slice(0, match.index)) }));
	if (/^\s*no\b/i.test(answer) || REFUSES.test(answer) || named.some((each) => !prs.includes(each.pr))) return { chosen: [], prs: [], unclear: [] };
	const kept = named.filter((each) => !each.negated).map((each) => each.pr);
	const chosenPrs = (kept.length > 0 ? prs.filter((pr) => kept.includes(pr)) : prs).filter((pr) => !named.some((each) => each.negated && each.pr === pr));
	const pool = [...asked.map((login) => people.find((person) => keyOf(person.login) === keyOf(login)) ?? { login, name: null }), ...people.filter((person) => !asked.some((login) => keyOf(login) === keyOf(person.login)))];
	const positive: string[] = [];
	const negative: string[] = [];
	const unclear: string[] = [];
	const said = (login: string, before: string) => (NEGATED.test(before) ? negative : positive).push(login);
	let rest = answer;
	for (const person of pool.filter((each) => each.name !== null && /\s/.test(each.name.trim()))) {
		rest = rest.replace(new RegExp(`(?<![A-Za-z0-9-])${escaped(person.name!.trim())}(?![A-Za-z0-9-])`, "gi"), (match, at: number) => {
			said(person.login, rest.slice(0, at));
			return " ".repeat(match.length);
		});
	}
	for (const match of rest.matchAll(WORD)) {
		const word = match[0];
		const before = rest.slice(0, match.index);
		if (before.endsWith("#")) continue;
		const named = loginsNamed(word, pool);
		const bare = word.replace(/^@/, "");
		if (named.length === 1) said(named[0]!, before);
		else if (named.length > 1) unclear.push(`Brian said '${bare}': ${orList(named)}?`);
		else if (isNameLike(word, before)) unclear.push(`Brian said '${bare}': no reviewer Pull Requests knows by that name.`);
	}
	const has = (list: readonly string[], login: string) => list.some((each) => keyOf(each) === keyOf(login));
	const affirmed = asked.filter((login) => has(positive, login));
	const base = affirmed.length > 0 ? affirmed : /^\s*yes\b/i.test(answer) || negative.length > 0 ? asked : [];
	const added = [...new Set(positive.filter((login) => !has(asked, login)))];
	return { chosen: [...base, ...added].filter((login) => !has(negative, login)), prs: chosenPrs, unclear: [...new Set(unclear)] };
};
