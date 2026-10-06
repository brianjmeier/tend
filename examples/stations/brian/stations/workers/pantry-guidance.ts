export const pantryGuidance = `---
name: worker-databases
description: Use when working with a local database in a Worker checkout.
---

Before running app checks, tests or migrations against a local database, ask
Pantry through the Workers database action. Ask again after changing a
migration. Choose shared for routine work on the matching schema and isolated
for migrations, resets, truncation or bulk data. If Pantry says the request
is still waiting, repeat it to keep your place. Release the database when you
are done. Let Pantry own local database startup and reset operations.\n`
