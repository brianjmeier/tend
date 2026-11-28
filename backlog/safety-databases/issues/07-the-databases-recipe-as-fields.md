ID: SAFE-07
Status: needs-triage
Type: task
Created: 2026-11-27
Project: upkeep
Blocked by: the first install being tested, and Brian's word (FD-R38)
Spec: [Safety and Databases: what the old app had and the new lacks](../gaps.md)

# The Databases recipe is set in fields, not a box of JSON

**Why**: Seen in the walk through of 27 November: Settings › Home and gardens › Databases shows how a checkout is pointed at its database and seeded as raw JSON in a text box, with Save and Cancel always showing. Safety rules had the same shape and are covered by SAFE-02.

**What**: The env file, its lines, the seed command and what it needs each get a field of their own; Save shows only when something changed.

**How it is proved**: A shot of the Databases settings with no JSON on it, and a recipe saved from the fields seeding a database.

**Ref**: `tmp/frame-shots/walk-04-settings-home-gardens-1440.png`; `toolkits/databases`.

## Comments
