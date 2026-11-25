ID: OWN-15
Status: needs-triage
Type: task
Created: 2026-11-20
Spec: [Your own toolkits](../spec.md), built by [the plan](../plan.md)

# The examples are documented as use cases, in code the tests load

**Why**: A use case described only in prose goes stale; the removed `docs/` folder named 301 code paths of which 25 still existed.

**What**: One page that describes each example: the situation, what code decides, what an agent still does, and how to put it on a role of a garden. Every code path on the page is one a test loads.

**How**: The examples live in a folder under `tests/` laid out as a person's folder, loaded through the real loader. The page sits beside them and `README.md` links it.

**Ref**: `tests/`, `README.md`. Needs OWN-12, OWN-13, OWN-14 and OWN-07.

## Comments

- 2026-11-25: written and on `main`: `tests/own/README.md`, eleven entries, kept true to the tree by `tests/own/readme.test.ts`. Four of its steps wait on the install test. EX-5 in the plan.
