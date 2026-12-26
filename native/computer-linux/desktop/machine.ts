import { mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { $ } from "bun";
import { triesEach } from "./combinations";

/**
 * Tries computer use on a whole computer: a virtual machine started from the distribution's own disk image, with its kernel,
 * systemd, logind, polkit, display manager and packages, where somebody signs in at the login screen.
 * It is still no hardware of its own. Needs KVM, qemu and genisoimage, so GitHub's x64 machines run it.
 *
 *   run.sh helper && machine.ts debian-xfce TIMES
 *   run.sh helper && machine.ts debian-xfce 1 letters 10     only one group of the promises, as promises.ts names them
 */

type Machine = {
  readonly image: string;
  readonly sum: readonly ["sha256" | "sha512", string];
  /** Who the image lets in at first. */
  readonly admin: string;
  readonly expects: readonly ["supported"] | readonly ["refused", string];
  /** When the login screen is ready and how to reach the password field. */
  readonly signsIn: {
    readonly once: string;
    readonly afterName: "tab" | "return";
  };
};

const PASSWORD = "marigold";
const MACHINES: Readonly<Record<string, Machine>> = {
  "debian-xfce": {
    image:
      "https://cloud.debian.org/images/cloud/trixie/20261217-2695/debian-13-generic-amd64-20261217-2695.qcow2",
    sum: [
      "sha512",
      "9f1a8c1fbca490070086a4c815400a9e6da6815aabe14cc855f295177feb51b4d24eb88beeafcd8979231f7b0571b03cea264aa4a1c4eb8e18fcbcf8fb953c96",
    ],
    admin: "debian",
    expects: ["supported"],
    // Debian's login screen hides who has an account.
    signsIn: {
      once: "pgrep -f [l]ightdm-gtk-greeter",
      afterName: "return",
    },
  },
  "ubuntu-openbox": {
    image:
      "https://cloud-images.ubuntu.com/releases/noble/release-20261213/ubuntu-24.04-server-cloudimg-amd64.img",
    sum: [
      "sha256",
      "ce8aacfc51dca2628edf87901336f21d0443bb9961d8523e727f33d76c2c77e2",
    ],
    admin: "ubuntu",
    expects: ["supported"],
    // SDDM's Maya theme starts on an empty username and uses Tab to
    // reach the password on the same form, even with a last user on disk.
    signsIn: { once: "pgrep -f [s]ddm-greeter", afterName: "tab" },
  },
  "arch-hyprland": {
    image:
      "https://geo.mirror.pkgbuild.com/images/v20261215.640028/Arch-Linux-x86_64-cloudimg-20261215.640028.qcow2",
    sum: [
      "sha256",
      "3de1de012f79d1a1f7b06be245563f37074f02502361016419e3dcb35e64cb29",
    ],
    admin: "arch",
    expects: ["refused", "runs on Wayland"],
    signsIn: {
      once: "systemctl is-active getty@tty1",
      afterName: "return",
    },
  },
};

const [name = "", count = "1", ...only] = process.argv.slice(2);
const times = triesEach(count);
const machine = MACHINES[name];
if (machine === undefined) throw new Error(`No machine is called ${name}.`);

const HERE = import.meta.dir;
const KEPT = resolve(HERE, "../../../.cache/computer-linux");
const work = join(KEPT, "machines", name);
const found = join(KEPT, `machine-${name}-amd64`);
rmSync(work, { recursive: true, force: true });
mkdirSync(work, { recursive: true });
mkdirSync(found, { recursive: true });

const began = performance.now();
const say = (line: string): void =>
  console.log(`[${Math.round((performance.now() - began) / 1000)} s] ${line}`);

const disk = join(work, "disk.qcow2");
say(`Fetching ${machine.image}`);
await $`curl -fsSL --retry 5 -o ${disk} ${machine.image}`;
const [kind, sum] = machine.sum;
const got = new Bun.CryptoHasher(kind);
for await (const piece of Bun.file(disk).stream()) got.update(piece);
if (got.digest("hex") !== sum)
  throw new Error("The disk image is another one.");
await $`qemu-img resize -q ${disk} 24G`;

const key = join(work, "key");
await $`ssh-keygen -q -t ed25519 -N "" -C test -f ${key}`;
writeFileSync(
  join(work, "meta-data"),
  `instance-id: ${name}\nlocal-hostname: desk\n`,
);
writeFileSync(
  join(work, "user-data"),
  `#cloud-config\nssh_authorized_keys: ["${(await Bun.file(`${key}.pub`).text()).trim()}"]\n`,
);
await $`genisoimage -quiet -output ${join(work, "seed.iso")} -volid cidata -joliet -rock ${join(work, "user-data")} ${join(work, "meta-data")}`;

const monitor = join(work, "monitor");
const qemu = Bun.spawn(
  [
    // Without the old mouse and keyboard ports, or QEMU takes that mouse for the person's.
    ...[
      "qemu-system-x86_64",
      "-machine",
      "q35,accel=kvm,i8042=off",
      "-cpu",
      "host",
    ],
    ...[
      "-smp",
      "4",
      "-m",
      "6G",
      "-display",
      "none",
      "-vnc",
      "127.0.0.1:1,display=card,head=0",
    ],
    // Its second screen, which is plugged in once somebody looks at it.
    ...["-vnc", "127.0.0.1:2,display=card,head=1"],
    ...["-drive", `file=${disk},if=virtio,format=qcow2,cache=unsafe`],
    ...[
      "-drive",
      `file=${join(work, "seed.iso")},if=virtio,format=raw,readonly=on`,
    ],
    ...["-nic", "user,model=virtio-net-pci,hostfwd=tcp:127.0.0.1:2222-:22"],
    ...[
      "-vga",
      "none",
      "-device",
      "virtio-vga,id=card,max_outputs=2,xres=1280,yres=800",
    ],
    ...["-device", "qemu-xhci", "-device", "usb-kbd", "-device", "usb-tablet"],
    ...["-monitor", `unix:${monitor},server=on,wait=off`],
    ...["-serial", `file:${join(found, "console.log")}`],
  ],
  { stdout: "inherit", stderr: "inherit" },
);
process.on("exit", () => qemu.kill(9));

const SSH = [
  ...["-i", key, "-o", "StrictHostKeyChecking=no", "-o", "LogLevel=ERROR"],
  ...["-o", "UserKnownHostsFile=/dev/null", "-o", "ConnectTimeout=5"],
  // A machine that starts anew says no goodbye.
  ...["-o", "ServerAliveInterval=5", "-o", "ServerAliveCountMax=4"],
];
const to = `${machine.admin}@127.0.0.1`;
/** One word for the shell on the other side of ssh. */
const quoted = (words: string): string => `'${words.replaceAll("'", `'\\''`)}'`;
/** Runs a command in the machine as its administrator, and gives what it said. */
const root = async (command: string): Promise<string> => {
  const ran = await $`ssh ${SSH} -p 2222 ${to} sudo bash -c ${quoted(command)}`
    .nothrow()
    .quiet();
  if (ran.exitCode !== 0)
    throw new Error(`${command}: ${ran.stderr.toString().trim().slice(-800)}`);
  return ran.stdout.toString().trim();
};
const until = async (
  what: string,
  seconds: number,
  is: () => Promise<unknown>,
): Promise<void> => {
  const end = performance.now() + seconds * 1000;
  let why = "";
  while (performance.now() < end) {
    if (qemu.exitCode !== null) throw new Error("The machine is gone.");
    const held = await is().catch((error: unknown) => {
      why = String(error);
      return false;
    });
    if (held !== false) return say(what);
    await Bun.sleep(1000);
  }
  await picture("stuck");
  throw new Error(`Not after ${seconds} s: ${what} ${why}`);
};
/** What the machine's own screen shows, taken from outside it. */
const picture = async (as: string): Promise<void> => {
  const shot = join(work, "shot.ppm");
  await $`echo ${`screendump ${shot}`} | socat - ${`unix-connect:${monitor}`}`
    .quiet()
    .nothrow();
  await Bun.sleep(500);
  await $`convert ${shot} ${join(found, `${as}.png`)}`.quiet().nothrow();
};
const hand = (...words: readonly string[]) =>
  $`python3 ${join(HERE, "hand.py")} ${words}`;

await until("The machine answers.", 240, () =>
  root("cloud-init status --wait || true"),
);
await root("mkdir -p /setup /opt/tend && chmod 777 /setup /opt/tend");
await $`bun build ${join(HERE, "promises.ts")} ${join(HERE, "pointer.ts")} ${join(HERE, "screens.ts")} --target bun --outdir ${join(work, "bundle")}`.quiet();
await $`scp -q ${SSH} -P 2222 -r ${["images", "probe", ...readdirSync(HERE).filter((file) => /\.(sh|py)$/.test(file))].map((file) => join(HERE, file))} ${join(work, "bundle")} ${to}:/setup/`;
await $`scp -q ${SSH} -P 2222 -r ${join(KEPT, "built-amd64", "bin")} ${join(KEPT, "built-amd64", "share")} ${to}:/opt/tend/`;
await root(
  `timeout 900 bash /setup/machine.sh ${name} </dev/null >/var/log/machine.log 2>&1`,
).catch(async (error: unknown) => {
  console.error(await root("tail -n 40 /var/log/machine.log"));
  throw error;
});
say("Its desktop is installed.");
const boot = await root("cat /proc/sys/kernel/random/boot_id");
await root("systemctl reboot").catch(() => "");
await until("It started again by itself.", 180, async () => {
  if ((await root("cat /proc/sys/kernel/random/boot_id")) === boot)
    return false;
  return true;
});
await until("Its login screen waits.", 120, () => root(machine.signsIn.once));
await Bun.sleep(8000);
await picture("login");
const afterName = machine.signsIn.afterName === "tab" ? "0xff09" : "0xff0d";
await hand("type", "person", "key", afterName);
await Bun.sleep(2500);
await hand("type", PASSWORD, "key", "0xff0d");
await Bun.sleep(2500);
await until("The person is signed in, and their desktop is up.", 90, () =>
  root("test -s /tmp/desktop.env"),
);
await Bun.sleep(8000);
await picture("desktop");
const about = await root(
  [
    ". /etc/os-release; echo $PRETTY_NAME, kernel $(uname -r), $(systemd-detect-virt)",
    "echo system: $(systemctl is-system-running), polkit: $(systemctl is-active polkit), display manager: $(systemctl show -P Id display-manager.service) $(systemctl is-active display-manager)",
    "for one in $(loginctl list-sessions --no-legend | awk '{print $1}'); do loginctl show-session $one -p Name -p Type -p Class -p Seat -p Service -p State | tr '\\n' ' '; echo; done",
    "echo; sudo -u person env $(grep -E '^(DISPLAY|XAUTHORITY)=' /tmp/desktop.env | tr '\\n' ' ') xinput list --name-only 2>&1 | tr '\\n' ';'; echo",
    "grep -E '^(XDG_SESSION_TYPE|XDG_CURRENT_DESKTOP|DISPLAY|WAYLAND_DISPLAY)=' /tmp/desktop.env | tr '\\n' ' '",
  ].join("; "),
);
console.log(about);
writeFileSync(join(found, "about.txt"), `${about}\n`);

let nth = 1;
const inDesktop = (command: string) =>
  $`ssh ${SSH} -p 2222 ${to} sudo -u person env HOME=/home/person NTH=${nth} HAND_AT=10.0.2.2:5901 ${`"HAND_MOUSE=QEMU QEMU USB Tablet"`} /desk/in.sh ${command.split(" ")}`.nothrow();
const [ends] = machine.expects;
/** What a supported one is held to, as combinations.ts names it. */
const list = process.env.LIST === "short" ? "short" : "whole";
let missed = 0;
/** Opens the probe apps anew and runs a script beside them, and keeps what it found in a folder of that name. */
const runs = async (
  as: string,
  apps: string,
  script: string,
): Promise<void> => {
  await root(
    "pkill -u person -f 'probe-|xterm' || true; sleep 1; rm -rf /tmp/log/* /tmp/copy /tmp/electron",
  );
  await inDesktop(`/desk/probes.sh ${apps}`);
  await Bun.sleep(8000);
  const ran = await inDesktop(
    `timeout 7200 /opt/tend/bin/tend-daemon /desk/bundle/${script}`,
  ).quiet();
  const said = `${ran.stdout}${ran.stderr}`;
  say(`${as}: ${said.trimEnd().split("\n").at(-1)}`);
  const folder = join(found, as);
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, "said.txt"), said);
  await $`scp -q ${SSH} -P 2222 -r ${to}:/tmp/log/. ${folder}`.nothrow();
  await picture(`after-${as}`);
  if (ran.exitCode === 0) return;
  missed += 1;
  const lines = said.split("\n");
  console.log(lines.filter((line) => !line.startsWith("kept")).join("\n"));
};
if (only.length > 0)
  await runs("alone", "gtk", `promises.js ${only.join(" ")}`);
for (; only.length === 0 && nth <= times; nth += 1)
  await runs(
    String(nth),
    "gtk",
    `promises.js ${ends === "supported" ? list : machine.expects.join(" ")}`,
  );
/** Two screens side by side, as a person sets them. X11 can scale one of them only by showing more on it. */
for (const how of ends === "supported" && list === "whole" && only.length === 0
  ? ["plain", "scaled"]
  : []) {
  await $`python3 ${join(HERE, "hand.py")} screens 1024x768`.env({
    ...process.env,
    HAND_AT: "127.0.0.1:5902",
  });
  await Bun.sleep(3000);
  await inDesktop(
    `xrandr --output Virtual-1 --auto --pos 0x0 --output Virtual-2 --auto --right-of Virtual-1 --scale ${how === "plain" ? "1x1" : "1.5x1.5"}`,
  );
  // Xfce asks what to do with a new screen, and that is done.
  await root("sleep 2; pkill -f [x]fce4-display-settings || true");
  await runs(
    `screens-${how}`,
    "terminal gtk qt electron secret",
    `screens.js ${how}`,
  );
}
process.exit(missed === 0 ? 0 : 1);
