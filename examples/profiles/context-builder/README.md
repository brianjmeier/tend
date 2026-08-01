# The Context Builder's program

Which agent conducts the interview behind "Create context" is your decision,
written in your own directory. Tend composes the prompt and owns the session;
the program is yours.

## What's here

| file | what it is |
|---|---|
| `tend.builder.ts` | the conventional entry: the launch adapter Tend loads |
| `tend.builder.test.ts` | that this directory loads through Tend's own loader |
| `README.md` | this |

## Installing it

```sh
cp -R examples/profiles/context-builder ~/.config/tend/profiles/
```

That is the install. The daemon reads
`~/.config/tend/profiles/context-builder/tend.builder.ts` — the sibling of your
contexts directory — every time it starts a builder session, so a profile
copied into place while Tend is running works on the next press of the button.
There is no registry, no manifest, and no restart.

Without it, "Create context" says so: *No Context Builder program is
installed.* Tend ships no fallback, because a builder that quietly starts
whichever agent the daemon was built beside is one person's setup wearing
Tend's name.

## What to change first

**The program.** The entry here delegates to
`examples/profiles/pi-personal-subscription`, which is one person's pi setup —
a model, an extension, two themes. Point it at whatever you actually run:

```ts
export default {
  launch: ({ initialPrompt }) => ({
    executable: "/usr/bin/env",
    args: ["my-agent", initialPrompt],
  }),
}
```

The adapter is that small. `launch` receives the interview prompt Tend composed
and returns `{ executable, args, env? }` — the same launch shape a context
gives a session.

**Where the conversation lives.** Export a function instead of an object and
Tend calls it with the environment a context factory gets, whose
`stateDirectory(name)` names a directory under Tend's state root that is yours
to own. The entry here puts the builder's history at
`stateDirectory("context-builder")/sessions` rather than guessing a path under
your home.

## When it does not load

A build error, a throwing top level, or a default export that is not an adapter
are all reported as *The Context Builder program could not be loaded* — a
different sentence from the missing one, because "you have not installed one"
and "yours is broken" are different jobs. The daemon prints the bundler's own
sentence, naming the file and the symbol, on its output.
