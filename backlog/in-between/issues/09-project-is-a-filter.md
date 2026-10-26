ID: IB-09
Status: needs-triage
Type: task
Created: 2026-10-25
Spec: [Between now and Tendy](https://claude.ai/artifact/9a8ViZGAEidmXMds6XpjLR)

# A project is a filter on Attend; Project Lead sessions retire

**Why**: Brian ruled that Project Leads are a filter on the queue plus a record, not a session. Today a Project Lead is a session kind (`PROJECT_LEAD_KIND`, `lib/lead-ref.ts:3`).

**What**: Attend can be filtered to one Linear project, and the project desk shows its record (goal, lanes, what is done) where Brian edits it. No Project Lead sessions are started; existing ones are offered for archive.

**How**: Rows already carry their project (`lib/inbox.ts` files by project; `prs/page.ts:49`). The filter is a view state in the shell. The record is the project desk's existing content; nothing new is stored.

**Ref**: Tendy page Q3; `examples/stations/brian/lib/lead-ref.ts`; `backlog/projects/`

**Now**: "What needs me on Document Identity" is one filter.

**Toward Tendy**: Project = filter plus record, as Tendy Q3 leans.

## Comments
