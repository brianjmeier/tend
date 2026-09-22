FROM oven/bun:1.3
# The deploy's stamp, said in every hello as `<version>+<stamp>` so a daemon
# can tell which relay answered: `--build-arg TEND_RELAY_BUILD=$(git rev-parse --short HEAD)`.
ARG TEND_RELAY_BUILD=
ENV TEND_RELAY_BUILD=$TEND_RELAY_BUILD
WORKDIR /tend
COPY apps/relay ./apps/relay
COPY packages/protocol/src ./packages/protocol/src
WORKDIR /tend/apps/relay
ENV PORT=8080
EXPOSE 8080
CMD ["bun", "run", "relay-entry.ts"]
