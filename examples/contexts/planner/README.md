# Planner

A context that turns ticket assignments into planning sessions, and a
`tend.view.tsx` that makes the region wear the tracker's own grouping —
projects, their names, their order — none of which Tend has a word for.

## The simulation, said plainly

There is no Linear integration here and none was attempted. The feed is a
JSON file you edit by hand (`state/planner/assignments.json` under Tend's
state root):

```json
{
  "version": 1,
  "assignments": [
    { "id": "MICH-42", "title": "Wheel picker snaps", "project": "Registro" },
    { "id": "TEND-7", "title": "Region wears the view", "project": "Tend" }
  ]
}
```

Writing a ticket into that file is this example's "a ticket was assigned to
you on Linear". The seam it feeds — `AssignmentFeed.read` in
`assignment-feed.ts` — is exactly the seam a real integration would fill;
`planner.ts` and the view cannot tell the difference, which is the point.

## What it proves

- One planning session per ticket, identity derived from the ticket id, so
  polls are idempotent and archiving a session ("done") stays done.
- `setPresentation({ data })` carries the tracker's grouping as opaque JSON;
  `tend.view.tsx` joins it to sessions by id and draws project groups in the
  feed's own order, tickets chipped onto their cards.
- A session the data does not know yet leads the list unplaced; a data row
  whose session is gone draws nothing. Disagreement renders honestly in both
  directions.
