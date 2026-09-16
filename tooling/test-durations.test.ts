import { expect, test } from "bun:test"
import { fileDurations } from "./test-durations"

const report = `<?xml version="1.0"?>
<testsuites>
<testsuite name="a.test.ts" file="a.test.ts" tests="2" time="0">
<testcase name="fast" classname="" time="0.5" file="a.test.ts" line="1" />
<testsuite name="nested" file="a.test.ts" line="3" tests="1" time="2">
<testcase name="slow" classname="" time="2.25" file="a.test.ts" line="4">
<failure message="no" />
</testcase>
</testsuite>
</testsuite>
<testsuite name="b.test.ts" file="b.test.ts" tests="1" time="0">
<testcase name="only" classname="" time="1" file="b.test.ts" line="1" assertions="1"></testcase>
</testsuite>
</testsuites>`

test("a file's time is the sum of its cases, nested describes included, slowest first", () => {
  expect(fileDurations(report)).toEqual([
    { file: "a.test.ts", seconds: 2.75, tests: 2, failed: 1 },
    { file: "b.test.ts", seconds: 1, tests: 1, failed: 0 },
  ])
})

test("a report with no cases yields no rows", () => {
  expect(fileDurations("<testsuites></testsuites>")).toEqual([])
})
