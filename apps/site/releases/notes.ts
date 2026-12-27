export const releases = [
  {
    version: "0.1.0",
    stage: "Alpha",
    title: "Start on your Mac. Answer on your phone.",
    summary:
      "Heading out while a Tendy is waiting for a decision? Pick an answer on your paired phone and your Mac shows it too. You can change your mind on either screen until you send it.",
    tour: false,
    cover:
      "The same Night Market poster open on a Mac and an iPhone simulator, with Saturday selected on both.",
    sections: [
      {
        id: "mobile",
        title: "Mobile",
        summary: "Shared answers and phone conversations",
        changes: [
          {
            title: "One answer across two screens",
            paragraphs: [
              "Imagine you’re making a poster for a night market. You need a venue and a color. The venue determines which colors are available, so a Tendy can put both questions on one decision map.",
              "Choose Botanic Garden on your phone. Your Mac shows the garden colors, Indigo and Jade, and rules out South Pier. Try Jade, then switch to Indigo. Both screens show your latest pick. Press Answer map when you’re ready to send both answers together.",
              "This works for decision maps, groups of questions and questions with multiple selections. Unsent text, notes and tentative permission choices stay on the device where you entered them.",
              "If you change an earlier answer, Tend flags any choices you need to review. If a new Tendy joins the map and would see a previous answer, you decide whether to share it.",
            ],
          },
          {
            title: "Conversations first",
            paragraphs: [
              "On your phone, Tend now opens to your conversations. Amber means a Tendy needs you. Red means something went wrong. Open a question from Needs you, or choose Skip for now to leave it waiting.",
              "One paused message leaves other conversations free to send. Replies that arrive in the background stay unread until you return.",
            ],
          },
          {
            title: "Switching between busy chats",
            paragraphs: [
              "Opening lots of chats in a few minutes could leave your next request waiting behind conversations you’d already left. Tend now keeps up to eight recent chats ready alongside the one you’re reading.",
              "On a local relay, we reproduced the stall after leaving 15 chats. With the fix, the next request went through even after 55. We simulated the phone’s requests for this test.",
              "The tradeoff is that an older conversation can reopen at its latest 50 entries. If you were reading further back, you may need to scroll up again.",
            ],
            source: {
              label: "See how we tested the phone relay",
              path: "pull/526",
            },
          },
        ],
      },
      {
        id: "ui",
        title: "UI",
        summary: "Interactive boards and the Mac overlay",
        changes: [
          {
            title: "Interactive designs on your board",
            paragraphs: [
              "Before you give a design a permanent place on your board, you can try it. In the HTML poster pictured here, switching from Friday to Saturday changes the sky and the lineup. Taps change just that preview. Leave Friday open on one screen to compare the two days side by side.",
              "A Tendy can suggest a board section for the finished design. Choose Add to keep the section or Drop to remove it, then send your answer. You can pin a comment to the design to ask for changes.",
              "On phones, the board fits in a single column. Open a wide design on its own to move around it. Interactive previews work on iPhone, iPad and Android.",
            ],
          },
          {
            title: "Progress over other Mac apps",
            paragraphs: [
              "You can stay in your browser while a Tendy works. Home can show progress and questions beside Tendy over the app you’re using. Follow a link from a card without opening the main Tend window.",
            ],
          },
        ],
      },
      {
        id: "quality-of-life",
        title: "Quality of life",
        summary: "Chat search, model backups and updates",
        changes: [
          {
            title: "Search across older messages",
            paragraphs: [
              "Forgot which color you picked? Press ⌘F on your Mac or type /find in the message box. Tend searches older messages before you scroll back to them. If there’s no exact match, it looks for similar wording.",
            ],
          },
          {
            title: "Model and account preferences",
            paragraphs: [
              "An account can run out of quota halfway through a job. You can now choose a model and its backups in Settings or in a conversation. Set your account order once. Tend tries the other eligible accounts for that model before switching to a backup.",
              "If none can continue, Tend alerts you and your Gardener. The Gardener can switch that Tendy among the choices you approved. Settings keeps your place when you edit a list, and Home keeps confirmed settings through reconnects.",
            ],
          },
          {
            title: "Updates on your schedule",
            paragraphs: [
              "The desktop app can download, verify and prepare an update while you work. A dot appears when it’s ready. Choose Refresh to switch versions.",
              "These notes cover the changes since 0.0.25. If you’re testing the Alpha from 0.0.25, install your first tester candidate manually. After that, you can choose a channel for each computer. Use the matching build on your paired phone.",
            ],
          },
        ],
      },
      {
        id: "security",
        title: "Security",
        summary: "App access, approvals and screen sharing",
        changes: [
          {
            title: "Control over Mac apps",
            paragraphs: [
              "You choose which apps a Tendy can see and use. Tend checks the app and the intended click again before acting. Stop on Home also stops screen access. Computer use is available on Mac. The Linux builds leave it out.",
            ],
          },
          {
            title: "Permissions on linked computers",
            paragraphs: [
              "If Home runs on another computer, the machine in front of you still controls access to its apps and files. Settings shows which Safety rules carry over and which ones you need to set locally.",
              "Before you choose Always allow, the Safety card shows the specific call the new rule would cover. If you press Stop while a tool is waiting, a late approval can’t start it, even after Resume. An action already underway may finish.",
            ],
          },
          {
            title: "Screen recording privacy",
            paragraphs: [
              "On macOS 27 and later, the setting to keep Home’s overlay out of screen recordings and screen shares is on by default. Turn it off in Settings to record the overlay.",
            ],
          },
        ],
      },
      {
        id: "performance",
        title: "Performance",
        summary: "Home, board updates and file transfers",
        changes: [
          {
            title: "A single pass through Home data",
            paragraphs: [
              "A large garden sends the desktop window a lot of data when you open Home. The window used to scan the same data again as each piece arrived. It now reads each piece once.",
              "In a local test with 2,500 extra Tendies, the median time to receive a 7.1 MB snapshot fell from 888 ms to 14 ms. The timer started with the daemon already running and stopped before the window drew anything.",
              "The measurements here and below cover individual operations. The time you save depends on your garden, device and connection.",
            ],
            source: {
              label: "See the Home benchmark",
              path: "pull/501",
            },
          },
          {
            title: "Faster graph updates",
            paragraphs: [
              "When one status changes on a board, the graph can keep its layout if the boxes and connections still fit. In a WebKit test with 40 boxes, the median update took 1 ms instead of 24 ms once sizes settled. We measured the update through layout, before painting the screen.",
            ],
            source: {
              label: "See the board layout measurements",
              path: "pull/506",
            },
          },
          {
            title: "Live previews in large gardens",
            paragraphs: [
              "Tend used to walk the same branches repeatedly to find live previews. It now checks the garden once per lookup.",
              "In a local test with 1,000 simulated workers, a Home lookup fell from 478 ms to 3 ms. In a five-worker test, a lookup in a branch with no children took slightly longer. These times cover the lookup alone.",
            ],
            source: {
              label: "See the preview measurements",
              path: "pull/496",
            },
          },
          {
            title: "File transfers over one connection",
            paragraphs: [
              "Large uploads travel in pieces. Tend can send the next piece over the same connection while keeping other requests separate.",
              "A 16 MiB test upload opened one connection for the file instead of 64. Median transfer time fell from 1,508 ms to 71 ms over local sockets with a stand-in for SSH. A real network adds its own delays.",
            ],
            source: {
              label: "See the upload benchmark",
              path: "pull/509",
            },
          },
        ],
      },
      {
        id: "daemon",
        title: "Daemon",
        summary: "Message recovery and reconnection",
        changes: [
          {
            title: "A pause after an uncertain send",
            paragraphs: [
              "Tend’s background service, the daemon, keeps track of messages. Suppose a Tendy receives a message just before a crash. After restarting, the daemon may be unable to tell whether it arrived. Sending it again could start the same job twice. Tend pauses and flags the message so you can check the conversation first.",
            ],
          },
          {
            title: "Retries when a computer goes offline",
            paragraphs: [
              "If a linked computer disconnects, Tend retries immediately. If the computer keeps connecting and dropping out, Tend waits a second between attempts. This leaves time for other work. Stopping the connection cancels its pending retry.",
              "When a connection breaks during a handoff, Tend checks what the other computer received before trying again.",
            ],
          },
        ],
      },
      {
        id: "toolkits",
        title: "Toolkits",
        summary: "GitHub reviews and database leases",
        changes: [
          {
            title: "GitHub reviews that remember a commit",
            paragraphs: [
              "Say Tend reviews your code on GitHub. You try an edit, then undo it by returning the pull request to the exact commit Tend reviewed. While the pull request is open, Tend remembers the last completed review round for that commit and skips the duplicate. You can still ask for a new round.",
              "When Tend can’t tell whether GitHub received a review, it asks you before trying again. You can agree up front on the checks a change needs. A draft you opened stays under your control. When new commits arrive, Tend checks which approvals and review decisions still apply.",
            ],
          },
          {
            title: "Fewer GitHub requests for unchanged drafts",
            paragraphs: [
              "Tendies watching pull requests in one repository can share a list for a minute. When one draft changes, only that draft needs another detailed read. Before writing, Tend still checks GitHub.",
              "In a simulated GitHub test, 26 Fixers watched 26 unchanged drafts on one account. After warm-up, they needed zero full rereads over 20 simulated minutes. In a second test, one of eight drafts changed and only that draft needed a full reread.",
            ],
            source: {
              label: "Read the GitHub request tests",
              path: "blob/d42ab35a363d3e145a05285d0714f2375675ef10/roles/fixer/allowance.test.ts",
            },
          },
          {
            title: "Data kept when a database stops",
            paragraphs: [
              "Previously, a day of inactivity could erase data in a leased database. The Resources card now shows when the database stopped and how much space it uses. Choose Start again to reopen it with its data.",
              "For toolkit authors, the SDK no longer exports defineLeasePool. Tend uses Leasehold for browsers, databases and development servers. Computers providing those resources need Node.js 22.18 or later.",
            ],
          },
        ],
      },
      {
        id: "quality",
        title: "Quality",
        summary: "Model checking and crash recovery tests",
        changes: [
          {
            title: "Model checking for duplicate reviews",
            paragraphs: [
              "What happens if a pull request returns to a commit Tend has already reviewed? A completed review should stay closed, and a genuinely new review round should still be possible.",
              "We tested that rule with a model checker. It explored 493 states and 1,848 transitions using the code Tend runs to track completed reviews. The model covered three commits and two rounds in different orders.",
              "That checks Tend’s local decision about whether to review again. It can’t tell us whether GitHub received a particular review.",
            ],
            source: {
              label: "See what the model checked",
              path: "blob/d42ab35a363d3e145a05285d0714f2375675ef10/docs/agents/formal-reliability.md",
            },
          },
          {
            title: "Tests for interruptions and Stop",
            paragraphs: [
              "An interruption can happen after a message is sent but before the confirmation is saved. We tested 2,320 interruption schedules from 186 starting states. The tests checked that Tend flagged uncertain messages, paused delivery and kept the remaining messages.",
              "Another test tried 2,401 short sequences after a message and Stop, including retries, restarts and gaps in the list of Tendies. It checked that retrying an old message couldn’t restore a Tendy’s computer access after Stop.",
            ],
            source: {
              label: "Read how recovery works",
              path: "blob/d42ab35a363d3e145a05285d0714f2375675ef10/docs/agents/formal-reliability.md",
            },
          },
        ],
      },
    ],
  },
] as const;
