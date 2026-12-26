# The driver, Bun and an Electron app, which every test desktop shares. For tests only.
FROM debian:trixie-slim@sha256:faa19aad47c2bab02ff384beff2e98af8a452d6a089015a639b502e123d48979
ARG TARGETARCH
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl unzip && rm -rf /var/lib/apt/lists/*
COPY images/fetch.sh /setup/
RUN bash /setup/fetch.sh "$TARGETARCH"
