ID: PULL-17
Status: done
Landed: 8431a463db
Type: bug
Created: 2026-12-27
Project: pull-requests
Reports: 103e391418605fa36d1f80b4df4433451f01e80b15ed7b400f21f6dfe286fd8f

# A draft nobody noted is not taken for a takeover

**Why**: Tend writes to GitHub with the person's own login, so GitHub's log
does not tell a draft Tend made from one the person made. A version notes
each draft it makes. The version before it did not, so after an update its
drafts read as the person's: those changes became manual for good, also the
ones that were ready again, and an agreement no longer freed them.

**What**:

- At its first look at a pull request, Tend keeps how far GitHub's log of
  drafts reached. A later draft with no note is the person's. For an
  earlier one Tend says it does not know.
- A change whose taker is not known stays manual: it does not leave draft
  or land by itself.
- The one card that lists a repository's manual changes asks who lands
  them: Tend, or the person. It also holds the changes with nothing agreed,
  so there is no second list. It follows what is still open: one settled
  elsewhere leaves it, and a card lost without an answer comes back.
- What an earlier version kept is read again the same way. It kept one word
  for a press and for its guess, so where the log leaves a doubt the person
  is asked, and the change stays theirs until they answer.
- What is kept reads as manual in an earlier version too.

**How to verify**:

- Update with a draft an earlier version made, once with nothing kept about
  it and once kept as the person's, also after it is ready again. It stays
  manual, one card lists it, and nothing is sent to GitHub.
- Answer Tend: the change goes on. Answer I do: it stays manual through a
  restart, and nobody asks again.
- Turn up another one later: a card asks about that one alone.
- Close one on GitHub, or hand one back from its pull request, while the
  card is open: the rest can still be answered.
- Make a draft on GitHub after Tend saw the change out of draft, or press
  Draft in Tend: it is the person's, and the card does not list it.
