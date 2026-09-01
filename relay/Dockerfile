FROM oven/bun:1.3
WORKDIR /relay
COPY package.json bounded-body.ts frames.ts home-fence.ts machine-fence.ts machine-fence-sqlite.ts ownership-fence.ts ownership-fence-sqlite.ts rate-window.ts relay-core.ts relay.ts relay-program.ts relay-entry.ts ./
ENV PORT=8080
EXPOSE 8080
CMD ["bun", "run", "relay-entry.ts"]
