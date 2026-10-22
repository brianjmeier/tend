
import type { DatabaseAdapter } from "./adapter";

const APP_USER = "app_user";
const APP_USER_PASSWORD = "app_user_local_dev";

const appUserUrlOf = (dbUrl: string): string => {
	const parsed = new URL(dbUrl);
	parsed.username = APP_USER;
	parsed.password = APP_USER_PASSWORD;
	return parsed.toString();
};

const DATABASE_KEYS = ["DB_SSL", "SUPABASE_DB_URL", "SUPABASE_DB_MIGRATION_URL", "SUPABASE_DB_APP_URL", "SUPABASE_APP_USER_PASSWORD"] as const;
const API_KEYS = ["SUPABASE_PROJECT_REF", "SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_ANON_KEY", "NEXT_PUBLIC_SUPABASE_ANON_KEY", "SUPABASE_SERVICE_ROLE_KEY"] as const;
type Key = typeof DATABASE_KEYS[number] | typeof API_KEYS[number];

export const monorepo: DatabaseAdapter<Key> = {
	repository: "monorepo",
	file: ".env",
	keys: [...DATABASE_KEYS, ...API_KEYS],
	seed: { command: ["bun", "run", "db:seed"], needs: "auth", timeoutMs: 10 * 60_000 },
	values: (connect) => {
		const database: [Key, string][] = [
			["DB_SSL", "false"],
			["SUPABASE_DB_URL", connect.dbUrl],
			["SUPABASE_DB_MIGRATION_URL", connect.dbUrl],
			["SUPABASE_DB_APP_URL", appUserUrlOf(connect.dbUrl)],
			["SUPABASE_APP_USER_PASSWORD", APP_USER_PASSWORD],
		];
		if (connect.needs === "db") return new Map(database);
		return new Map([
			...database,
			["SUPABASE_PROJECT_REF", "default"],
			["SUPABASE_URL", connect.apiUrl],
			["NEXT_PUBLIC_SUPABASE_URL", connect.apiUrl],
			["SUPABASE_ANON_KEY", connect.anonKey],
			["NEXT_PUBLIC_SUPABASE_ANON_KEY", connect.anonKey],
			["SUPABASE_SERVICE_ROLE_KEY", connect.serviceRoleKey],
		]);
	},
};
