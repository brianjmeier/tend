ID: FG-20
Status: needs-triage
Status was: todo
Type: bug
Created: 2026-11-30
Project: fallback-graph
Spec: [Fallbacks are two kinds of map](../spec.md)

# A model picked in the route picker is not kept until an effort is picked too, and nothing says so

**Why**: In the trial of 30 Nov the model Haiku was clicked in a route picker; the picker then showed "Effort of Haiku…", and closing it there left the route with no model. The next turn ran on the program's own default model, a far dearer one, and nothing on the page said the choice had not been kept. He asks that agents and the person treat price as mattering; a choice of a cheap model that silently becomes the dearest is the opposite.

**What**: A route never rests half chosen without saying so. Either the model is kept at once with the model's own effort and the effort step only refines it, or closing the picker before the last step says in the picker's row that nothing was kept. The lean is the first: one click on a model is a whole choice.

**How it is proved**: A test at the picker: a model clicked and the picker closed leaves the route on that model. In a browser: the row shows the model after the picker closes.

**Ref**: `/Users/brianmeier/dev/tend-worktrees/night-aware-TRIAL-REPORT.md`, defect 1. AFTER-91, AFTER-92.

## Comments
