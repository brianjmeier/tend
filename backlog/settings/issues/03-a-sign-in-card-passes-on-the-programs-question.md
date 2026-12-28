ID: SET-3
Status: in-review
Landed:
Type: bug
Created: 2026-12-25
Project: settings
Reports: 193e95b7e9505b328d9f705981fe2c27a8fd112145ff2dd6c06c3a8f7a33b0ea

# A sign-in card passes on what the program asks first

**Why**: On a cloud machine gcloud warns and asks whether to go on before it
shows its sign-in page. Tend waited for the page only, gave up after 30
seconds, and no card came.

**What**:

- The card shows the program's own question, and the person answers it
  there. Tend never answers for them.
- The time to wait for the page counts from the answer.

**How to verify**:

- A program that asks first: yes leads to its page, no ends the sign-in and
  says so.
