export const releases = [
  {
    version: "0.1.0",
    stage: "Alpha",
    title: "One decision, two screens",
    summary:
      "Start on your Mac and answer on your phone. In this Alpha preview, watch the board change as you choose a venue and colors for a night market poster.",
    sections: [
      {
        title: "See who needs you",
        at: 9,
        paragraphs: [
          "Tend opens on your conversations on the phone. Each Tendy has a conversation of its own, with a link to its board. Amber means someone is waiting for you. Red means something went wrong.",
          "Open a question straight from Needs you. Skip for now leaves it waiting. Clear closes it. To find a different garden, open Find and swipe back from the edge when you’re done.",
        ],
      },
      {
        title: "See where each answer leads",
        at: 16,
        paragraphs: [
          "Tendies can put related questions on one decision map. In the tour, Botanic Garden opens the Indigo and Jade palettes. The colors for South Pier drop out of the decision.",
          "You can go back and change the venue. If that reopens a branch you answered earlier, Tend asks you to review the old answer. If another Tendy joins the map and would see an earlier answer, you get to confirm sharing first.",
        ],
      },
      {
        title: "Change your mind before you send",
        at: 24,
        paragraphs: [
          "Tap Indigo on the phone and the Mac checks Indigo too. Try Jade and watch both checkmarks move. Your Tendy keeps waiting until you press Answer map.",
          "Tend saves picks for decision maps, sets of questions and questions where you can choose several options. You can reopen the card on a paired screen and continue. Unsent text and notes stay on your device. A tentative choice on a permission prompt or a one-click action stays local too.",
          "If two screens change different questions while disconnected, Tend tries to keep both edits. When it can’t safely combine them, it keeps your local choice visible and tells you it couldn’t save it.",
        ],
      },
      {
        title: "Find the decision later",
        at: 45,
        paragraphs: [
          "Press ⌘F on the Mac or type /find in the message box. Search reaches older messages even before you scroll back to them. If there’s no exact match, Tend looks for similar wording.",
        ],
      },
      {
        title: "Decide what stays on your board",
        at: 50,
        paragraphs: [
          "A Tendy can propose a section and show you what belongs there. In the tour, you can see the finished poster before you choose Add. Drop removes the proposed section.",
        ],
      },
      {
        title: "Try a working design",
        at: 63,
        paragraphs: [
          "Boards fit into one column on a phone. Open a wide drawing on its own to move around it. Tendies can also put an interactive HTML design on the board, including on iPhone, iPad and Android.",
          "Try Saturday in the poster. The sky changes and the food stalls give way to tea tasting. Each preview keeps its own state. To ask your Tendy for a change, pin a comment to the design.",
        ],
      },
      {
        title: "Work over another app on Mac",
        paragraphs: [
          "Home can show updates and questions beside Tendy while you work in another app. You can follow a link from a card without opening the main Tend window.",
          "You choose which apps a Tendy can see and use. Tend checks the app and the intended click again before acting. Stop on Home also stops screen access. The Linux builds don’t include computer use.",
        ],
      },
      {
        title: "Know which computer you’re approving",
        paragraphs: [
          "When Home runs on a linked machine, the computer you’re sitting at still controls access to its own apps and files. Its Safety rules apply there. Settings shows which rules carry over and which ones you need to set on that computer.",
          "A Safety card shows the call that Always allow would cover. You can review that specific call before saving a rule.",
        ],
      },
      {
        title: "Keep work moving through interruptions",
        paragraphs: [
          "Sent messages appear in the conversation right away. If a transfer breaks, Tend can resume sending files. A paused message on your phone leaves other conversations free to send, and a background reply stays unread until you return.",
          "Tend holds messages while a linked machine starts. If a connection drops during a handoff, it checks what the other machine received before trying again.",
        ],
      },
      {
        title: "Review the current change",
        paragraphs: [
          "For pull requests, you can agree up front on the checks a change needs. A draft you opened yourself stays under your control. When new commits arrive, Tend checks which approvals and review decisions still apply.",
          "When a check fails, a Tendy can look for the same failure on the default branch and other pull requests, then read the relevant lines of the job log.",
        ],
      },
      {
        title: "Restart a stopped database",
        paragraphs: [
          "The Resources card shows when a leased database stopped and how much disk space it uses. Choose Start again to reopen it with its data. Earlier builds could delete that data after a day of inactivity.",
          "For toolkit authors, the SDK no longer exports defineLeasePool. Tend uses Leasehold for browsers, databases and development servers. Machines providing those resources need Node.js 22.18 or later.",
        ],
      },
      {
        title: "Choose when to update",
        paragraphs: [
          "The desktop app can download, verify and prepare an update while you work. A dot appears when it’s ready. Choose Refresh when you want to switch.",
          "This tour covers the changes since 0.0.25. If you’re on that version, install your first tester candidate manually. After that, you can choose a channel for each computer. Test with the matching build on your paired phone.",
        ],
      },
    ],
  },
] as const;
