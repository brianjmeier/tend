import type { Journey } from "./journey";

const SAID = "water the fern";
const ANSWERED = `I heard: ${SAID}`;

export const firstRun: Journey = {
  name: "first-run",
  proves: "Someone new to Tend gets from an empty computer to an answer",
  steps: [
    {
      does: "Open Tend with nothing set up",
      sees: "Tendy wakes and says hello",
      run: async (page) => {
        await page.open();
        await page.sees("Hey! I'm Tendy!");
      },
    },
    {
      does: "Greet Tendy, with one agent program on the computer",
      sees: "Home starts on that program by itself",
      run: async (page) => {
        await page.press("Hey!");
        await page.sees("This is Home, my garden.");
      },
    },
    {
      does: `Say "${SAID}" to Home`,
      sees: "The program's answer",
      run: async (page) => {
        await page.write("Message", SAID);
        await page.press("Send");
        await page.sees(ANSWERED);
      },
    },
    {
      does: "Open Tend again",
      sees: "Home, with the answer still there",
      run: async (page) => {
        await page.open();
        await page.sees(ANSWERED);
      },
    },
  ],
};
