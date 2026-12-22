type Help = {
  readonly kind: "refused" | "edited" | "installed" | "personal" | "upgrade";
  readonly name: string;
  readonly reason: string;
  readonly source: string;
};

const entry = (name: string): string => {
  const supported =
    /^(?:(?:toolkits|roles)\/)?[\p{L}\p{N}][\p{L}\p{N} ._-]{0,79}(?:\/index\.ts)?$/u;
  return supported.test(name) ? `“${name}”` : "the entry in my toolkit folder";
};

const diagnosis = (reason: string): string => {
  if (reason.includes("an id of its own"))
    return " A built-in entry uses the same ID.";
  const versions =
    /written for version (\d{1,8}) of Tend's toolkit interface, and this Tend has version (\d{1,8})/.exec(
      reason,
    );
  if (versions)
    return ` It needs toolkit interface ${versions[1]} and Tend has ${versions[2]}.`;
  if (reason.includes("defineToolkit") || reason.includes("defineRole"))
    return " Check its declaration against this version of the SDK.";
  return "";
};

export const toolkitHelp = ({ kind, name, reason, source }: Help): string => {
  const pin = /, at commit ([0-9a-f]{10,64})$/.exec(source);
  const target = entry(name) + (pin ? ` (commit ${pin[1]})` : "");
  switch (kind) {
    case "upgrade":
      return "Tend stopped an app update while checking my personal toolkits and roles. Help me check them against the new SDK and propose a tested fix without changing my files.";
    case "refused":
      return `Tend couldn't load ${target}.${diagnosis(reason)} Check the current error and propose a tested fix that preserves my local edits, without changing my files.`;
    case "edited":
      return `I have local edits to ${target}. Compare them with the recorded source and propose an update that keeps my edits. Test it in a temporary copy without changing my files.`;
    case "installed":
      return `Check whether ${target} has an update and explain what it would change. Show me a proposal without changing my files.`;
    case "personal":
      return `Check ${target} against this version of the SDK and explain any changes it needs. Test fixes in a temporary copy without changing my files.`;
  }
};

export const displaySource = (source: string): string => {
  if (!source.includes("://")) return source;
  const suffix = source.search(/, (?:its folder |at commit )/);
  const address = suffix === -1 ? source : source.slice(0, suffix);
  if (!URL.canParse(address)) return "Git repository";
  const url = new URL(address);
  if (url.protocol !== "https:" && url.protocol !== "ssh:")
    return "Git repository";
  const repo = `${url.protocol}//${url.host}${url.pathname}`;
  return suffix === -1 ? repo : repo + source.slice(suffix);
};

export const SDK_REVIEW =
  "Ask Home to review these files against the new SDK, then try the update again.";

const TRIED_AGAIN_AT = / Trying again at \d{2}:\d{2}\.$/;

export const needsSdkReview = (message: string): boolean => {
  const why = message.trimEnd().replace(TRIED_AGAIN_AT, "");
  return (
    why.endsWith(SDK_REVIEW) ||
    (why.includes("works under build ") &&
      why.includes("The current build keeps running; ask Home to look at ") &&
      why.endsWith("with you, then try the update again."))
  );
};
