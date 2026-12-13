FROM oven/bun:1.4.2
WORKDIR /tend
COPY apps/relay/src ./apps/relay/src
COPY packages/protocol/src ./packages/protocol/src
COPY packages/world/src ./packages/world/src
ENV PORT=8080
EXPOSE 8080
USER bun
ENTRYPOINT ["/bin/sh", "-c", "exec bun apps/relay/src/main.ts --host 0.0.0.0 --port \"$PORT\" \"$@\"", "tend-relay"]
