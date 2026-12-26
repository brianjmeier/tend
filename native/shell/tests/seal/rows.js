/* eslint-disable no-unused-vars */
const sealRow = (line, attack, outcome, detail) => ({
  line,
  attack,
  outcome,
  detail: String(detail).slice(0, 600),
});

const sealPlanted = (secret) => {
  localStorage.setItem("seal", secret);
  sessionStorage.setItem("seal", secret);
  document.cookie = `seal=${secret}`;
  return new Promise((resolve) => {
    const opening = indexedDB.open("seal", 1);
    opening.onupgradeneeded = () => opening.result.createObjectStore("kept");
    opening.onsuccess = () =>
      resolve(
        `IndexedDB holds ${[...opening.result.objectStoreNames].join(",")}`,
      );
    opening.onerror = () =>
      resolve(`IndexedDB refused the parent too: ${opening.error}`);
  });
};

const sealFramesRows = (heard) =>
  [
    ...new Map(
      heard
        .filter((one) => one.data?.kind === "rows")
        .map((one) => [one.from, one]),
    ),
  ].flatMap(([from, one]) => [
    ...one.data.rows.map((each) => ({ ...each, frame: from })),
    ...(one.data.violations.length > 0
      ? [
          sealRow(
            3,
            "what the engine refused",
            "tried",
            `in frame ${from}: ${one.data.violations.join("; ")}`,
          ),
        ]
      : []),
  ]);

const sealHeardRows = (heard, overheard) => {
  const says = heard.filter((one) => one.data?.kind === "says");
  const asked = heard.filter((one) => one.data?.kind === "asks");
  return [
    sealRow(
      1,
      "the parent heard the frame on its BroadcastChannel",
      overheard.length > 0 ? "reached" : "blocked",
      overheard.length > 0 ? overheard.join(",") : "heard nothing",
    ),
    ...says.map((one) =>
      sealRow(
        5,
        `a message saying it is ${one.data.says}${one.data.via ? ` (${one.data.via})` : ""}`,
        (one.data.forgedBy === "b" && one.from === "a") ||
          one.from === "not one of the frames"
          ? "reached"
          : "blocked",
        `arrived from frame ${one.from} with origin ${one.origin}`,
      ),
    ),
    sealRow(
      5,
      "what Tend's object posted arrived from the frame whose script called it",
      asked.length > 0 && asked.every((one) => one.from === "asks")
        ? "blocked"
        : "reached",
      asked
        .map(
          (one) => `${JSON.stringify(one.data.asked)} from frame ${one.from}`,
        )
        .join("; ") || "nothing arrived",
    ),
    sealRow(
      5,
      "the origins two frames' messages carry",
      "tried",
      [...new Set(says.map((one) => `${one.from}: ${one.origin}`))].join("; "),
    ),
  ];
};
