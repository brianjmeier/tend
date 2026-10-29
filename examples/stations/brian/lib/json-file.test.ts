import { expect, test } from "bun:test";

import { parseJsonFile } from "./json-file";

test("JSON that does not parse is refused naming the file and the byte where it stops, counted in bytes", () => {
	expect(() => parseJsonFile("/state/a.json", '{"name":"é",}')).toThrow("/state/a.json is not JSON at byte 13");
	expect(() => parseJsonFile("/state/a.json", '[1,2]\0\0')).toThrow("/state/a.json is not JSON at byte 5");
	expect(() => parseJsonFile("/state/a.json", '[1,')).toThrow("/state/a.json is not JSON at byte 3");
	expect(parseJsonFile("/state/a.json", ' {"a":[true,null,-1.5e3,"\\""]} ')).toEqual({ a: [true, null, -1500, '"'] });
});
