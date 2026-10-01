// monorepo.ts — the monorepo reads its database from the gitignored root
// `.env` (`.gitignore`), which `scripts/setup-local-env.ts` fills from
// `supabase status`. These are the keys that script derives today, plus the
// two `NEXT_PUBLIC_*` keys `.env.example` and the seed code still read. The
// app user's password is the one its migration sets for local development.

import type { DatabaseAdapter } from "./adapter";

const APP_USER = "app_user";
const APP_USER_PASSWORD = "app_user_local_dev";

const appUserUrlOf = (dbUrl: string): string => {
	const parsed = new URL(dbUrl);
	parsed.username = APP_USER;
	parsed.password = APP_USER_PASSWORD;
	return parsed.toString();
};

export const monorepo: DatabaseAdapter = {
	repository: "monorepo",
	file: ".env",
	keys: [
		"DB_SSL", "SUPABASE_PROJECT_REF", "SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_URL",
		"SUPABASE_ANON_KEY", "NEXT_PUBLIC_SUPABASE_ANON_KEY", "SUPABASE_SERVICE_ROLE_KEY",
		"SUPABASE_DB_URL", "SUPABASE_DB_MIGRATION_URL", "SUPABASE_DB_APP_URL", "SUPABASE_APP_USER_PASSWORD",
	],
	values: (connect) => ({
		DB_SSL: "false",
		SUPABASE_PROJECT_REF: "default",
		SUPABASE_URL: connect.apiUrl,
		NEXT_PUBLIC_SUPABASE_URL: connect.apiUrl,
		SUPABASE_ANON_KEY: connect.anonKey,
		NEXT_PUBLIC_SUPABASE_ANON_KEY: connect.anonKey,
		SUPABASE_SERVICE_ROLE_KEY: connect.serviceRoleKey,
		SUPABASE_DB_URL: connect.dbUrl,
		SUPABASE_DB_MIGRATION_URL: connect.dbUrl,
		SUPABASE_DB_APP_URL: appUserUrlOf(connect.dbUrl),
		SUPABASE_APP_USER_PASSWORD: APP_USER_PASSWORD,
	}),
};
