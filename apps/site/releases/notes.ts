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
    note: "Once 0.1.0 has opened your gardens, going back to 0.0.25 isn’t straightforward.",
    sections: [
      {
        id: "mobile",
        title: "Mobile",
        summary: "Shared answers, attachments and voice messages",
        changes: [
          {
            title: "Pick up a decision where you left it",
            paragraphs: [
              "You’re drafting an invitation for Thursday. On your Mac, you’ve decided to meet in person, but you’re still choosing between the office and a café when you have to catch your train.",
              "Open the question on your phone. “In person” is already selected. Choose the café and your Mac shows it too. You can change your mind on either screen before you send one reply. And since you’re meeting in person, Tend skips the question about a video link.",
              "Your choices also carry over when a card has several questions. Text you haven’t sent stays on that device.",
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
              "Is anyone waiting for you? Tend now opens to your conversations on the phone, with questions at the top, in one row for each Tendy that asks. Amber means someone needs you. Red means something went wrong. If you have to check with someone first, choose Skip for now and the question stays open.",
              "Find has its own screen. Beside Find, the plus opens New Tendy, where you start a Tendy with its own garden. In a conversation, tap Board to see the work behind it, or press Stop while the Tendy is working. Stop is new on the phone.",
              "Web links in your chats and questions now open in your phone’s own browser, and mail links in its mail app. In 0.0.25, tapping either did nothing. If no app can open a link, Tend now says so.",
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
                    caption: "The header shows only this Tendy.",
                    width: 780,
                    height: 1688,
                  },
                  after: {
                    caption: "Other Tendies and the board are one tap away.",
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
            screens: {
              title: "Start a new Tendy from your phone",
              shots: [
                {
                  key: "new-tendy-plus",
                  label: "Tap the plus",
                  caption: "The plus beside Find opens New Tendy.",
                  width: 780,
                  height: 1688,
                },
                {
                  key: "new-tendy",
                  label: "Start it",
                  caption: "Say what it’s for, then press Start.",
                  width: 780,
                  height: 1688,
                },
              ],
            },
          },
          {
            title: "Write without losing your place",
            paragraphs: [
              "You’re on the train and think of something to ask. Tap the message bar under your conversations, and Home’s chat slides in from the side together with the keyboard. At the top left is who you’re writing to, and what they’re doing. Others you talk to stay small at the right, each with the number of questions they have for you, also while you type.",
              "When a Tendy asked you something in the middle of a chat, the whole question used to sit above the message field. Now it’s a short line with an amber dot, the question itself and, if there are more, “1 of 3”. Tap anywhere on it to answer. Your chat stays where it was.",
              "Send only lights up once there’s something to send, and the return key now starts a new line instead of sending. On Android, the space where the keyboard comes up no longer turns black for a moment.",
            ],
            comparison: {
              labels: ["0.0.25", "0.1.0 Alpha"],
              pairs: [
                {
                  key: "question-line",
                  title: "Question in a chat",
                  before: {
                    caption: "Linden’s questions fill most of the chat.",
                    width: 780,
                    height: 1688,
                  },
                  after: {
                    caption: "A short line holds the first of three questions.",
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
              "The agenda for Thursday is ready. On your phone, you can now attach the PDF in the conversation itself, not only share it from another app. Press Send, and the message moves into the conversation and shows how much of the file has gone. You can start writing the next one. It works the same way on your computer.",
              "Then your train goes into a tunnel. In 0.0.25, you’d have to send the file again from the beginning. Now the message waits and continues where it stopped, even if you close Tend and open it again. Your computer keeps an unfinished file for up to a day.",
              "Spotted a mistake? Take back lets you edit the message and its files until your computer may have it.",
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
              "On Android, sending carries on while you use another app or lock your phone. A notification shows the progress and lets you stop it. On iPhone and iPad, it continues for about half a minute, or longer if the system allows it. If it pauses, open Tend to finish the rest.",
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
                "Sending goes on in the background",
                "If it pauses, open Tend to finish",
              ],
            },
          },
          {
            title: "Say it from your home screen",
            paragraphs: [
              "You’re out walking when you remember that the café needs a head count. On Android, tap the new Talk to your Tendy widget and say what you need. When you stop, Tend sends your words to Home, or to the Tendy you chose in Settings. Cancel sends nothing.",
              "If your computer is offline, your words wait on the phone. After five minutes, Tend asks before sending them. The card also tells you if your phone’s voice service may send the sound elsewhere.",
              "On Android 13 or later, you can also make Tend your phone’s assistant and open the same card from any app.",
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
                  label: "Done",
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
              "Your phone used to show nothing until your computer had sent everything again. Now you see your gardens as your phone last had them, for up to seven days. Chats, boards and questions open once it’s connected. The first time after updating, you still wait.",
              "Large gardens catch up sooner on a slow connection. If the connection stays down, a small “Not connected” at the top says so, instead of a notice over the message field. Tap it to see why and choose Try now. When a network drops your phone’s attempts to connect, it also comes back sooner.",
              "Up to eight recent chats stay ready while you move between them. An older one can reopen at its latest 50 entries.",
            ],
            comparison: {
              labels: ["0.0.25", "0.1.0 Alpha"],
              pairs: [
                {
                  key: "line",
                  title: "Connection",
                  before: {
                    caption: "A notice covers the message field.",
                    width: 780,
                    height: 1688,
                  },
                  after: {
                    caption:
                      "A small “Not connected” at the top. The message field stays free.",
                    width: 780,
                    height: 1688,
                  },
                },
              ],
            },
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
        summary: "Interactive boards, tickets, Settings and the Mac overlay",
        changes: [
          {
            title: "Tendy comes down on a rope",
            paragraphs: [
              "You open Tend, and Tendy comes down on a rope. When your garden is there, Tendy lands in its corner while the rest eases in around it. On your computer, 0.0.25 only showed a small sprout beside a line of text: first “Reaching Tend on this machine”, then “Connecting to Tend”. Tendy comes down on your phone too.",
              "If your computer takes a while to answer, Tendy hangs there and tells you what it’s waiting for. If the answer with your gardens goes missing on the way, Tend on your computer now asks for it again by itself. A key or a tap skips the landing. If your device is set to show less motion, Tendy is already standing in its corner. And if you chose Dark on a light computer, Tend’s first page is now dark too.",
            ],
            clips: [
              {
                key: "opening",
                label: "On your computer",
                caption: "Tendy comes down to the bottom right corner.",
                width: 2240,
                height: 1400,
              },
              {
                key: "opening-phone",
                label: "On your phone",
                caption: "Tendy comes down to the message bar.",
                width: 780,
                height: 1688,
              },
            ],
          },
          {
            title: "Boards stand in the middle",
            paragraphs: [
              "Press Fit on a computer or iPad, and a board now stands in the middle of the free space, wide ticket boards and all. In 0.0.25, it stuck to the left. A board you haven’t moved opens that way too, and one with a zoom of your own keeps it.",
            ],
            comparison: {
              labels: ["0.0.25", "0.1.0 Alpha"],
              pairs: [
                {
                  key: "board-fit",
                  title: "Fit",
                  before: {
                    caption: "The board sticks to the left.",
                    width: 2160,
                    height: 1200,
                  },
                  after: {
                    caption: "It stands in the middle of the free space.",
                    width: 2160,
                    height: 1200,
                  },
                },
              ],
            },
          },
          {
            title: "See the choices in the question",
            paragraphs: [
              "Should the school fair’s stalls stand in the hall or in the yard? A Tendy can now show you both plans in the question itself: how many stalls fit, what happens if it rains, and what’s still open. You see them on the board, in a conversation or on your phone, above the answers.",
              "The drawing can also show steps in their order, or what a Tendy found out. It’s there to look at, so pressing it doesn’t answer for you. If there’s more background, it’s folded under Full details. In 0.0.25, the question itself held only words, and a drawing stayed on the board.",
            ],
            screens: {
              title: "A question that shows both plans",
              shots: [
                {
                  key: "question-drawing",
                  label: "On your computer",
                  caption:
                    "Both plans side by side, with the question and the answers below.",
                  width: 1328,
                  height: 1140,
                },
                {
                  key: "question-drawing-phone",
                  label: "On your phone",
                  caption: "The same plans, one point after the other.",
                  width: 780,
                  height: 1688,
                },
              ],
            },
          },
          {
            title: "Try a design before you keep it",
            paragraphs: [
              "You’re making plans for the weekend. Friday has food stalls, but a friend wants to dance. Tap Saturday on the poster to see what’s on that night.",
              "Tend can show an interactive HTML design right on the board, in its own look, on your computer, iPhone, iPad or Android. Open it over the whole window for more room, or pin a comment to ask for changes. A Tendy can suggest a place to keep it. Choose Add or Drop, then send your answer.",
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
            title: "Prepare work for later",
            paragraphs: [
              "You’re moving house next month and want help with it, but not today. Ask your Tendy to prepare a garden for the move. It sets one up with its cards, such as what to sort out first. Nothing runs in it until you press Begin, on your computer or your paired phone, say something to it, or let the Tendy that prepared it begin it.",
              "Or you spot a few things to change on your website. With the Build and land toolkit, Tend offers a garden that starts Builders a board of tickets. If the garden already shows the graph of who builds what, it keeps that. Each ticket gets its own garden. Once a ticket begins, its card moves by itself: to Ongoing, In review, and Done once the change is merged, or Cancelled if it ends without that.",
              "On your computer, press New ticket and a blank ticket opens. Write what’s missing, then press Begin there or on the board. Search by title to find a card on the board, even one folded under “more”. On a paired phone, you can search the board, open a ticket under New, write on it and begin it.",
            ],
            screens: {
              title: "Write a ticket and begin it from your phone",
              shots: [
                {
                  key: "ticket-phone-written",
                  label: "Write it",
                  caption: "Say what’s missing, why, and how you’ll check it.",
                  width: 780,
                  height: 1688,
                },
                {
                  key: "ticket-phone",
                  label: "Begin it",
                  caption: "Press Begin on a ticket under New.",
                  width: 780,
                  height: 1688,
                },
              ],
            },
          },
          {
            title: "Progress without switching windows",
            paragraphs: [
              "You’re taking notes in another app while a Tendy puts together the agenda. If you asked Home from over another app, its questions, news and links now appear there too, beside Tendy. You can answer and keep your notes in view.",
              "This is off until you turn it on: in Settings, under Appearance and shortcuts, choose Home’s Tendy over your other windows.",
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
          {
            title: "Settings, one topic at a time",
            paragraphs: [
              "You have a new phone and want to pair it. In 0.0.25, Settings on your computer was one long page, and pairing was under Machines and phone. Now you see one topic at a time, and Phone and relay is one of them. In topics that can differ between gardens, choose a garden at the top to see what holds there.",
            ],
            comparison: {
              labels: ["0.0.25", "0.1.0 Alpha"],
              pairs: [
                {
                  key: "settings-page",
                  title: "Settings",
                  before: {
                    caption:
                      "One long page that starts with models and accounts.",
                    width: 1200,
                    height: 2118,
                  },
                  after: {
                    caption: "Each topic by name, with a line about it.",
                    width: 1200,
                    height: 2118,
                  },
                },
              ],
            },
          },
          {
            title: "Limits for each machine",
            paragraphs: [
              "To leave room for video calls, you can now limit your laptop to two databases at once and let a linked machine run eight. In Settings, under Resources, each machine also has its own queue. When it’s on, builds and automatic turns can wait while the machine is busy. Messages you send skip the queue.",
              "When you update, each machine takes Home’s limits and uses Home’s setting for heavy commands to turn the queue on or off. It keeps any choices you already made for that machine while offline. Limits for individual gardens no longer apply. Machines you link later start with the default limits and the queue off.",
            ],
            comparison: {
              labels: ["This machine", "Studio"],
              pairs: [
                {
                  key: "resources",
                  title: "Resources",
                  before: {
                    caption:
                      "The queue is on, with up to two databases at once.",
                    width: 824,
                    height: 312,
                  },
                  after: {
                    caption:
                      "The queue is off, with up to eight databases at once.",
                    width: 824,
                    height: 312,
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
        summary:
          "Chat search, model backups, notifications, project settings and updates",
        changes: [
          {
            title: "Find the detail you remember",
            paragraphs: [
              "Was the meeting at ten or eleven? On your Mac, press ⌘F and search for “Thursday”. On your phone, type “/find Thursday” in the message box and press Send. Tend takes you to the earlier message, and nothing goes to your Tendy. On a phone, you can’t search a conversation that has ended.",
              "If there’s no exact match, Tend also finds words with a small typo and words that begin the same way.",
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
              "You asked for a summary of a long report. Halfway through, the account you’re using hits its limit. In Settings, open Programs and models. Under Model defaults, choose a model, its backups and one order of accounts for all of them. You can change the same three things from a conversation.",
              "With Claude Code, an empty weekly limit used to sit under the message field nearly all the time, on a phone as “Week —”. Now a limit only shows up there when it’s close, such as “14% left”, or used up.",
              "Tend now tries every account that can run your first model before it moves to the next model. In the pictures, the first account can’t run GPT-6.3 Astra, so 0.0.25 started with Claude Sonnet. Tend now starts with Pi, which can. If nothing can continue, Tend alerts you and your Gardener, who can switch that Tendy among the choices you approved.",
              "A model ban now also holds in gardens whose model settings date from before Tend 0.0.9. A few cases still get past a ban, such as a Tendy that’s already running on that model.",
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
                {
                  key: "usage",
                  title: "No limit close",
                  before: {
                    caption: "“Week —” shows, though there’s nothing to say.",
                    width: 780,
                    height: 318,
                  },
                  after: {
                    caption: "Only the model shows.",
                    width: 780,
                    height: 318,
                  },
                },
              ],
            },
          },
          {
            title: "A Tendy fills in the form while you write",
            paragraphs: [
              "You’re writing a letter on your Mac. Behind it, a Tendy fills in the sign-up form for the school fair in your browser. In 0.0.25, a Tendy could also click and type in the very app you were using. Now it first has to take over your Mac. It doesn’t ask you for that, but the bar on your screen says so, and you can press Take it back. If you switch to the browser while it’s typing in the background, it stops. It can go on once it has taken over, or once you’re in another app again.",
              "As long as you can see part of the browser window, it also stops if the form jumps to another field halfway through a text. And when a Tendy double-clicks an item in a list, the app now gets two clicks. In 0.0.25, it got only one.",
            ],
            flow: {
              title: "While a Tendy fills in a form",
              steps: [
                "Type a little",
                "Are you using the app now?",
                "Is it still the right field?",
                "Type on",
              ],
              stop: "If you’re using the app, the Tendy has to take over first. If it sees that it’s no longer the right field, it stops typing.",
            },
          },
          {
            title: "When macOS blocks notifications",
            paragraphs: [
              "You step away from your Mac, and a Tendy needs an answer. macOS used to ask whether Tend may notify you when the first notification came, while you were away. Tend now asks when it opens.",
              "If macOS blocks a notification, Tend tells you once. Settings shows where things stand, and Open System Settings takes you to the right page. A Focus can still hold notifications back without Tend knowing.",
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
                    height: 640,
                  },
                },
              ],
            },
          },
          {
            title: "What a project brings with it",
            paragraphs: [
              "You and a friend work on the school fair’s website. A project like that can bring settings of its own for Claude Code, such as commands that run whenever a Tendy changes a file, or tool servers. Before a Tendy on Claude Code starts there, a card shows you what they do. Choose Use them or Leave them out, on your computer or your phone. The Tendy waits for your answer and keeps what you send it.",
              "If you use them, Tend asks again when what the card shows changes, and usually when a script changes that a command there names by its path. Other files, installed packages and what a script calls can change unnoticed. If you leave them out, that holds for later versions too, until you remove your answer in Settings. Instructions, rules and skills that run nothing work without asking. If you trusted the project in Claude Code before Tend first looked, it starts without the card until Tend notices a change. Trusting it there later doesn’t skip the card.",
            ],
            screens: {
              title: "The card about a project’s own settings",
              shots: [
                {
                  key: "project-settings",
                  label: "On your computer",
                  caption:
                    "The card lists what would run, with both answers below.",
                  width: 1328,
                  height: 894,
                },
                {
                  key: "project-settings-phone",
                  label: "On your phone",
                  caption: "The same question, with both answers.",
                  width: 780,
                  height: 1688,
                },
              ],
            },
            flow: {
              title: "Before a Tendy starts in a project",
              steps: [
                "Does it bring settings that run something?",
                "See on a card what they do",
                "Use them, or leave them out",
                "The Tendy starts",
              ],
            },
          },
          {
            title: "Drafts, lists and sign-ins",
            paragraphs: [
              "You go back to a chat and start typing before your saved draft has loaded. Tend now keeps both, with the draft first.",
              "A list that a toolkit keeps on a board, like memories, now usually shows a change after about a second instead of up to a minute. Lists that ask GitHub or another computer keep their own pace.",
              "Your board can now follow a named note or a list from a garden directly inside yours.",
              "A Tendy can now ask you to sign in to a program, such as Google Cloud. If the program asks something first, you answer it on the same card.",
              "When one Tendy leaves another a note, the chat now says “Note from” instead of “FYI from”, with “Not read yet” beside it until the note is read.",
            ],
          },
          {
            title: "Update when you’re ready",
            paragraphs: [
              "You’re about to share your screen. An update can wait. Tend now downloads and checks it in the background, then shows a dot when it’s ready. Choose Refresh when you have a moment.",
              "Once 0.1.0 is out for everyone, 0.0.25 offers it under Updates in the sidebar, on a Mac and on Linux. With Nix, it comes through your flake. From 0.1.0 on, each computer can also get test builds, called candidates.",
              "A phone and a computer connect only once both have 0.1.0, and the phone tells you which one is behind. The Android app comes out on the GitHub release page at the same time. For iPhone and iPad, Apple decides, and it can take a day or longer.",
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
                      "Choose whether this computer also gets candidates.",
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
              "You want help in a browser while your private messages are open in another app. With Tend’s computer use, you choose which Mac apps a Tendy can see and use. A card asks you the first time it needs one. Before it clicks, Tend checks the app and the intended target again.",
              "This covers computer use only. A Tendy that can run commands may still reach other apps that way. Stop on Home also stops the pictures it takes of your screen. Letting Home watch your screen has its own switch. Computer use isn’t available on Linux.",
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
              "You have a file called “Meeting notes.txt” for work and another for the school fair. A Tendy asks to read one of them. Before you choose Always allow, the Safety card now shows the exact call the rule would cover. Here, the full path shows that it’s the school fair file.",
              "If Home runs on another computer, the machine in front of you still controls access to its own apps and files. If you press Stop while a tool is waiting for permission, a late approval can’t start it. An action already underway may finish.",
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
              "When you share a presentation, you may want to keep incoming questions to yourself. On macOS 27 and later, Home’s overlay stays out of screen recordings and screen shares, unless you turn that off in Settings.",
            ],
          },
        ],
      },
      {
        id: "performance",
        title: "Performance",
        summary: "Large gardens, a busy Mac and handing work over",
        changes: [
          {
            title: "Less waiting when a lot is going on",
            paragraphs: [
              "The more work you have going on, the more Tend has to read and draw. It now reads Home’s data once instead of starting over with every piece that arrives, and updates one task on a board without laying out the rest, if everything still fits. In a small garden, it may feel the same.",
              "Tend answers sooner when other apps keep your Mac busy. On a Mac that already has it, this starts the next time you log in after opening the new version.",
              "If connecting to a linked computer takes a moment, a large file you send from your computer now gets there sooner. Tend reuses the connection, while 0.0.25 connected again for every piece.",
            ],
            sources: [
              { label: "Home test", path: "pull/501" },
              { label: "Preview test", path: "pull/496" },
              { label: "Board test", path: "pull/506" },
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
            ],
          },
          {
            title: "From one Tendy to the next in seconds",
            paragraphs: [
              "A Builder finishes a page for your website and hands it in. With the Build and land toolkit, its Reviewer used to start about a minute later on average. Tend now looks for finished work every five seconds, and what the Reviewer finds goes back just as quickly. The work itself takes as long as before, and merging an approved change got a little slower.",
              "An action that Safety sends to a reviewer now runs as soon as it’s allowed.",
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
              "You ask five Builders to work on the same project. Those that start together now share one download instead of each fetching the latest version by itself.",
              "Each also needs its own copy of the files. In a project with thousands of files, a Mac now writes that about twice as fast.",
              "On Claude Code, most Tendies now start with only the Tend tools their work needs, and look up the others when they need them. That makes a Builder’s first request about a quarter smaller.",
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
              "You ask a Tendy to prepare an invitation, and Tend closes unexpectedly just after you press Send. Did the request get through? If Tend can’t confirm it after a restart, it pauses and flags the message so you can check the conversation. Sending it again could start the same work twice.",
              "When it starts, Tend also ends the programs it left behind, so two copies don’t work on the same job.",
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
              "You close the lid of a linked laptop. Tend tries to reconnect immediately, then waits longer each time, up to 30 seconds.",
              "Sometimes a request is what crashes Tend on the other computer. It used to be sent again on every reconnect, and whoever asked never heard back. After a second quick drop, Tend now says that it failed and lets the computer recover. Messages to a Tendy are still kept and tried again.",
              "On your own computer, the window catches up in about a quarter of a second after a short break instead of a full second, if it had been connected for at least a minute.",
            ],
            sources: [
              { label: "Crash test", path: "pull/542" },
              { label: "Reconnection test", path: "pull/560" },
            ],
            flow: {
              title: "After repeated quick disconnects",
              steps: [
                "First drop: reconnect at once",
                "Second quick drop: say the request failed",
                "Wait longer each time, up to 30 seconds",
              ],
            },
          },
          {
            title: "A long listing no longer closes your terminal",
            paragraphs: [
              "You list every file in a huge folder. If a program printed faster than Tend could show it, the terminal could close on you. Tend now skips the oldest output and says how much. On a linked computer, it can still close if your screen takes in nothing for 20 seconds.",
            ],
          },
        ],
      },
      {
        id: "toolkits",
        title: "Toolkits",
        summary:
          "GitHub reviews, swarms, work modes, on-call help and databases",
        changes: [
          {
            title: "GitHub reviews that remember a commit",
            paragraphs: [
              "A Tendy reviews a change to your website on GitHub. You try another edit, then undo it. Tend remembers that it reviewed this exact commit, so you don’t get the same feedback twice. You can still ask for a new round.",
              "You can now agree up front on the checks a change needs. If you turn a pull request into a draft, Tend leaves it one until you say otherwise. If the only checks that failed are ones GitHub doesn’t require, Tend can ask whether to go on without them. The question comes up in the garden where the change lives. Tend also asks GitHub less about drafts nobody touches. When a pull request’s card offers both a rebase and a squash, you can press one after the other, and they run in that order.",
              "Tend reviews other people’s pull requests for you in each repository where you turn on automatic reviews. If automatic reviews were already on, a card asks in each garden that used them whether to keep reviewing there. Until you answer, new pull requests wait on that garden’s board.",
              "Tend leaves pull requests about architecture decisions to you: the ones labelled “adr”, unless you chose another label in the settings. Then only that label counts. If you cleared it, Tend reviews those too and may approve them. If you’re asked to review one, or your request for changes still holds it after a new commit, a card now says so. The same label decides which pull requests Tend merges only with your yes.",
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
            title: "A first look while you’re on call",
            paragraphs: [
              "Your shop stops taking orders during your shift. Better Stack pages you as usual, but an Agent can now start looking into it. On-call is off until you ask Home’s Tendy to set it up with Better Stack and Slack. With Listeners off, On-call stops watching and sends no notices when Agents stop.",
              "Treat this first version as extra help. While Home’s computer sleeps, nothing is watched. An incident more than an hour old when On-call first sees it gets no Agent. An Agent may also wait for you to answer a card about the project’s settings.",
              "New incidents wait if five are being investigated or ten Agents still have work left. Agents on hold can resume together, so more than five can work at once.",
              "Agents are told not to silence a page or share secrets or customer data. Nobody checks the text of a reply before it goes out. With Safety on, Tend blocks calls it recognises that would silence a page or post anything but a plain reply in a thread of your chosen Slack channel. It can’t catch everything. Use read-only tokens for Better Stack.",
              "With Safety off, On-call still starts Agents and keeps those already working. The instructions stay the same, but Tend doesn’t enforce them. An Agent with access could silence a page or post outside the thread without asking you. On-call can’t learn new Slack threads, so you may see a stop notice in Tend instead.",
            ],
            flow: {
              title: "What the Agent is asked to do",
              steps: [
                "Find the alert in Slack",
                "Check your runbook, logs and code",
                "Reply only in the alert’s thread",
              ],
              stop: "If the Agent can’t find the alert, it’s asked to keep investigating and report back in Tend.",
            },
          },
          {
            title: "A shared board for Tendies working side by side",
            paragraphs: [
              "You split an investigation or a multi-part refactor across several Builders. Instead of a lead agent relaying messages back and forth, the new Swarm board toolkit gives sibling Tendies one shared task board and feed. Any Tendy claims an open task in one step — if another sibling already took it, the call refuses right away — and each Tendy reads only what’s new since its last check.",
              "Updates stay quiet by default so every note doesn’t wake the whole room. A Tendy names a sibling with @Name only when that sibling needs to wake now. If a Tendy ends while holding a task, the board returns that task to Open on its own, and you can release a claimed task from the board yourself.",
              "The new Swarm Garden role opens with the Tasks and Feed columns on its board and stays quiet while its subgardens coordinate, updating live without an orchestrator taking turns. Both the toolkit and the role are opt-in — assign Swarm board to the roles you want in Settings.",
            ],
            flow: {
              title: "How sibling Tendies share a Swarm board",
              steps: [
                "Read open tasks and new feed notes",
                "Claim one task atomically",
                "Post findings; @mention a sibling only when they need to wake now",
              ],
              stop: "If a Tendy ends before finishing, its claimed tasks return to Open automatically.",
            },
          },
          {
            title: "Choose how to run a job, and learn from each run",
            paragraphs: [
              "Not every job fits the same setup. A quick local check is fastest with one Builder, a scoped change that needs review and merging belongs in Build and land, and low-overlap exploratory work benefits from a swarm. The new Work mode toolkit lets a Gardener weigh five quick signals — scope, file overlap, whether it needs a pull request, whether workers can unblock each other, and how settled the product call is — and launch the chosen mode directly with a one-line hypothesis.",
              "Overriding the recommendation is built in: state why, and Tend tracks the override as an experiment. When the Tendies on a run finish, the run moves to Needs retro with its elapsed time and swarm activity already filled in, and you can confirm the outcome in one click on the board.",
              "Over time, the Empirical scorecard tracks fit rates, git collisions and winning overrides across modes, and flags when repeated regrets or successful overrides suggest tuning the rules. Like Swarm board, Work mode is opt-in through Settings.",
            ],
            flow: {
              title: "One work-mode loop",
              steps: [
                "Weigh the work’s shape and launch a Builder, Build and land, or a swarm",
                "Track wall-clock time and swarm activity as the Tendies finish",
                "Record a one-line retro and review the scorecard when drift shows up",
              ],
            },
          },
          {
            title: "Merge trains are gone",
            paragraphs: [
              "To merge pull requests in order, one now simply waits for another, and Build and land takes care of the order. Each open one from a train waits for your yes on its own card, even if you gave one before the update.",
            ],
          },
          {
            title: "Data kept when a database stops",
            paragraphs: [
              "You come back to a project on Monday and find its database has stopped. Previously, a day of inactivity could erase its data. Now the Resources card shows how long it’s been stopped and how much space it uses. Choose Start again to reopen it. It stays until its Tendy ends or gives it back.",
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
          {
            title: "If you write your own toolkits",
            paragraphs: [
              "Tend’s SDK no longer has the helpers for leases, some board parts and some older calls. If a toolkit you wrote uses something that’s gone, the update waits until it’s adapted. Tend can do that for you if your folder is in Git and has no uncommitted changes.",
            ],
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
              "While a Tendy works in an app on your Mac, a bar shows what it’s doing. If you press Stop there, it can’t go on with computer use until you write to it. Restarting Tend doesn’t change that, and neither does an older message that gets sent again.",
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
