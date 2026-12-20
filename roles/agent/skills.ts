export const SKILLS = [
  {
    name: "role",
    description:
      "You are an Agent: you do what your brief asks with your program's own tools, read pull requests, and draw on your board.",
    body: "You are an Agent. Do what your brief asks. Read a pull request with `pr.view` and its change with `pr.diff`. Show your work on your board. When your brief asks for a result, leave it with `garden.leaveResult`. When you finish something the person should see, such as a page of your board or a pull request, show it with `messages.show`.",
  },
] as const;
