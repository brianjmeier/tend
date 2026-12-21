FROM oven/bun:1.5.0 AS build
WORKDIR /tend
COPY apps/relay/src ./apps/relay/src
COPY packages/protocol/src ./packages/protocol/src
COPY packages/world/src ./packages/world/src
RUN bun compile --no-script apps/relay/src/main.ts --outfile /tend/tend-relay

FROM debian:bookworm-slim
COPY --from=build /tend/tend-relay /usr/local/bin/tend-relay
ENV PORT=8080
EXPOSE 8080
USER 1000:1000
ENTRYPOINT ["/bin/sh", "-c", "exec tend-relay --host 0.0.0.0 --port \"$PORT\" \"$@\"", "tend-relay"]
