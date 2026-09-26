const { parseFlowchart } = await import("/home/user/wt-board-audit/examples/board-authoring/mermaid-flowchart.ts")
const tries: Record<string, string> = {
  "graph TD": "graph TD\n A[a] --> B[b]",
  "flowchart TB": "flowchart TB\n A[a] --> B[b]",
  "flowchart RL": "flowchart RL\n A[a] --> B[b]",
  "chain": "flowchart TD\n A[a] --> B[b] --> C[c]",
  "& fan": "flowchart TD\n A[a] --> B[b] & C[c]",
  "-- text -->": "flowchart TD\n A[a] -- yes --> B[b]",
  "-.->": "flowchart TD\n A[a] -.-> B[b]",
  "==>": "flowchart TD\n A[a] ==> B[b]",
  "circle": "flowchart TD\n A((start)) --> B[b]",
  "stadium": "flowchart TD\n A([start]) --> B[b]",
  "db": "flowchart TD\n A[(store)] --> B[b]",
  "paren in label": "flowchart TD\n A[run tests (fast)] --> B[b]",
  "quoted paren": "flowchart TD\n A[\"run tests (fast)\"] --> B[b]",
  "comment": "flowchart TD\n %% note\n A[a] --> B[b]",
  "subgraph": "flowchart TD\n subgraph X\n A[a]\n end\n A --> B[b]",
  "classDef": "flowchart TD\n A[a] --> B[b]\n classDef x fill:#f00",
  "undeclared target": "flowchart TD\n A[a] --> B",
  "id with dash": "flowchart TD\n a-1[a] --> b[b]",
  "undirected ---": "flowchart TD\n A[a] --- B[b]",
  "colon label": "flowchart TD\n A[a: b] --> B[c]",
  "question": "flowchart TD\n A{is it ok?} --> B[b]",
  "code label": "flowchart TD\n A[board.patch] --> B[`route`]",
  "slash": "flowchart TD\n A[src/board-route.ts] --> B[b]",
  "long id": "flowchart TD\n aVeryLongNodeIdentifierThatIsLong[a] --> B[b]",
}
for (const [k, v] of Object.entries(tries)) {
  try { parseFlowchart(v); console.log("OK     ", k) } catch (e: any) { console.log("REFUSE ", k, "—", e.message) }
}
