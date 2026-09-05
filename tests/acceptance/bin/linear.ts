/**
 * The `linear` fixture binary — the Planner's half of the `gh` shim above.
 * Brian's `lib/linear.ts` reader, decoder and paging stay real; only the
 * service is canned, and an unexpected command line is refused loudly.
 */

import { readFileSync } from "node:fs"

import { recordEvent } from "../terminal"

type Fixture = {
  tickets: Array<{
    identifier: string
    title: string
    url?: string
    project?: string | null
  }>
}

const home = process.env.TEND_A_HOME!
const argv = process.argv.slice(2)
recordEvent(home, { kind: "linear", argv })

if (argv[0] !== "api" || argv[2] !== "--variables-json") {
  process.stderr.write(
    `the linear fixture refuses: unknown invocation ${JSON.stringify(argv)}\n`,
  )
  process.exit(2)
}

const variables = JSON.parse(argv[3] ?? "{}") as { after?: string | null }
if (variables.after !== null && variables.after !== undefined) {
  process.stderr.write("the linear fixture refuses: it never reports a page\n")
  process.exit(2)
}

const fixture = JSON.parse(
  readFileSync(process.env.TEND_A_LINEAR!, "utf8"),
) as Fixture

process.stdout.write(
  JSON.stringify({
    data: {
      issues: {
        nodes: fixture.tickets.map((ticket) => ({
          identifier: ticket.identifier,
          title: ticket.title,
          url: ticket.url ?? `https://linear.app/theo/issue/${ticket.identifier}`,
          project: ticket.project === undefined ? null : { name: ticket.project },
        })),
        pageInfo: { hasNextPage: false, endCursor: null },
      },
    },
  }),
)
