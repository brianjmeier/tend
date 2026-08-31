FROM oven/bun:1.3
WORKDIR /relay
COPY package.json frames.ts relay-core.ts relay.ts relay-entry.ts ./
ENV PORT=8080
EXPOSE 8080
CMD ["bun", "run", "relay-entry.ts"]
