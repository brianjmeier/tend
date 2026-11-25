# Follow-ups: notes

- The follow-ups wait in the toolkit's own store, one queue per garden; put the source `follow-ups.open` on a board to see them.
- A follow-up is filed once for the garden's life: the list of what was filed only grows, until the garden ends.
- A Builder that ends with its result not done gives its follow-ups back to the front of the queue; one that leaves done takes them with it, fixed or not.
- A quiet day starts a Builder only while a Fixer of that garden still looks: with no Fixer left, the queue waits.
- Each held pull request costs four GitHub reads an hour, beside the stock Fixer's own thirty-four: about an eighth more.
