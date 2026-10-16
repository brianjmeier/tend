export const pantryGuidance = `---
name: worker-databases
description: Use when working with a local database in a Worker checkout.
---

Before running app checks, tests or migrations against a local database, ask
Pantry through the Workers database action. Ask again after changing a
migration. Choose shared for routine work on the matching schema and isolated
for migrations, resets, truncation or bulk data. If Pantry says the request
is still waiting, repeat it to keep your place. One checkout has one database,
shared by every Worker standing in it, so choose isolated when the others'
database cannot carry your work: Workers then stands you in a clone of your
own, and you run your work there. Release the database when you are done. Let
Pantry own local database startup and reset operations.

Pantry's refusal says whose trouble it is. "Your source is broken" means the
fix is in your checkout: do what the refusal says, then ask again. Asking
again without that fix fails the same way, and it is not a Tend report.
"This is Pantry's trouble" means your source is fine: ask again, and report it
if it repeats. When you ask again on another schema, the database you hold
stays yours until the new one is up.\n`
