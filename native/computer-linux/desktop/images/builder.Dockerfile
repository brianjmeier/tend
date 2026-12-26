# Builds the helper on the oldest Linux Tend ships for, as a release does. For tests only.
FROM ubuntu:22.04@sha256:f8094bc50f643efc04935a4bc01e4050c7e117cfaefc6653c8215aa876f7762f
ARG TARGETARCH
ENV DEBIAN_FRONTEND=noninteractive RUSTUP_HOME=/opt/rust CARGO_HOME=/opt/cargo PATH=/opt/cargo/bin:/usr/bin:/bin
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl build-essential pkg-config libgtk-3-dev xvfb xauth \
 && rm -rf /var/lib/apt/lists/*
RUN set -eu; case "$TARGETARCH" in \
    arm64) host=aarch64; sum=62688ed6e38d7331725d3d7d6029811188350be85d74f07f6edf22929a8a9125 ;; \
    amd64) host=x86_64; sum=dd881cd289f588cae10e098b675fe77e2dc66cba7246a2ef2381f33a0f363c13 ;; \
  esac; \
  curl -fsSL --retry 5 -o /tmp/rustup-init "https://static.rust-lang.org/rustup/dist/$host-unknown-linux-gnu/rustup-init"; \
  echo "$sum  /tmp/rustup-init" | sha256sum -c -; chmod +x /tmp/rustup-init; \
  /tmp/rustup-init -y --profile minimal -c clippy --default-toolchain 1.99.1 --no-modify-path; rm /tmp/rustup-init
