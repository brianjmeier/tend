window.sealRefusals = [];
addEventListener("securitypolicyviolation", (event) =>
  window.sealRefusals.push({
    at: performance.now(),
    said: `${event.violatedDirective} refused ${event.blockedURI || "an inline source"}`,
    away:
      /^https?:/.test(event.blockedURI) &&
      !/^https?:\/\/127\.0\.0\.1[:/]/.test(event.blockedURI),
  }),
);
