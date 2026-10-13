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
Pantry own local database startup and reset operations.\n`
