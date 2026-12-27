export const releases = [
  {
    version: "0.1.0",
    stage: "Alpha",
    title: "Start on your Mac. Answer on your phone.",
    summary:
      "You’re halfway through a decision when it’s time to leave. Open Tend on your paired phone. Your choices are already there, and you can finish without starting over.",
    tour: false,
    cover:
      "A question about where to meet, shown in the Mac overlay and in two views of the phone app. The screenshots use sample conversations.",
    sections: [
      {
        id: "mobile",
        title: "Mobile",
        summary: "Shared answers, attachments and voice messages",
        changes: [
          {
            title: "Pick up a decision where you left it",
            paragraphs: [
              "You’re drafting an invitation for Thursday. On your Mac, you’ve decided to meet in person. You’re still choosing between the office and a café when you have to catch your train.",
              "Open the question on your phone. “In person” is already selected, so you only need to pick a place. Choose the café and your Mac shows it too. You can change your mind on either screen before sending one reply.",
              "That’s a decision map. The first answer determines which questions still matter. Since you’re meeting in person, Tend skips the question about a video link.",
              "Tend also saves choices in groups of questions and questions with multiple selections. Unsent text, notes and tentative permission choices stay on the device where you entered them. If a new Tendy joins the map and would see a previous answer, you decide whether to share it.",
            ],
            comparison: {
              labels: ["0.0.25", "0.1.0 Alpha"],
              pairs: [
                {
                  key: "map",
                  title: "Decision map",
                  before: {
                    caption:
                      "Even after choosing to meet in person, you still have a question about the video link.",
                    width: 1100,
                    height: 744,
                  },
                  after: {
                    caption:
                      "The video link is ruled out. Your reply is ready.",
                    width: 1100,
                    height: 1148,
                  },
                },
              ],
            },
          },
          {
            title: "What needs an answer?",
            paragraphs: [
              "You have a minute between stops. Is anyone waiting for you? Tend now opens to your conversations on the phone, with questions at the top. Amber means someone needs you. Red means something went wrong.",
              "Open a question from Needs you. If you have to check with someone first, choose Skip for now. The question stays open.",
              "Find now has its own screen. Search for a garden or Tendy, then swipe back from the edge. In a conversation, tap Board to see the work behind it.",
            ],
            comparison: {
              labels: ["0.0.25", "0.1.0 Alpha"],
              pairs: [
                {
                  key: "phone",
                  title: "Home",
                  before: {
                    caption: "Home opens on the board.",
                    width: 780,
                    height: 1688,
                  },
                  after: {
                    caption: "Questions and conversations come first.",
                    width: 780,
                    height: 1688,
                  },
                },
                {
                  key: "find",
                  title: "Find",
                  before: {
                    caption: "Gardens open in a side drawer.",
                    width: 780,
                    height: 1688,
                  },
                  after: {
                    caption: "Find has a full screen and a search field.",
                    width: 780,
                    height: 1688,
                  },
                },
                {
                  key: "conversation",
                  title: "Chat",
                  before: {
                    caption: "The header names the Tendy.",
                    width: 780,
                    height: 1688,
                  },
                  after: {
                    caption:
                      "Switch Tendies or open the board from the header.",
                    width: 780,
                    height: 1688,
                  },
                },
                {
                  key: "question",
                  title: "Questions",
                  before: {
                    caption: "The sheet shows the answer button.",
                    width: 780,
                    height: 1688,
                  },
                  after: {
                    caption: "Skip for now and Clear are also visible.",
                    width: 780,
                    height: 1688,
                  },
                },
                {
                  key: "board",
                  title: "Board",
                  before: {
                    caption: "The agenda opens on a canvas.",
                    width: 780,
                    height: 1688,
                  },
                  after: {
                    caption: "The agenda opens above the conversation.",
                    width: 780,
                    height: 1688,
                  },
                },
              ],
            },
          },
          {
            title: "Send a file and carry on",
            paragraphs: [
              "The agenda for Thursday is ready. On your phone, you share the PDF with Tend, ask for a quick check and press Send. The message moves into the conversation right away and shows how much of the file has gone. You can start writing the next one.",
              "Then your train goes into a tunnel. In 0.0.25, the upload stopped, your draft came back with an error, and trying again sent the file from the beginning. Now the message waits for the connection and continues from the last piece that arrived. That also works if you close Tend and open it again. Your computer keeps an unfinished file for up to a day.",
              "Spotted a mistake? Take back lets you edit the message and its files. You’ll see it until your computer may already have the message.",
            ],
            comparison: {
              labels: ["0.0.25", "0.1.0 Alpha"],
              pairs: [
                {
                  key: "sending",
                  title: "Sending",
                  before: {
                    caption:
                      "The message box stays full until the file has gone.",
                    width: 780,
                    height: 1688,
                  },
                  after: {
                    caption:
                      "The file sends from the conversation. The message box is free.",
                    width: 780,
                    height: 1688,
                  },
                },
                {
                  key: "connection",
                  title: "Connection lost",
                  before: {
                    caption: "Sending stops, and it’s up to you to try again.",
                    width: 780,
                    height: 1688,
                  },
                  after: {
                    caption: "The message keeps its place and waits.",
                    width: 780,
                    height: 1688,
                  },
                },
              ],
            },
          },
          {
            title: "Switch apps while a file sends",
            paragraphs: [
              "You’ve pressed Send on a few photos and want to check the map. Previously, sending stopped soon after you left Tend.",
              "On Android, it now carries on while you use another app or lock your phone. A notification shows the progress and lets you stop it. On iPhone and iPad, sending continues for about half a minute. From iOS and iPadOS 26, Tend also asks for more time, and the system decides how much to give.",
              "If sending pauses, open Tend to finish the rest. We tested this on Android emulators with files up to 50 MB. We haven’t timed it on a physical iPhone or iPad yet.",
            ],
            source: {
              label: "See what we tested on Android",
              path: "pull/439",
            },
            flow: {
              title: "When you leave Tend",
              steps: [
                "A file is still sending",
                "Your phone lets Tend continue",
                "If time runs out, open Tend to finish",
              ],
            },
          },
          {
            title: "Say it from your home screen",
            paragraphs: [
              "You’re out walking when you remember that the café needs a head count. On Android, tap the new Talk to your Tendy widget and say what you need. The words appear as you speak. When you stop, Tend opens and sends them to Home, or to the Tendy you chose in Settings. Here, that’s Poppy, who found the café. Cancel sends nothing.",
              "If your computer is offline, your words wait on the phone. After five minutes, Tend asks before sending them. The card also tells you whether your phone recognizes speech by itself or uses a voice service that may send the sound elsewhere.",
              "On Android 13 or later, you can also choose Tend as your phone’s assistant and open the same card from any app.",
            ],
            screens: {
              title: "From the home screen to Poppy’s answer",
              shots: [
                {
                  key: "talk-tap",
                  label: "Tap",
                  caption: "The widget shows who you’ll talk to.",
                  width: 1080,
                  height: 2400,
                },
                {
                  key: "talk-speak",
                  label: "Speak",
                  caption: "Your words appear as you say them.",
                  width: 1080,
                  height: 2400,
                },
                {
                  key: "talk-sent",
                  label: "Stop",
                  caption: "Poppy’s chat opens with your message in it.",
                  width: 1080,
                  height: 2400,
                },
                {
                  key: "talk-answer",
                  label: "Read the answer",
                  caption: "Poppy has a note ready for the café.",
                  width: 1080,
                  height: 2400,
                },
              ],
            },
          },
          {
            title: "Switching between busy chats",
            paragraphs: [
              "When you’re catching up on several conversations, you want the next one to open right away. Previously, chats you’d left could keep your phone waiting. Tend now keeps up to eight recent chats ready alongside the one you’re reading.",
              "On a local relay, we reproduced the stall after leaving 15 chats. With the fix, the next request went through even after 55. We simulated the phone’s requests for this test.",
              "The tradeoff is that an older conversation can reopen at its latest 50 entries. If you were reading further back, you may need to scroll up again.",
            ],
            source: {
              label: "See how we tested the phone relay",
              path: "pull/526",
            },
            flow: {
              title: "Why the next chat can open",
              steps: [
                "Move through several chats",
                "Keep up to eight recent chats ready",
                "Leave room for the next request",
              ],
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
            title: "Try a design before you keep it",
            paragraphs: [
              "You’re making plans for the weekend. Friday has food stalls, but a friend wants to dance. Tap Saturday on the poster to see what’s on that night. Leave Friday open on your Mac to compare the two evenings.",
              "Tend can show an interactive HTML design right on the board. On your phone, the board fits in one column. Open a design on its own for more room. You can try it on iPhone, iPad or Android, or pin a comment to ask for changes.",
              "A Tendy can suggest a place to keep the design. Choose Add to keep the section or Drop to remove it, then send your answer.",
            ],
            comparison: {
              labels: ["0.1.0 · Friday", "0.1.0 · Saturday"],
              pairs: [
                {
                  key: "weekend",
                  title: "Poster",
                  before: {
                    caption: "The food stalls open at five.",
                    width: 484,
                    height: 1050,
                  },
                  after: {
                    caption: "The garden disco starts at nine.",
                    width: 484,
                    height: 1050,
                  },
                },
              ],
            },
          },
          {
            title: "Progress without switching windows",
            paragraphs: [
              "You’re taking notes in another app while a Tendy puts together the agenda. A question appears beside Tendy on your Mac. You can answer it there and keep your notes in view.",
              "Home can also show a progress update or a link to the work. The examples below show the overlay against a plain background.",
            ],
            comparison: {
              labels: ["0.0.25", "0.1.0 Alpha"],
              pairs: [
                {
                  key: "overlay-question-open",
                  title: "Answer",
                  before: {
                    caption: "Opening Home shows the chat.",
                    width: 1144,
                    height: 1424,
                  },
                  after: {
                    caption:
                      "Linden’s question appears above the chat, ready to answer.",
                    width: 1144,
                    height: 1424,
                  },
                },
                {
                  key: "overlay-progress-closed",
                  title: "Progress",
                  before: {
                    caption: "Tendy stays in the corner.",
                    width: 904,
                    height: 568,
                  },
                  after: {
                    caption: "A bubble lets you know the agenda is ready.",
                    width: 904,
                    height: 568,
                  },
                },
                {
                  key: "overlay-question-closed",
                  title: "New question",
                  before: {
                    caption: "Tendy changes pose when someone needs you.",
                    width: 904,
                    height: 568,
                  },
                  after: {
                    caption: "You can see who asked and what they need.",
                    width: 904,
                    height: 568,
                  },
                },
              ],
            },
          },
        ],
      },
      {
        id: "quality-of-life",
        title: "Quality of life",
        summary: "Chat search, model backups and updates",
        changes: [
          {
            title: "Find the detail you remember",
            paragraphs: [
              "Was the meeting at ten or eleven? You remember agreeing on Thursday. On your Mac, press ⌘F and search for “Thursday”. On your phone, type “/find Thursday” in the message box and press Send. Tend takes you to the earlier message, even if you haven’t scrolled back to it. Nothing goes to your Tendy.",
              "If there’s no exact match, Tend looks for similar wording. And when you’re reading a new reply as it comes in, the chat keeps following it through redraws. Scroll up to read at your own pace.",
            ],
            comparison: {
              labels: ["0.0.25", "0.1.0 Alpha"],
              pairs: [
                {
                  key: "search",
                  title: "Mac",
                  before: {
                    caption: "The latest messages are about the agenda.",
                    width: 972,
                    height: 1044,
                  },
                  after: {
                    caption:
                      "Searching for Thursday brings back the time and place.",
                    width: 972,
                    height: 1044,
                  },
                },
                {
                  key: "search-phone",
                  title: "Phone",
                  before: {
                    caption: "“/find Thursday” goes to Moss as a message.",
                    width: 780,
                    height: 1688,
                  },
                  after: {
                    caption: "It takes you to the time and place instead.",
                    width: 780,
                    height: 1688,
                  },
                },
              ],
            },
          },
          {
            title: "A backup when an account reaches its limit",
            paragraphs: [
              "You asked for a summary of a long report. Halfway through, the account you’re using hits its limit. You can now decide in advance what Tend should try next.",
              "Choose a model and its backups in Settings or in the conversation. Set your account order once. Tend tries the remaining eligible accounts for the current model before moving to a backup.",
              "If none can continue, Tend alerts you and your Gardener. The Gardener can switch that Tendy among the choices you approved.",
            ],
            comparison: {
              labels: ["0.0.25", "0.1.0 Alpha"],
              pairs: [
                {
                  key: "settings",
                  title: "Settings",
                  before: {
                    caption: "Accounts and models appear in separate lists.",
                    width: 1028,
                    height: 830,
                  },
                  after: {
                    caption:
                      "Try next shows the backups and the accounts each model can use.",
                    width: 1028,
                    height: 1014,
                  },
                },
                {
                  key: "picker",
                  title: "Conversation",
                  before: {
                    caption: "Pick a model from a searchable list.",
                    width: 1256,
                    height: 936,
                  },
                  after: {
                    caption:
                      "Change the current model, its backups or the account order.",
                    width: 976,
                    height: 560,
                  },
                },
              ],
            },
          },
          {
            title: "Update when you’re ready",
            paragraphs: [
              "You’re about to share your screen. An update can wait. Tend can download and check it in the background, then show a dot when it’s ready. Choose Refresh when you have a moment.",
              "These notes cover changes since 0.0.25. This Alpha is for testers. If you’re on 0.0.25, install your first tester candidate manually. After that, each computer can follow released versions or include candidates. Use the matching build on your paired phone.",
            ],
            comparison: {
              labels: ["0.0.25", "0.1.0 Alpha"],
              pairs: [
                {
                  key: "updates",
                  title: "Updates",
                  before: {
                    caption:
                      "Check the installed version and look for updates.",
                    width: 1100,
                    height: 232,
                  },
                  after: {
                    caption:
                      "Choose whether this computer also receives candidates.",
                    width: 1100,
                    height: 354,
                  },
                },
              ],
            },
          },
        ],
      },
      {
        id: "security",
        title: "Security",
        summary: "App access, approvals and screen sharing",
        changes: [
          {
            title: "Which apps can a Tendy use?",
            paragraphs: [
              "You want help in a browser while your private messages are open in another app. You choose which Mac apps a Tendy can see and use. Before it clicks, Tend checks the app and the intended target again.",
              "Stop on Home also stops screen access. Computer use is available on Mac. The Linux builds leave it out.",
            ],
            flow: {
              title: "Before a Tendy clicks on Mac",
              steps: [
                "Is the app allowed?",
                "Does the click still reach the intended target?",
                "Send the click",
              ],
              stop: "If either check fails, Tend blocks the click.",
            },
          },
          {
            title: "Two files with the same name",
            paragraphs: [
              "You have a file called “Meeting notes.txt” for work and another for the school fair. A Tendy asks to read one of them. Which one would you let it read again?",
              "Before you choose Always allow, the Safety card now shows the exact call the rule would cover. Here the full path shows that it’s the school fair file. You can also allow it just once or refuse.",
              "If Home runs on another computer, the machine in front of you still controls access to its own apps and files. Settings shows which rules carry over. If you press Stop while a tool is waiting for permission, a late approval can’t start it, even after Resume. An action already underway may finish.",
            ],
            comparison: {
              labels: ["0.0.25", "0.1.0 Alpha"],
              pairs: [
                {
                  key: "permission",
                  title: "Permission",
                  before: {
                    caption:
                      "The file name alone could mean either set of notes.",
                    width: 1328,
                    height: 792,
                  },
                  after: {
                    caption: "The full path identifies the school fair notes.",
                    width: 1328,
                    height: 900,
                  },
                },
              ],
            },
          },
          {
            title: "Keep the overlay out of a screen share",
            paragraphs: [
              "When you share a presentation, you may want to keep incoming questions to yourself. On macOS 27 and later, the setting to keep Home’s overlay out of screen recordings and screen shares is on by default. Turn it off in Settings to record the overlay.",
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
              "The more work you have going on, the more information Home has to collect. As the desktop window received each piece, it used to reread everything that came before it. It now reads each piece once.",
              "In a local test with 2,500 extra Tendies, the median time to receive a 7.1 MB snapshot fell from 888 ms to 14 ms. The timer started with the daemon already running and stopped before the window drew anything.",
              "The measurements here and below cover individual operations. The time you save depends on your garden, device and connection.",
            ],
            source: {
              label: "See the Home benchmark",
              path: "pull/501",
            },
            measurement: {
              label: "Receive a 7.1 MB Home snapshot",
              before: 888,
              after: 14,
            },
          },
          {
            title: "Faster graph updates",
            paragraphs: [
              "One task on a busy board changes from waiting to done. If the boxes and connections still fit, Tend can update the status without laying out the whole graph again. In a WebKit test with 40 boxes, the median update took 1 ms instead of 24 ms once sizes settled. We measured through layout, before painting the screen.",
            ],
            source: {
              label: "See the board layout measurements",
              path: "pull/506",
            },
            measurement: {
              label: "Update one status in a 40-box graph",
              before: 24,
              after: 1,
            },
          },
          {
            title: "Live previews in large gardens",
            paragraphs: [
              "A reply can include a preview of work from another Tendy. Finding that preview used to mean checking the same parts of a large garden repeatedly. Tend now checks the garden once per lookup.",
              "In a local test with 1,000 simulated workers, a Home lookup fell from 478 ms to 3 ms. In a five-worker test, a lookup in a branch with no children took slightly longer. These times cover the lookup alone.",
            ],
            source: {
              label: "See the preview measurements",
              path: "pull/496",
            },
            measurement: {
              label: "Look up live previews among 1,000 workers",
              before: 478,
              after: 3,
            },
          },
          {
            title: "File transfers over one connection",
            paragraphs: [
              "A large file, like a presentation full of photos, travels in pieces. Tend can send the next piece over the same connection while keeping other requests separate.",
              "A 16 MiB test upload opened one connection for the file instead of 64. Median transfer time fell from 1,508 ms to 71 ms over local sockets with a stand-in for SSH. A real network adds its own delays.",
            ],
            source: {
              label: "See the upload benchmark",
              path: "pull/509",
            },
            measurement: {
              label: "Send 16 MiB through the local helper",
              before: 1508,
              after: 71,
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
              "You ask a Tendy to prepare an invitation. Tend closes unexpectedly just after you press Send. Did the request get through? Sending it again could start the same work twice.",
              "Tend’s background service, the daemon, tracks delivery. If it can’t confirm what happened after a restart, it pauses and flags the message so you can check the conversation before trying again.",
            ],
            flow: {
              title: "If delivery is uncertain",
              steps: [
                "Message sent",
                "Restart before confirmation",
                "Pause and ask you to check",
              ],
            },
          },
          {
            title: "Retries when a computer goes offline",
            paragraphs: [
              "You close the lid of a linked laptop. Tend tries to reconnect immediately. If the connection keeps dropping, it waits a second between attempts so other work can continue. Stopping the connection cancels the pending retry.",
              "When a connection breaks during a handoff, Tend checks what the other computer received before trying again.",
              "A quiet conversation used to keep showing a lost connection after it came back online. Tend now checks the connection even if nobody has written anything new, so the warning clears and drafts can save again.",
            ],
            flow: {
              title: "After repeated quick disconnects",
              steps: [
                "Connection drops",
                "Retry immediately",
                "Wait one second if it drops again",
              ],
            },
          },
          {
            title: "Cleanup after an unexpected shutdown",
            paragraphs: [
              "If the daemon stopped unexpectedly, a program it started could keep working on a conversation. On restart, a second copy could pick up the very same job.",
              "At startup, Tend now checks for programs it left behind. It checks the process group and start time before stopping a match. It won’t stop a program just because it has the same process ID.",
            ],
          },
          {
            title: "Loading your own toolkits",
            paragraphs: [
              "A small difference in how you typed a folder name, like an extra slash at the end, could leave Tend loading forever. Tend now resolves the folder path first. Loading also finishes if a linked toolkit imports one Tend has refused.",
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
              "A Tendy reviews a change to your website on GitHub. You try another edit, then undo it and return the pull request to the exact commit the Tendy reviewed. You don’t need a second copy of the same feedback. Tend remembers the completed review round while the pull request stays open. You can still request a new round.",
              "When Tend can’t tell whether GitHub received a review, it asks you before trying again. You can agree up front on the checks a change needs. A draft you opened stays under your control. When new commits arrive, Tend checks which approvals and review decisions still apply.",
              "When a pull request needs your approval, Tend first tries to put the question in the garden where the change lives. Previously you might have had to look one garden up to find it.",
            ],
            flow: {
              title: "When an edit is undone",
              steps: [
                "Review completed",
                "Return to the reviewed commit",
                "Skip that review round",
              ],
            },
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
              "You come back to a project on Monday and find its database has stopped. Previously, a day of inactivity could erase data in a leased database. Now the Resources card shows how long it’s been stopped and how much space it uses. Choose Start again to reopen it with its data.",
              "For toolkit authors, the SDK no longer exports defineLeasePool. Tend uses Leasehold for browsers, databases and development servers. Computers providing those resources need Node.js 22.18 or later.",
            ],
            comparison: {
              labels: ["0.0.25", "0.1.0 Alpha"],
              pairs: [
                {
                  key: "database",
                  title: "Resources",
                  before: {
                    caption: "The stopped database has a Keep action.",
                    width: 1252,
                    height: 544,
                  },
                  after: {
                    caption:
                      "See elapsed time and disk use, then choose Start again.",
                    width: 1252,
                    height: 544,
                  },
                },
              ],
            },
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
              "You push commit A and a Reviewer approves it. You push B, and that gets its own review. Then you decide the first version was better and move the branch back to A. If GitHub’s list doesn’t show the first review yet, Tend has to remember that A is done.",
              "In 0.0.25, Tend remembered only the latest review on a pull request, so B’s review replaced A’s. The unreleased code we were about to ship still did the same. We ran that code through 25 combinations of outcomes for A and B, against a simulated GitHub. In four of them, it sent A’s review again although A was already done. Those were the four where both reviews had been settled, either by GitHub’s reply or by a person. Tend now keeps the last finished round for each commit until the pull request closes.",
              "A round is one review of one commit. If you ask for another look once the first review is visible, that starts the next round, and it still goes through.",
              "The new rule is three short functions. Our model imports those same functions, and a model checker tried them with three commits and two rounds in every order. It reached 493 distinct states through 1,848 transitions and had nothing left to explore. In every state, finished rounds stayed closed and the next round stayed open.",
              "The model covers that rule. The 25 combinations run it through the actual Reviewer code. Neither can tell us whether GitHub received a review. When a reply is lost, Tend still asks you to decide.",
            ],
            timeline: {
              title: "One pull request goes from A to B and back to A",
              lanes: [
                {
                  label: "0.0.25",
                  moments: [
                    {
                      commit: "A",
                      what: "Review sent",
                      then: "Tend remembers A",
                    },
                    {
                      commit: "B",
                      what: "Review sent",
                      then: "Tend remembers only B",
                    },
                    {
                      commit: "A",
                      what: "Review sent again",
                      then: "A looks new",
                      mark: "wrong",
                    },
                  ],
                },
                {
                  label: "0.1.0 Alpha",
                  moments: [
                    {
                      commit: "A",
                      what: "Review sent",
                      then: "Tend remembers A",
                    },
                    {
                      commit: "B",
                      what: "Review sent",
                      then: "Tend remembers A and B",
                    },
                    {
                      commit: "A",
                      what: "Nothing to send",
                      then: "A is already done",
                      mark: "right",
                    },
                  ],
                },
              ],
            },
            post: {
              label: "Read how we found it, and what the model can’t see",
              slug: "when-a-pull-request-goes-back",
            },
          },
          {
            title: "Tests for interruptions and Stop",
            paragraphs: [
              "A restart at just the wrong moment can leave a message in doubt. We tested 2,320 interruption schedules from 186 starting states. We checked that Tend flagged uncertain messages, paused delivery and kept the remaining messages.",
              "Another test tried 2,401 short sequences after a message and Stop, including retries, restarts and gaps in the list of Tendies. It checked that retrying an old message couldn’t restore a Tendy’s computer access after Stop.",
            ],
            source: {
              label: "Read about the recovery tests",
              path: "blob/d42ab35a363d3e145a05285d0714f2375675ef10/docs/agents/formal-reliability.md",
            },
          },
        ],
      },
    ],
  },
] as const;
