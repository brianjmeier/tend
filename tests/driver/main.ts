import { isGitHubsMac } from "./where";

/** Holds the stand-in to the driver Tend ships. Where the tests would be skipped it fails, so CI cannot pass without them. */
if (isGitHubsMac(process.env, process.platform))
  process.exitCode = await Bun.spawn(
    [process.execPath, "test", import.meta.dir, ...process.argv.slice(2)],
    { stdio: ["inherit", "inherit", "inherit"] },
  ).exited;
else {
  console.error(
    "The driver that uses a Mac's windows is started for a test on GitHub's Macs only, never on a person's.",
  );
  process.exitCode = 2;
}
