export const TOPICS = [
  { word: "board", asks: "What's a board?" },
  {
    word: "condition",
    asks: "How do I tell which work needs me and which waits on something else?",
  },
  { word: "role", asks: "What roles are there?" },
  { word: "toolkit", asks: "What's a toolkit?" },
  { word: "toolkit", asks: "What toolkits come with Tend?" },
  { word: "toolkit", asks: "Can you explain what each does?" },
  { word: "Listeners", asks: "How do I turn listeners on or off?" },
  { word: "memory", asks: "What do gardens remember?" },
  { word: "machine", asks: "Can Tendies run on another machine?" },
  { word: "snooze", asks: "How do I snooze a garden?" },
  { word: "fallback", asks: "What if a program runs out?" },
  { word: "person's folder", asks: "How do I add my own roles?" },
] as const;

export const TOPICS_REGION = {
  id: "topics",
  title: "Ask about Tend",
  component: "bound-list",
  source: { name: "garden.topics", params: {} },
} as const;
