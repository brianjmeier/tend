import { own, STARTER_BOARDS, type Template } from "../../../../packages/protocol/src/index"

const drawing = (name: string) => ({ name: "garden.drawing", params: { drawing: name } })

const agent: Template = {
  id: "agent",
  regions: [
    { id: "header", title: null, area: { column: 1, row: 1, columns: 12, rows: 1 }, component: "tendy-header", source: own("garden.tendy") },
    { id: "asks", title: "Needs you", area: { column: 1, row: 2, columns: 6, rows: 1 }, component: "needs-you", source: own("garden.asks") },
    { id: "chat", title: null, area: { column: 7, row: 2, columns: 6, rows: 3 }, component: "conversation", source: own("garden.conversation") },
    { id: "card", title: null, area: { column: 1, row: 3, columns: 6, rows: 1 }, component: "drawn", source: drawing("card") },
    { id: "helpers", title: "Helpers", area: { column: 1, row: 4, columns: 6, rows: 1 }, component: "tendies-started", source: own("garden.tendies") },
  ],
}

const codeTendy: Template = {
  id: "code-tendy",
  regions: [
    { id: "state", title: null, area: { column: 1, row: 1, columns: 12, rows: 1 }, component: "tendy-header", source: own("garden.tendy") },
    { id: "running", title: "Always running", area: { column: 1, row: 2, columns: 12, rows: 1 }, component: "always-running", source: own("garden.running") },
    { id: "decisions", title: "Decisions", area: { column: 1, row: 3, columns: 12, rows: 1 }, component: "drawn", source: drawing("decisions") },
  ],
}

export const SHIPPED: readonly Template[] = [structuredClone(STARTER_BOARDS.home), structuredClone(STARTER_BOARDS.garden), agent, codeTendy]
