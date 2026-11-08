import { describe, expect, test } from "bun:test";

import { storageOverrideOf, storagePortOf, storageProjectOf, storageProjectsOf } from "./storage";

describe("a lease's storage under compose", () => {
	test("the override replaces the file's own ports with one loopback port from the lease's block", () => {
		expect(storageOverrideOf({ compose: "/clones/a/docker-compose.fake-gcs.yml", service: "fake-gcs", port: 4443 }, storagePortOf(3))).toBe(
			"services:\n  \"fake-gcs\":\n    ports: !override\n      - \"127.0.0.1:55399:4443\"\n",
		);
	});

	test("Pantry counts as its own storage only the compose projects it names", () => {
		expect(storageProjectsOf(`${storageProjectOf("abc12345")}\nmonorepo\npantry-abc12345\n${storageProjectOf("abc12345")}\n`)).toEqual(new Set(["pantry-abc12345-gcs"]));
	});
});
