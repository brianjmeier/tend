# A deliberately unkind stand-in for the devbox (`dev-brian`).
#
# The point is NOT a clean Linux box that says yes to everything. A stand-in
# friendlier than the real host is the same mistake as a test fake that skips
# the codec: it turns unexamined ground into a green checkmark. So this image
# reproduces the devbox's hostile facts, each one learned the hard way:
#
#   * zellij lives at ~/.local/bin/zellij and is NOT on the non-interactive
#     PATH. `ssh host -- zellij` fails here exactly as it fails there; only
#     `ssh host -- sh -lc 'zellij …'` works. On 2026-07-16 this is precisely
#     what made a "zero zellij sessions" baseline claim wrong.
#   * The DEFAULT zellij namespace already holds sessions (the real box has
#     ~30), so the uninstaller's tend-namespace-only kill has something real it
#     is required to spare.
#   * ~/beehive and ~/.pi exist with files in them, next to ordinary dotfiles.
#     docs/devbox-test-plan.md §2's scope contract is law, and a contract with
#     nothing to protect proves nothing.
#   * ~/.local/bin holds other binaries the contract says never to modify.
#   * The login user is not root and has a real login shell.
#   * The login shell PRINTS on startup (`[profile] nvm loaded`). A dev box has
#     nvm/conda/direnv banners in its rc files; a silent one lets anything that
#     reads a value off a login shell's stdout appear to work. This caught two
#     bugs the day it was added — one of them in this harness.
#
# The username matches the devbox's (`brian_theoai_ai`) so $HOME has the same
# shape and nothing accidentally passes on a shorter path.

FROM debian:bookworm-slim

ARG TARGETARCH
ARG DEVBOX_USER=brian_theoai_ai
ARG DEVBOX_UID=1000
# 0.44.3, because that is the version this codebase is verified against and the
# one whose flags src/zellij.ts uses. Nothing in the repo pins it mechanically —
# it is recorded in prose in docs/local-test-findings-2026-07-25.md (F15) and in
# a comment in src-tauri/src/attachment.rs — so a stand-in that guesses gets a
# failure that reads like a Tend bug. 0.43.1 has no `--layout-string` at all,
# and every session creation fails with zellij's usage text.
ARG ZELLIJ_VERSION=v0.44.3

ENV DEBIAN_FRONTEND=noninteractive

# curl and git are here because the real box has them; procps for the
# uninstaller's pgrep/ps verification, which is load-bearing.
RUN apt-get update \
 && apt-get install -y --no-install-recommends \
      openssh-server \
      ca-certificates \
      curl \
      git \
      procps \
      less \
      tar \
 && rm -rf /var/lib/apt/lists/*

RUN useradd --create-home --uid "${DEVBOX_UID}" --shell /bin/bash "${DEVBOX_USER}" \
 && mkdir -p /run/sshd

# sshd: keys only, one user, and no user-controlled environment — so the
# non-interactive PATH stays the sparse one the hazard depends on.
RUN printf '%s\n' \
      'PasswordAuthentication no' \
      'PubkeyAuthentication yes' \
      'PermitRootLogin no' \
      'PermitUserEnvironment no' \
      "AllowUsers ${DEVBOX_USER}" \
      'AcceptEnv LANG LC_*' \
      > /etc/ssh/sshd_config.d/tend-devbox.conf

USER ${DEVBOX_USER}
WORKDIR /home/${DEVBOX_USER}

# ── zellij, in ~/.local/bin and nowhere else ──────────────────────────────────
# Never /usr/local/bin. Putting it on the default PATH would delete the exact
# hazard this image exists to reproduce.
RUN set -eu; \
    case "${TARGETARCH}" in \
      amd64) asset="zellij-x86_64-unknown-linux-musl.tar.gz" ;; \
      arm64) asset="zellij-aarch64-unknown-linux-musl.tar.gz" ;; \
      *) echo "unsupported TARGETARCH: ${TARGETARCH}" >&2; exit 1 ;; \
    esac; \
    mkdir -p "$HOME/.local/bin"; \
    printf '\n%s\n%s\n' \
      '# devbox: user binaries are on the LOGIN path only, never the' \
      'PATH="$HOME/.local/bin:$PATH"' >> "$HOME/.profile"; \
    curl -fsSL -o /tmp/zellij.tar.gz \
      "https://github.com/zellij-org/zellij/releases/download/${ZELLIJ_VERSION}/${asset}"; \
    tar -xzf /tmp/zellij.tar.gz -C /tmp; \
    mv /tmp/zellij "$HOME/.local/bin/zellij"; \
    chmod +x "$HOME/.local/bin/zellij"; \
    rm -f /tmp/zellij.tar.gz

# ── The pre-existing state the scope contract promises to spare ───────────────
# Decoys with real bytes in them: an empty directory would be removed by a bug
# and nobody would notice the difference.
RUN set -eu; \
    mkdir -p "$HOME/beehive/apps/api" "$HOME/beehive/.git" "$HOME/.pi/sessions" "$HOME/.config"; \
    echo '# Theo monorepo (decoy — must never be touched by Tend)' > "$HOME/beehive/README.md"; \
    echo 'ref: refs/heads/main' > "$HOME/beehive/.git/HEAD"; \
    echo 'export const handler = () => "decoy"' > "$HOME/beehive/apps/api/index.ts"; \
    echo '{"generation":"old","sessions":[]}' > "$HOME/.pi/state.json"; \
    echo 'old-generation tend session log' > "$HOME/.pi/sessions/2026-05-01.log"; \
    printf '%s\n' '[user]' '  name = Brian Meier' > "$HOME/.gitconfig"; \
    printf '%s\n' 'set number' 'syntax on' > "$HOME/.vimrc"; \
    printf '%s\n' '# devbox bashrc (decoy)' 'alias ll="ls -la"' >> "$HOME/.bashrc"; \
    printf '%s\n' 'echo "[profile] nvm loaded"' >> "$HOME/.profile"; \
    printf '%s\n' 'echo "[motd] welcome to the devbox"' >> "$HOME/.bashrc"

# Other binaries in ~/.local/bin the contract says are never modified.
RUN set -eu; \
    printf '%s\n' '#!/bin/sh' 'echo "old tend CLI (decoy) $*"' > "$HOME/.local/bin/tend-old"; \
    printf '%s\n' '#!/bin/sh' 'echo "pi (decoy) $*"' > "$HOME/.local/bin/pi"; \
    chmod +x "$HOME/.local/bin/tend-old" "$HOME/.local/bin/pi"

# A local git repo the test kit can clone from, so the clone step never needs
# GitHub credentials in the container. Outside $HOME on purpose: it is
# infrastructure, not devbox state, and the scope contract should not see it.
USER root
RUN set -eu; \
    mkdir -p /opt/seed/michiadas; \
    cd /opt/seed/michiadas; \
    git init -q -b main .; \
    git config user.email seed@example.invalid; \
    git config user.name "devbox seed"; \
    echo '# michiadas (container seed clone)' > README.md; \
    mkdir -p tend; \
    echo 'seed' > tend/SEED; \
    git add -A; \
    git commit -qm "seed"; \
    chmod -R a+rX /opt/seed; \
    chown -R "${DEVBOX_USER}" /opt/seed

COPY entrypoint.sh /usr/local/bin/tend-devbox-entrypoint
RUN chmod +x /usr/local/bin/tend-devbox-entrypoint

EXPOSE 22
ENTRYPOINT ["/usr/local/bin/tend-devbox-entrypoint"]
