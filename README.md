# Tend

<img align="right" width="116" src="apps/app/src/spawn/tendy-peek.webp" alt="Tendy">

Tend gives each coding agent a board where you can see its work and answer
its questions. It runs your agents on Claude Code, Pi or OpenCode.

[Website](https://tend.brianmeier.dev) · [Docs](https://tend.brianmeier.dev/docs/) · [Interactive demo](https://tend.brianmeier.dev/scenes/index.html#decide)

Tend runs on Apple silicon Macs and Linux. It is in alpha, so expect rough
edges and changes between builds. Adopt it at your own risk.

## Install

You also need Claude Code, Pi or OpenCode on the same computer.

### Mac

For Apple silicon, macOS 14 or later.

1. Download `Tend-<version>-macos-arm64.app.tar.gz` from the
   [latest release](https://github.com/brianjmeier/tend/releases/latest) and unpack it.
2. Move **Tend** to Applications and open it.

Tend updates itself.

### NixOS

Use the flake. The Linux download below does not run on a standard NixOS
system. To try Tend without installing it:

```sh
nix --extra-experimental-features "nix-command flakes" run github:brianjmeier/tend
```

To install it, add Tend to your system's `flake.nix`:

```nix
{
  inputs = {
    nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";
    tend.url = "github:brianjmeier/tend";
  };

  outputs = { nixpkgs, tend, ... }: {
    nixosConfigurations.my-computer = nixpkgs.lib.nixosSystem {
      modules = [
        ./configuration.nix
        ({ pkgs, ... }: {
          environment.systemPackages = [
            tend.packages.${pkgs.stdenv.hostPlatform.system}.default
          ];
        })
      ];
    };
  };
}
```

Write your computer's hostname instead of `my-computer`. Rebuild with
`sudo nixos-rebuild switch --flake /etc/nixos`, then open **Tend** from your
app menu or run `tend`.

To update, run this, then rebuild and open Tend again:

```sh
sudo nix --extra-experimental-features "nix-command flakes" flake update tend --flake /etc/nixos
```

Opening the newer copy restarts its daemon, so let running work finish first.

The flake has no Mac package. On a Mac with Nix, use the Mac download above.

### Other Linux

For x64 and arm64, with systemd.

1. Install WebKitGTK 4.1 and the OpenSSH client:

   | Distribution                              | Command                                               |
   | ----------------------------------------- | ----------------------------------------------------- |
   | Ubuntu 22.04 or later, Debian 12 or later | `sudo apt install libwebkit2gtk-4.1-0 openssh-client` |
   | Fedora 43 or later                        | `sudo dnf install webkit2gtk4.1 openssh-clients`      |
   | Arch                                      | `sudo pacman -S webkit2gtk-4.1 openssh`               |

2. Download `Tend-<version>-linux-x64.tar.gz` or `linux-arm64` from the
   [latest release](https://github.com/brianjmeier/tend/releases/latest).
3. Unpack it straight into your home folder, then run `Tend/bin/tend-window`.

Tend runs from that folder and updates itself there. It cannot update itself
when the `Tend` folder or the folder holding it belongs to another user or the
system, such as `/opt`, or when its group or other users can write to either.
A folder you make yourself is often group-writable, so run `chmod go-w` on it
before you unpack Tend there.

Next, see [First run](https://tend.brianmeier.dev/docs/install.html#first-run).
To run Tend from source, see [Contributing](#contributing).

## Contributing

### Run your copy

You need [Bun](https://bun.sh) 1.5 or newer and Git. To give Tend something
to run, have Claude Code, Pi or OpenCode installed too.

```sh
git clone https://github.com/brianjmeier/tend.git
cd tend
bun install --frozen-lockfile
bun run dev
```

Open <http://127.0.0.1:5299>. Edits to the page show at once. An edit to
the daemon starts the daemon again and leaves the page open.

This copy keeps its own data and never touches a Tend you have installed.
It has no desktop window, so window features such as updates are missing.

### Check and send a change

1. Fork the repository on GitHub and make a branch.
2. Make the change, with a test beside it. `bun test <file>` runs one test file.
3. Run the checks and the tests your change affects:

   ```sh
   bun run verify --changed main
   ```

4. Open a pull request. Say what was wrong, how to see it and what happens now.

CI runs everything else.

### Try it as the real app

You only need this for a change to the desktop window or the installer.

```sh
bun run install:local
```

**This replaces the Tend installed on your computer** and keeps its data.
Quit Tend first. Uncommitted changes are included. If your computer is
missing something, such as Rust, it lists everything at once with the
commands to run. `bun run install:local remove` takes the app away again and
keeps the data.

To build the app without installing it, run `bun run build --dirty`. It
prints where the app is.

### Find your way around

- [The daemon](apps/daemon) holds state and runs the tools.
- [The page](apps/app) draws the boards in a [Tauri window](native/shell).
- [The SDK](packages/tend) defines roles and toolkits, with
  [examples](tests/own/README.md).
- [The relay](apps/relay/README.md) connects phones and daemons.
- [Maintaining Tend](docs/maintaining.md) covers every test suite, benchmarks,
  CI and releases.

## License

Tend is distributed under the [MIT license](LICENSE). The bundled Caveat
and Geist fonts are covered by the [SIL Open Font License](apps/app/public/font-licenses.txt).
