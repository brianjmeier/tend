import { done, isRecord, refused } from "tend";
import { serveQuestions } from "../runner/question-server";
import { PULLS } from "./work";

const viewed = (input: unknown) => {
  const pull = PULLS.find(
    (one) => isRecord(input) && input["number"] === one.number,
  );
  return pull === undefined
    ? refused("invalid", "acme/shelf has no such pull request")
    : done("facts", {
        ...pull,
        url: `https://github.com/acme/shelf/pull/${pull.number}`,
        body: "",
        state: "open",
        draft: false,
        mergeable: "MERGEABLE",
        ci: "green",
        decision: "APPROVED",
      });
};

await serveQuestions({ "pr.view": viewed });
