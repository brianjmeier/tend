ID: IB-08
Status: needs-triage
Type: task
Created: 2026-10-25
Spec: [Between now and Tendy](https://claude.ai/artifact/9a8ViZGAEidmXMds6XpjLR)

# Leads stop coordinating: no Lead-to-Lead mail, no relays, one pointing press

**Why**: Brian ruled no Lead-to-Lead mail and that the Lead never coordinates by messaging agents, but every Lead joins the shared `leads` ref on each tick (`lib/lead.ts:203`, `lib/among-leads.ts:6`) and peers reach each other by shared ref (`apps/daemon/src/sessions/session-peers.ts:16-20`). The Lead's skill is overview and press (`workers/lead.ts:69-95`), and ADR 2026-10-15 decision 3 lets it mail Workers as itself. On 21 Oct a Lead quoting Brian's go by mail started the day's costliest run (SPEND-05).

**What**: Leads wear no shared ref and cannot mail each other. A Lead's skill says: open the conversation for Brian, never relay his words, never mail a Worker to coordinate. Its one new press puts one Attend row first with a one-line "why now", on a subject Brian named; the line shows on the row with "said by" the Lead. The ADR is amended to match.

**How**: Drop `amongLeads` from the Lead tick and the `leads` ref from existing Leads once. Guidance change in `leadSkillOf`. The press is fenced like every Lead press (`handOn`, `lib/lead.ts`). Whether the Lead session stays at all is IB-Q5.

**Ref**: `docs/adr/2026-10-15-the-lead.md` (decision 3); SPEND-03, SPEND-05; `examples/stations/brian/lib/lead.ts:195-205`

**Now**: The Lead points and Brian answers in place.

**Toward Tendy**: Tendy's structural guard (no mail tool, reads only state and Brian's words) applied to today's Leads.

## Comments
