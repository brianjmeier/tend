#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { dispatchTendCommand, ipcError } from "./tend-command-contract.mjs";

const commandName = process.argv[2];

let request = {};
try {
	const input = readFileSync(0, "utf8").trim();
	request = input ? JSON.parse(input) : {};
} catch (error) {
	write(ipcError("INVALID_JSON", error?.message ?? "Could not parse request JSON"));
	process.exitCode = 1;
}

if (process.exitCode !== 1) {
	const response = commandName
		? dispatchTendCommand(commandName, request)
		: ipcError("INVALID_COMMAND", "command name is required");
	write(response);
	process.exitCode = response.ok ? 0 : 1;
}

function write(value) {
	process.stdout.write(`${JSON.stringify(value)}\n`);
}
