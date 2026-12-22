/** The Dockerfile of each distro the Linux desktop is tested in. The images are pinned in runtime-images.json. */

const OFFICIAL = "public.ecr.aws/docker/library";

const apt = `apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install --yes --no-install-recommends ca-certificates openssh-client git dbus python3 xvfb xauth libwebkit2gtk-4.1-0 libayatana-appindicator3-1 librsvg2-common glib-networking fonts-dejavu-core && rm -rf /var/lib/apt/lists/*`;
const dnf = `dnf install --assumeyes --setopt=install_weak_deps=False openssh-clients git-core python3 dbus-daemon xorg-x11-server-Xvfb xorg-x11-xauth util-linux webkit2gtk4.1 gtk3 libayatana-appindicator-gtk3 librsvg2 glib-networking dejavu-sans-fonts && dnf clean all`;
const pacman = `pacman -Syu --needed --noconfirm ca-certificates openssh git dbus python xorg-server-xvfb xorg-xauth webkit2gtk-4.1 gtk3 libayatana-appindicator librsvg glib-networking ttf-dejavu && pacman -Scc --noconfirm`;

const DISTROS: Readonly<Record<string, readonly [string, string]>> = {
  "ubuntu-22.04": ["ubuntu:22.04", apt],
  "ubuntu-24.04": ["ubuntu:24.04", apt],
  "ubuntu-26.04": ["ubuntu:26.04", apt],
  "debian-12": ["debian:12", apt],
  "debian-13": ["debian:13", apt],
  "fedora-43": ["fedora:43", dnf],
  arch: ["archlinux:base", pacman],
};

export const dockerfileFor = (distro: string): string | null => {
  const known = Object.hasOwn(DISTROS, distro) ? DISTROS[distro]! : null;
  return known && `FROM ${OFFICIAL}/${known[0]}\nRUN ${known[1]}\n`;
};

/** What the pinned images were built from. It moves with any Dockerfile here, and with nothing else. */
export const builtFrom = (): string => {
  const hash = new Bun.CryptoHasher("sha256");
  for (const distro of Object.keys(DISTROS).sort())
    hash.update(`${distro}\n${dockerfileFor(distro)}`);
  return hash.digest("hex");
};

if (import.meta.main) {
  const [asked = "", ...rest] = process.argv.slice(2);
  const answer =
    rest.length > 0
      ? null
      : asked === "built-from"
        ? `${builtFrom()}\n`
        : dockerfileFor(asked);
  if (answer === null) {
    console.error(
      `runtime-image refused: usage: bun tooling/release/runtime-image.ts ${Object.keys(DISTROS).join("|")}|built-from`,
    );
    process.exit(2);
  }
  process.stdout.write(answer);
}
