/**
 * The card a context draws on a session — the kit's default card shape minus
 * `key`. Workers and specialists each declared it for themselves;
 * it is one shape.
 */
export type Card = {
	title?: string;
	chips?: string[];
	tone?: "neutral" | "active" | "warning" | "critical";
};
