ID: AFTER-135
Status: done
Type: feature
Created: 2026-11-30
Project: upkeep
Spec: [After the first install](../spec.md)

# Answered asks have their own place on the board

**Why**: 30 Nov: a session kept an HTML page as a board for a day of pull-request work. He told it: "Decisions or answered questions deserved their own page, but not the main one. The main one is for me to check the status and what's waiting on me." It then kept a page of answers by hand, wrote each answer in three places and left about fourteen answered asks reading as open (FD-R294). In Tend an answered ask leaves the open list and the daemon keeps the last 100 settled asks, but nothing shows them, so a Tendy would write answers onto a page again.

**What**: A kit part, Answered, beside Asks: each ask the person answered, newest first, with what he answered and when, opening in place to the ask as it stood. Read live from the kept asks; nobody writes it. It sits behind the Details press of a board, Home's included, and reaches boards that exist already.

**How**: Lane `brian/answered`. Left out: an agent reading the same record through a tool. A design reviewer looks at the shots before it lands (FD-R258).

**Landed**: 30 Nov (FD-R298). The way in is the entry Answered in every board's "..." menu, not a part in the templates. What it leaves is AFTER-145.
