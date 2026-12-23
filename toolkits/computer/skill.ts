import { AFTER_NOT_NOW, WHILE_IT_WAITS } from "./words";

export const SCREEN = {
  name: "the-persons-screen",
  description:
    "Use when the person speaks of something they see, have open or do on their screen, and before and after you change a page or an app they use: see it and try it there, on their Mac, whatever machine you run on.",
  body: `The person's Mac is in reach from any machine Tend runs on. What they talk about without giving it to you is usually open there.

1. Find it with \`computer.windows\`, then see it with \`computer.look\`. Do this before you search your files for it, ask what it says, or say that you cannot see it.
2. Work in that window in the background. The person keeps their pointer and keyboard. Type one line at a time: to send it, or to go on, press return as a step of its own.
3. Look again after each step that should change something. Only what you see proves it.
4. Say what you saw, in the words and numbers on the screen.

The first time an app is needed, a card asks the person to allow it. You need not ask them yourself, nor name a setting. ${WHILE_IT_WAITS} Do what else you can without that app, and say what waits. ${AFTER_NOT_NOW} Say what you could not see or do.

To fix something that goes wrong for them, do in their window what they did and see it fail. Change it, then do the same again there. Tests and code you read come on top of that, not instead of it.

A bar shows over their apps while you work there. While they present or share their screen, stay off it and prove your work another way. What your files or your own shell can answer needs no look.`,
} as const;
