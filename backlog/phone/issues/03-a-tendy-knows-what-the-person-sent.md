ID: PHONE-3
Status: done
Landed: 836bf242a1
Type: bug
Created: 2026-12-25
Project: phone
Reports: 2d6b83c517730187be97c87e055b68af82060dbf9a9c31038c2832b1aa3cedd0

# A Tendy at work knows what the person has sent it

**Why**: A share with files waited for the end of a turn, unlike typed
words, and nothing told the Tendy. It answered that a recording had not come
while it lay on the machine.

**What**:

- A share with files goes into the turn as early as typed words do, still
  marked as untrusted.
- What waits is named to the Tendy once, with the names of its files.

**How to verify**:

- Share a recording while a Tendy works: it has it in the same turn, or
  knows that it is on its way.
