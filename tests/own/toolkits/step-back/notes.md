# Step back: notes

- A change request from a bot counts as one from a person: each commit it asked changes of is a round.
- At the count the Fixer is mailed once, and its `push.push` waits on its answer through `step-back.consider`: step back or carry on, with a reason. Code judges nothing of the reason but that it is not empty.
- The letter is claimed before it is sent, so two looks at once mail it once; a letter that fails to be sent is sent again at the next look.
- Carry on lets the pushes through and puts a note on the Fixer's own board with the pull request, the count and its reason. It is asked again only once the count reaches the one it answered at plus the setting's number.
- A toolkit's own hand writes on no board, so the note is written in the Fixer's own call, and the Fixer takes it off: the answer to carry on names the note and says to take it off with `board.unnote` once the pull request is merged or closed. Nothing mails it for that, since a mail costs the Fixer a turn. The note's words are in the past tense, so they stay true after the pull request is gone.
- A pull request no longer held drops what was kept for it, unless the Fixer stepped back from it, and nothing is sent.
- With several waiting at once, each is answered apart by its link, and the push refusal names one that still waits before one that stepped back.
- Step back starts the advisor in the Fixer's own call. A hold kept before the Fixer was asked loads as one that stepped back.
- The hold covers `push.push` only. A push from the program's own shell falls to Safety, as every command does.
- Once it stepped back, nothing the held Fixer can call lifts the hold: an advisor that is gone with no proposal is replaced at the Fixer's next look.
- The hold is kept before the advisor starts, and the advisor is written into it after. A look that finds a hold with no advisor, an advisor gone, or an advisor alive without its part starts it, replaces it, or hands it the part again.
- If the Fixer's own agent takes the key the advisor is started under, with `garden.startOnce`, the push stays held and each look fails in words naming the key; you lift it by ending the Fixer.
- You lift a hold by ending the Fixer. Taking step-back off the garden's carry starts no new hold, but does not lift one already kept: a supervisor hears every Tendy, whatever it carries.
- A Fixer that changes its role stops looking, so a gone advisor is not replaced and the hold stays until you end that Tendy.
- The proposal reaches you at the Fixer's next look after it is handed in, up to fifteen minutes later, and the push waits until then.
- Each held pull request costs four GitHub reads an hour until the Fixer is asked about it, and again while it is carried on, beside the stock Fixer's own thirty-four: about an eighth more.
