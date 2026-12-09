ID: PLUG-37
Status: in-review
Type: feature
Created: 2026-12-09
Project: toolkit-plugins
Blocked by: none
Spec: [Toolkits, roles and flows](../flows-spec.md), "Units: one way in, one typed result out"

# A graph work node may open a web address

**Why**: A graph work node has no link today. It is written with five fields (`nodeOf`, `packages/kit/src/parts/graph/graph.ts:74-84`; type `WorkNode` at `:17`). The flow's board (PLUG-34) draws one work node per change, and a change with a pull request should open it from its node.

**What**: A work node gains a sixth field, its web address, written `""` for none. When the address is set, the node's title opens it. The address is checked as an http or https address, not as words, and anything else is refused in words.

**How**:
- **The node's address.** `nodeOf` sends any node whose first field is "tendy" and that does not have exactly five fields to `tendyOf` (`graph.ts:75`). That test becomes "not exactly six".
- **Every writer of a work node gains the sixth field.** These are `NODE_WRITTEN` (`graph.ts:31`), the Graph part's given example and sample (`graph.ts:148,159-168`), the board toolkit's `GRAPH_EXAMPLE` (`toolkits/board/index.ts:82`), the contract suite (`packages/tend/src/testing/contract.ts:4139`) and the pr train (`drawTrain`, `toolkits/pr/train-graph.ts:89-94`). A canvas a Tendy drew before this change holds five-field nodes. It is refused in words naming the sixth field, as any malformed node is, and its Tendy redraws it.
- **Opening the address.** `WorkShown` (`apps/app/src/descriptions/parts/graph/graph.tsx:100`) shows the title as a web press when the address is set, as a list row's `WebTitle` does (`apps/app/src/kit/list-row.tsx:21-31`; `webOf` at `:16`). The card stays the part `Card` it is today.

**How it is proved**: Plain bun tests, each under 2 s.
- In `packages/kit/src/parts/graph/graph.test.ts`: a work node with a web address reads. A sixth field that is not an http or https address, and a five-field work node, are each refused in words. A work node whose id is "tendy" reads as work.
- In `apps/app/src/descriptions/parts/graph/graph.test.tsx`, a work node's title opens its address.
- The pr train's graph tests and the contract suite still pass with the sixth field.

## Comments

- 2026-12-09: split from PLUG-34 so each slice lands on its own.
- 2026-12-09: built; the address is checked with the platform's URL parser and only http: and https: are taken, so "javascript:" and words are refused naming the node. The pr train fills the sixth field with the pull request's own address (its facts' url, "" when it cannot be read), so its titles open the pull request now rather than waiting on PLUG-34. The list row's web title and the work node's title share one `WebPress`. The board toolkit's Graph guidance names the sixth field. No kit version change: the Graph's props are the same three, and a five-field node is refused in words as the ticket rules.
