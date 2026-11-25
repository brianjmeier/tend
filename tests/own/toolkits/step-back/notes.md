# Step back: notes

- A change request from a bot counts as one from a person: each commit it asked changes of is a round.
- The hold covers `push.push` only. A push from the program's own shell falls to Safety, as every command does.
- Nothing the held Fixer can call lifts the hold: an advisor that is gone with no proposal is replaced at the Fixer's next look.
- The hold is kept before the advisor starts, and the advisor is written into it after. A look that finds a hold with no advisor, an advisor gone, or an advisor alive without its part starts it, replaces it, or hands it the part again.
- If the Fixer's own agent takes the key the advisor is started under, with `garden.startOnce`, the push stays held and each look fails in words naming the key; you lift it by ending the Fixer.
- You lift a hold by ending the Fixer. Taking step-back off the garden's carry starts no new hold, but does not lift one already kept: a supervisor hears every Tendy, whatever it carries.
- A Fixer that changes its role stops looking, so a gone advisor is not replaced and the hold stays until you end that Tendy.
- The proposal reaches you at the Fixer's next look after it is handed in, up to fifteen minutes later, and the push waits until then.
- Each held pull request costs four GitHub reads an hour until its advisor starts, beside the stock Fixer's own thirty-four: about an eighth more.
