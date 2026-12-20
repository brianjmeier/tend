import { defineRole } from "tend";

export default defineRole({
  id: "greeter",
  tools: ["greeting.greet", "messages.mail"],
  listens: [],
  skills: [
    {
      name: "greeting",
      description: "How the greeter works. Read it before you start.",
      body: "Greet whoever you are asked to with `greeting.greet`, and mail the greeting on with `messages.mail`.",
    },
  ],
  settings: [],
  secrets: [],
  board: "greeting.desk",
  helpers: [],
  carries: [],
  worksIn: { kind: "folder" },
  programTools: "all",
  palette: "role-2",
  offeredFirst: false,
});
