export const releases = [
  {
    version: "0.1.0",
    stage: "Alpha",
    soon: "Coming soon. The download is still 0.0.25.",
    title: "Start on your Mac. Answer on your phone.",
    summary:
      "You’re halfway through a decision when it’s time to leave. Open Tend on your paired phone. Your choices are already there, and you can finish without starting over.",
    cover:
      "A question about where to meet, shown in the Mac overlay and in two views of the phone app. The screenshots use sample conversations.",
    before: [
      "Update both your computer and your phone. They don’t connect until both have 0.1.0.",
      "If you already have an order of accounts, a Tendy may start with a different one.",
      "Every open pull request on a merge train waits for your yes again.",
      "Model bans now also hold in gardens that use the older lists of accounts and models. 0.0.25 ignored them there.",
    ],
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
              "Find now has its own screen. Search for a garden or Tendy, then swipe back from the edge. In a conversation, tap Board to see the work behind it, or press Stop while the Tendy is working. Stop is new on the phone.",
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
              "The agenda for Thursday is ready. On your phone, you can now attach the PDF in the conversation itself, not only share it from another app. Ask for a quick check and press Send. The message moves into the conversation right away and shows how much of the file has gone. You can start writing the next one.",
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
              "If sending pauses, open Tend to finish the rest.",
            ],
            sources: [
              {
                label: "How sending in the background works",
                path: "pull/439",
              },
            ],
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
            title: "Open Tend and start reading",
            paragraphs: [
              "You open Tend on the train to see what happened. Your phone used to show nothing until your computer had sent everything again. Now you see your gardens and conversations as your phone last had them, and they catch up once it’s connected. Chats, boards and questions open when that’s done. Large gardens catch up sooner on a slow connection.",
              "Your phone shows this copy for up to seven days. When a network leaves an attempt to connect unanswered, that attempt no longer holds up the next one, so your phone comes back sooner.",
              "Tend also keeps up to eight recent chats ready while you move between them. An older one can reopen at its latest 50 entries, so you may need to scroll up again.",
            ],
            sources: [
              { label: "How recent chats stay ready", path: "pull/526" },
            ],
            flow: {
              title: "When you open Tend",
              steps: [
                "See what your phone had last",
                "Connect to your computer",
                "Catch up, then open a chat",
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
              "Home can also show a progress update or a link to the work.",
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
        summary: "Chat search, model backups, notifications and updates",
        changes: [
          {
            title: "Find the detail you remember",
            paragraphs: [
              "Was the meeting at ten or eleven? You remember agreeing on Thursday. On your Mac, press ⌘F and search for “Thursday”. On your phone, type “/find Thursday” in the message box and press Send. Tend takes you to the earlier message, even if you haven’t scrolled back to it. Nothing goes to your Tendy. On a phone, you can’t search a conversation that has ended.",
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
              "You asked for a summary of a long report. Halfway through, the account you’re using hits its limit. Under Model defaults in Settings, choose a model, its backups and one order of accounts for all of them. You can change the same three things from a conversation.",
              "Tend now tries every account that can run your first model before it moves to the next model. If you already have an order, it may start with a different account. In the pictures, the first account can’t run GPT-6.3 Astra, so 0.0.25 started with Claude Sonnet. Tend now starts with Pi, which can run your first choice.",
              "With four or more accounts, use Choose first account to move one to the top. Long lists are shortened. If nothing can continue, Tend alerts you and your Gardener, who can switch that Tendy among the choices you approved.",
              "A ban on a model now also holds in gardens that still use the older lists of accounts and models. In 0.0.25, they could start on a banned model. If every model a role could use is banned, Tend says so instead of starting it. A Tendy already running on a banned model keeps it.",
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
                    height: 998,
                  },
                  after: {
                    caption:
                      "See which accounts each model can use, and in what order.",
                    width: 1028,
                    height: 1398,
                  },
                },
                {
                  key: "picker",
                  title: "Conversation",
                  before: {
                    caption: "The first account runs a backup model.",
                    width: 1256,
                    height: 936,
                  },
                  after: {
                    caption:
                      "The first model runs, on an account that offers it.",
                    width: 976,
                    height: 594,
                  },
                },
              ],
            },
          },
          {
            title: "When macOS blocks notifications",
            paragraphs: [
              "You step away from your Mac, and a Tendy needs an answer. Tend can only notify you if macOS allows it. macOS used to ask when the first notification came, while you were away, so it was easy to miss. Tend now asks when it opens.",
              "If macOS blocks a notification, Tend tells you once. Settings always shows where things stand, and Open System Settings takes you to the right page. A Focus can still hold notifications back without Tend knowing.",
            ],
            comparison: {
              labels: ["0.0.25", "0.1.0 Alpha"],
              pairs: [
                {
                  key: "notifications",
                  title: "Settings",
                  before: {
                    caption: "Nothing tells you about notifications.",
                    width: 1364,
                    height: 438,
                  },
                  after: {
                    caption: "You can see that macOS blocks them, and fix it.",
                    width: 1364,
                    height: 552,
                  },
                },
              ],
            },
          },
          {
            title: "Drafts, lists and sign-ins",
            paragraphs: [
              "You go back to a chat with a saved draft and start typing before the draft has loaded. Tend now keeps both, with the draft first.",
              "A list that a toolkit keeps on a board, like memories, now usually shows a change after about a second. It could take a minute. Lists that ask GitHub or another computer keep their own pace.",
              "Google Cloud sometimes asks a question before it opens its sign-in page. You now get that question on the sign-in card, in its own words.",
            ],
          },
          {
            title: "Update when you’re ready",
            paragraphs: [
              "You’re about to share your screen. An update can wait. Tend can download and check it in the background, then show a dot when it’s ready. Choose Refresh when you have a moment.",
              "These notes cover changes since 0.0.25. Once 0.1.0 is out for everyone, 0.0.25 offers it under Updates in the sidebar, on a Mac and on Linux. Choose Download, Install and then Refresh. If you installed Tend with Nix, update your flake instead. After that, each computer can follow released versions or include candidates.",
              "Update your paired phone too. Until your computer and your phone both have 0.1.0, they don’t connect, and the phone tells you which one is behind. The Android app comes out on the GitHub release page at the same time. On an iPhone or iPad, the App Store update can arrive up to about a day after the computer’s.",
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
        summary: "Large gardens, handing work over and file transfers",
        changes: [
          {
            title: "Less waiting in large gardens",
            paragraphs: [
              "The more work you have going on, the more Tend has to read and draw. It now reads Home’s data once instead of starting over with every piece that arrives. When a task on a board changes from waiting to done, Tend can update it without laying out the whole board, as long as everything still fits.",
              "You’ll notice this most with a lot going on. In a small garden it may feel the same, and one kind of preview takes slightly longer to find.",
            ],
            sources: [
              { label: "Home test", path: "pull/501" },
              { label: "Preview test", path: "pull/496" },
              { label: "Board test", path: "pull/506" },
              { label: "Model list test", path: "pull/531" },
            ],
            measurements: [
              {
                label: "Receive a 7.1 MB Home with 2,500 extra Tendies",
                before: 888,
                after: 14,
                unit: "ms",
              },
              {
                label: "Look up live previews among 1,000 workers",
                before: 478,
                after: 3,
                unit: "ms",
              },
              {
                label: "Update one status in a 40-box graph",
                before: 24,
                after: 1,
                unit: "ms",
              },
              {
                label: "Open a list of 1,000 models with 400 accounts",
                before: 1017,
                after: 33,
                unit: "ms",
              },
            ],
          },
          {
            title: "When other apps keep your Mac busy",
            paragraphs: [
              "Tend now stays quick. On a Mac that already has it, this starts the next time you log in after opening the new version.",
            ],
          },
          {
            title: "From one Tendy to the next in seconds",
            paragraphs: [
              "A Builder finishes a page for your website and hands it in. With the Build and land toolkit, its Reviewer used to start about a minute later on average, because Tend looked for finished work every two minutes. It now looks every five seconds. What the Reviewer finds goes back to the Builder just as quickly.",
              "That’s only the time Tend itself adds. The work takes as long as before, and merging an approved change got a little slower.",
              "An action that Safety sends to a reviewer now runs as soon as it’s allowed. Permission questions from OpenCode and Antigravity no longer start a helper program each time.",
            ],
            sources: [
              { label: "Hand-in simulation", path: "pull/556" },
              { label: "Review test", path: "pull/548" },
              { label: "Permission test", path: "pull/557" },
            ],
            measurements: [
              {
                label: "Tend’s own wait before the Reviewer starts, on average",
                before: 60,
                after: 3,
                unit: "s",
              },
              {
                label:
                  "Tend’s own wait before the Builder gets the findings, on average",
                before: 62,
                after: 4,
                unit: "s",
              },
            ],
          },
          {
            title: "Several Builders, one repository",
            paragraphs: [
              "You ask five Builders to work on the same project. Each used to download the latest version by itself, one after another. Builders that start together now share one download. A Builder on its own doesn’t gain from this.",
              "Each also needs its own copy of the files. In a project with thousands of files, a Mac now writes that about twice as fast. In a small project, you probably won’t notice.",
            ],
            sources: [
              { label: "Five Builders test", path: "pull/547" },
              { label: "File copy test", path: "pull/546" },
            ],
            measurements: [
              {
                label:
                  "Get files ready for five Builders when a download takes 0.6 s",
                before: 3530,
                after: 724,
                unit: "ms",
              },
              {
                label: "Write one copy of 3,904 files on a Mac",
                before: 556,
                after: 284,
                unit: "ms",
              },
            ],
          },
          {
            title: "File transfers over one connection",
            paragraphs: [
              "A large file, like a presentation full of photos, travels in pieces. Tend can send the next piece over the same connection while keeping other requests separate.",
              "A 16 MiB file now takes one connection instead of 64. How much time you save depends on your network.",
            ],
            sources: [{ label: "See the upload benchmark", path: "pull/509" }],
            measurements: [
              {
                label: "Send 16 MiB within one computer, without a network",
                before: 1508,
                after: 71,
                unit: "ms",
              },
            ],
          },
        ],
      },
      {
        id: "daemon",
        title: "Daemon",
        summary: "Crash recovery, reconnection and terminals",
        changes: [
          {
            title: "After an unexpected shutdown",
            paragraphs: [
              "You ask a Tendy to prepare an invitation, and Tend closes unexpectedly just after you press Send. Did the request get through? Sending it again could start the same work twice. If Tend can’t confirm what happened after a restart, it pauses and flags the message so you can check the conversation first.",
              "A program from before the shutdown could also keep working while a second copy picked up the same job. Tend now ends the ones it left behind when it starts. It checks the process group and start time first, so it won’t stop a program just because it has the same process ID.",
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
            title: "When a connection drops",
            paragraphs: [
              "You close the lid of a linked laptop. Tend tries to reconnect immediately. If the connection keeps dropping, it waits longer each time, up to 30 seconds. When a connection breaks during a handoff, Tend checks what the other computer received before trying again.",
              "Sometimes a request is what crashes Tend on the other computer. It used to be sent again about every second, and whoever asked never heard back. After a second quick drop, Tend now says that it failed and lets the computer recover. Messages to a Tendy are still kept and tried again.",
              "On your own computer, the window catches up in about a quarter of a second after a short break instead of a full second, if it had been connected for at least a minute. A quiet conversation also stops showing a lost connection once it’s back online.",
            ],
            sources: [
              { label: "Crash test", path: "pull/542" },
              { label: "Reconnection test", path: "pull/560" },
            ],
            flow: {
              title: "After repeated quick disconnects",
              steps: [
                "Retry immediately",
                "If it drops again, say so",
                "Wait longer before each try",
              ],
            },
          },
          {
            title: "A long listing no longer closes your terminal",
            paragraphs: [
              "You list every file in a huge folder. If a program printed faster than Tend could show it, the terminal could close on you. Tend now skips the oldest output, says how much it skipped and keeps the terminal open. On a linked computer, it can still close if your screen takes in nothing for 20 seconds.",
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
        summary: "GitHub reviews, merge trains and database leases",
        changes: [
          {
            title: "GitHub reviews that remember a commit",
            paragraphs: [
              "A Tendy reviews a change to your website on GitHub. You try another edit, then undo it and return the pull request to the exact commit the Tendy reviewed. You don’t need a second copy of the same feedback. Tend remembers the completed review round while the pull request stays open. You can still request a new round.",
              "When Tend can’t tell whether GitHub received a review, it asks you before trying again. You can agree up front on the checks a change needs. A draft you opened stays under your control. When new commits arrive, Tend checks which approvals and review decisions still apply.",
              "When a pull request needs your approval, Tend first tries to put the question in the garden where the change lives. Previously you might have had to look one garden up to find it. If the only checks that failed are ones GitHub doesn’t require, Tend can ask whether to go on without them.",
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
            title: "Merge trains are gone",
            paragraphs: [
              "A pull request now simply waits for another one, and Build and land puts them in order. Each open pull request that was on a train waits for your yes on its own card, even if you gave one before the update. An arrow that made one wait for another becomes an ordinary wait, and you can still lift the ones you drew.",
            ],
          },
          {
            title: "Fewer GitHub requests for unchanged drafts",
            paragraphs: [
              "Tendies watching pull requests in one repository can share a list for a minute. When one draft changes, only that draft needs another detailed read. Before writing, Tend still checks GitHub.",
              "A draft nobody touches is no longer read in full again and again, which leaves more of your GitHub limit for other work.",
            ],
            sources: [
              {
                label: "How Tend saves GitHub requests",
                path: "blob/d42ab35a363d3e145a05285d0714f2375675ef10/roles/fixer/allowance.test.ts",
              },
            ],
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
        summary: "What Stop holds back",
        changes: [
          {
            title: "Stop holds",
            paragraphs: [
              "While a Tendy works in an app on your Mac, a bar shows what it’s doing. If you press Stop there, it can’t use your apps again until you write to it. Restarting Tend doesn’t change that, and neither does an older message that gets sent again.",
              "Stop in a chat also covers a file that’s still uploading. When it arrives, it doesn’t set the Tendy going again.",
            ],
            sources: [
              {
                label: "How Tend handles interruptions and Stop",
                path: "blob/d42ab35a363d3e145a05285d0714f2375675ef10/docs/agents/reliability.md#what-is-durable",
              },
            ],
          },
        ],
      },
    ],
  },
] as const;
