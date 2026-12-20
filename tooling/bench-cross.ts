// macOS Home, a loopback HTTPS release server, four simultaneous Linux SSH
// peers, then a fifth fresh peer to exercise the verified cache.
import "./bun-version-guard";
import {
  cp,
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { resolve } from "node:path";
import { build, type Build } from "./bench-backend";
import { runAgents } from "./bench-agents";
import type { Archive } from "../apps/pack/src/index";
import { lines } from "../packages/programs/src/lines";
import {
  HEALTH_PATH,
  type MachineLink,
  type Answer,
} from "../packages/protocol/src/index";
import { installUnder } from "../packages/world/src/install";
import { sender } from "../tests/tracer/daemon";

const variants = ["portable", "core", "native"] as const;
type Variant = (typeof variants)[number];
const repo = resolve(import.meta.dir, "..");
const image = "tend-bench-ssh:" + crypto.randomUUID();
const command = async (cmd: string[]) => {
  const child = Bun.spawn(cmd, {
    cwd: repo,
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
  });
  const [out, err, exit] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  if (exit !== 0) throw new Error(`${cmd[0]} failed: ${err.slice(-1700)}`);
  return out.trim();
};
const docker = (...args: string[]) => command(["docker", ...args]);

const sshFixture = async (root: string, ids: string[]) => {
  const hosts = ["orchid", "poppy", "iris", "lily", "mint"];
  const key = root + "/client";
  await command(["ssh-keygen", "-q", "-t", "ed25519", "-N", "", "-f", key]);
  const pub = (await readFile(key + ".pub", "utf8")).trim();
  const configs: string[] = [],
    pins: string[] = [];
  const starts = await Promise.allSettled(
    hosts.map(async (host) => {
      const id = await docker(
        "run",
        "--rm",
        "-d",
        "-p",
        "127.0.0.1::22",
        "-e",
        "BENCH_KEY=" + pub,
        image,
        "sh",
        "-ec",
        `
umask 077
mkdir -p /home/bench/.ssh
printf '%s\\n' "$BENCH_KEY" > /home/bench/.ssh/authorized_keys
chown -R bench:bench /home/bench/.ssh
ssh-keygen -q -t ed25519 -N '' -f /etc/ssh/ssh_host_ed25519_key
exec /usr/sbin/sshd -D -e -h /etc/ssh/ssh_host_ed25519_key -o AllowUsers=bench -o AuthenticationMethods=publickey -o PasswordAuthentication=no -o KbdInteractiveAuthentication=no -o PermitRootLogin=no -o DisableForwarding=yes -o MaxStartups=32
`,
      );
      ids.push(id);
      const port = (await docker("port", id, "22/tcp")).split(":").at(-1);
      const pubkey = await docker(
        "exec",
        id,
        "sh",
        "-ec",
        "for i in $(seq 1 100); do if [ -s /etc/ssh/ssh_host_ed25519_key.pub ]; then cat /etc/ssh/ssh_host_ed25519_key.pub; exit 0; fi; sleep .05; done; exit 1",
      );
      pins.push(`${host} ${pubkey}`);
      configs.push(`Host ${host}
  HostName 127.0.0.1
  Port ${port}
  HostKeyAlias ${host}
  User bench
  IdentityFile ${key}
  IdentitiesOnly yes
  IdentityAgent none
  StrictHostKeyChecking yes
  UserKnownHostsFile ${root}/hosts
  GlobalKnownHostsFile /dev/null
`);
    }),
  );
  for (const outcome of starts)
    if (outcome.status === "rejected") throw outcome.reason;
  await writeFile(root + "/hosts", pins.join("\n") + "\n");
  await writeFile(root + "/config", configs.join("\n"));
  await writeFile(
    root + "/bin/ssh",
    `#!/bin/sh\nexec /usr/bin/ssh -F '${root}/config' "$@"\n`,
    { mode: 0o700 },
  );
  await Promise.all(
    hosts.map(async (host) => {
      const arch = await command([root + "/bin/ssh", host, "uname -sm"]);
      if (arch !== "Linux aarch64")
        throw new Error("Unexpected Linux peer " + arch);
    }),
  );
  return hosts;
};

const certificate = async (root: string) => {
  const key = root + "/server.key",
    cert = root + "/server.crt";
  await writeFile(
    root + "/tls.cnf",
    "[req]\nprompt=no\ndistinguished_name=dn\nx509_extensions=ext\n[dn]\nCN=127.0.0.1\n[ext]\nsubjectAltName=IP:127.0.0.1\nbasicConstraints=CA:TRUE\n",
  );
  await command([
    "openssl",
    "req",
    "-x509",
    "-newkey",
    "rsa:2048",
    "-nodes",
    "-config",
    root + "/tls.cnf",
    "-keyout",
    key,
    "-out",
    cert,
    "-days",
    "1",
  ]);
  return { key, cert };
};

const crossTrial = async (
  b: Build,
  artifacts: string,
  variant: Variant,
  count: number,
) => {
  const root = await realpath(await mkdtemp("/tmp/t-cross-"));
  const containers: string[] = [];
  const under = root + "/u",
    ships = root + "/ships",
    home = root + "/home";
  const archive: Archive = await Bun.file(
    resolve(artifacts, variant, "archive.json"),
  ).json();
  let requests = 0;
  try {
    for (const folder of [ships, home, root + "/bin"]) await mkdir(folder);
    const hosts = await sshFixture(root, containers);
    const { key, cert } = await certificate(root);
    const server = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      tls: { key: Bun.file(key), cert: Bun.file(cert) },
      fetch(req) {
        if (new URL(req.url).pathname !== "/" + archive.path)
          return new Response(null, { status: 404 });
        requests++;
        return new Response(
          Bun.file(resolve(artifacts, variant, archive.path)),
        );
      },
    });
    try {
      await writeFile(
        ships + "/manifest.json",
        JSON.stringify({
          build: b.build,
          files: [],
          from: `https://127.0.0.1:${server.port}`,
          archives: [archive],
          nativePeers: variant !== "portable",
        }),
      );
      const child = Bun.spawn(
        [
          b[variant],
          "--under",
          under,
          "--code",
          variant === "native" ? b.installed + "/code" : b.code,
          "--ships",
          ships,
        ],
        {
          cwd: home,
          env: {
            PATH: root + "/bin:" + process.env.PATH,
            HOME: home,
            TMPDIR: root,
            NODE_EXTRA_CA_CERTS: cert,
          },
          stdin: "ignore",
          stdout: "pipe",
          stderr: "inherit",
        },
      );
      const deadline = setTimeout(() => child.kill("SIGKILL"), 180000);
      try {
        const socket = installUnder(under).socket;
        const ready = await lines(child.stdout).next();
        if (ready.done || !ready.value.includes(socket))
          throw new Error("Home did not start");
        const app = await readFile(under + "/credentials/app", "utf8");
        const send = sender(socket);
        const waves = Promise.withResolvers<void>();
        let done = false,
          peakRss = 0;
        const agents = runAgents(
          home,
          under,
          count,
          true,
          0,
          () => waves.resolve(),
          () => !done,
        );
        const link = async (names: string[]) => {
          const begin = performance.now();
          let active = true,
            slowest = 0;
          const probe = async () => {
            while (active) {
              const start = performance.now();
              if ((await send("GET", HEALTH_PATH, null, null)).status !== 200)
                throw new Error("Home health failed");
              slowest = Math.max(slowest, performance.now() - start);
              await Bun.sleep(20);
            }
          };
          const sample = async () => {
            while (active) {
              peakRss = Math.max(
                peakRss,
                Number(
                  await command(["ps", "-p", String(child.pid), "-o", "rss="]),
                ) / 1024,
              );
              await Bun.sleep(150);
            }
          };
          const probes = Promise.all([probe(), sample()]).catch(
            (error: unknown) => ({ error }),
          );
          const connected = new Map<string, number>();
          try {
            const answer = (
              await send("POST", "/v1/rpc/settings.writeHere", app, {
                id: "machines.linked",
                path: [],
                value: Object.fromEntries(names.map((h) => [h, h])),
              })
            ).body as Answer;
            if (answer.kind !== "done") throw new Error(JSON.stringify(answer));
            while (connected.size !== names.length) {
              connected.clear();
              const links = (
                await send("POST", "/v1/rpc/machines.links", app, {})
              ).body as MachineLink[];
              const elapsed = performance.now() - begin;
              for (const peer of links)
                if (
                  names.includes(peer.machine) &&
                  peer.start.kind === "steady" &&
                  peer.build === b.build &&
                  peer.link.kind === "connected" &&
                  !connected.has(peer.machine)
                )
                  connected.set(peer.machine, elapsed);
              if (elapsed > 90000)
                throw new Error(
                  "Peers failed: " + JSON.stringify(links).slice(-2000),
                );
              if (connected.size !== names.length) await Bun.sleep(20);
            }
          } finally {
            active = false;
            await probes;
          }
          const checked = await probes;
          if ("error" in checked) throw checked.error;
          return { times: [...connected.values()], slowest };
        };
        const linking = async () => {
          await waves.promise;
          const cold = await link(hosts.slice(0, 4));
          const firstRequests = requests;
          const warm = await link(hosts);
          done = true;
          return { cold, warm, firstRequests };
        };
        const [load, { cold, warm, firstRequests }] = await Promise.all([
          agents,
          linking(),
        ]);
        if (firstRequests !== 1 || requests !== 1)
          throw new Error(
            "Expected exactly one archive request, got " + requests,
          );
        const placed = `/home/bench/.local/lib/dev.tend/${b.build}/placed`;
        for (const id of containers)
          if ((await docker("exec", id, "cat", placed)) !== archive.sha256)
            throw new Error("Peer digest mismatch");
        child.kill("SIGTERM");
        if ((await child.exited) !== 0) throw new Error("Home exit failed");
        return {
          variant,
          agents: count,
          peers: 4,
          bytes: archive.bytes,
          firstRequests,
          warmRequests: requests - firstRequests,
          coldMs: Math.max(...cold.times),
          coldHealthMaxMs: cold.slowest,
          warmMs: Math.max(...warm.times),
          warmHealthMaxMs: warm.slowest,
          homeRssMiB: peakRss,
          turns: load.waves * count,
          perSecond: load.perSecond,
          p95Ms: load.p95Ms,
        };
      } finally {
        if (child.exitCode === null) child.kill("SIGTERM");
        await child.exited;
        clearTimeout(deadline);
      }
    } finally {
      server.stop(true);
    }
  } finally {
    try {
      await Promise.all(containers.map((id) => docker("stop", "-t", "1", id)));
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  }
};

const run = async () => {
  const rounds = Number(process.argv[2] ?? 3);
  const count = Number(process.argv[3] ?? 100);
  if (process.platform !== "darwin" || process.arch !== "arm64")
    throw new Error(
      "This fixture needs an Apple Silicon Mac and Linux ARM64 Docker",
    );
  if (![rounds, count].every((n) => Number.isSafeInteger(n) && n > 0))
    throw new Error("Expected positive rounds and agent count");
  const linuxBun = process.env.TEND_BENCH_LINUX_BUN;
  if (linuxBun && !(await stat(linuxBun)).isFile())
    throw new Error("Expected path to the Linux ARM64 Bun executable");
  const root = await realpath(await mkdtemp("/tmp/t-cross-build-"));
  const linux = root + "/linux";
  try {
    await docker(
      "build",
      "--platform",
      "linux/arm64",
      "-t",
      image,
      resolve(repo, "tooling/bench"),
    );
    try {
      const b = await build(root);
      await cp(b.installed + "/code", linux + "/code", { recursive: true });
      const builder = [
        "run",
        "--rm",
        "--platform",
        "linux/arm64",
        "--network",
        "none",
        "-v",
        repo + ":/repo:ro",
        "-v",
        linux + ":/bench",
        "-w",
        "/repo",
        ...(linuxBun
          ? ["-v", (await realpath(linuxBun)) + ":/usr/local/bin/bun:ro", image]
          : ["oven/bun:" + Bun.version]),
        "bun",
      ];
      if ((await docker(...builder, "--version")) !== Bun.version)
        throw new Error("Linux and macOS Bun versions differ");
      const commit = await command(["git", "rev-parse", "HEAD"]);
      console.log(
        await docker(
          ...builder,
          "tooling/bench-linux.ts",
          "/bench",
          b.build,
          commit,
        ),
      );
      Bun.gc(true);
      for (let round = 0; round < rounds; round++) {
        for (let i = 0; i < variants.length; i++) {
          const variant = variants[(round + i) % variants.length]!;
          const result = await crossTrial(b, linux, variant, count);
          console.log(
            JSON.stringify({ round: round + 1, build: b.build, ...result }),
          );
        }
      }
    } finally {
      await docker("image", "remove", image);
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
};
if (import.meta.main) await run();
