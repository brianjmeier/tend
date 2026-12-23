FROM node:22
RUN apt-get update && apt-get install --yes --no-install-recommends strace && rm -rf /var/lib/apt/lists/*
RUN npm install --global --no-fund --no-audit bun@1.5.0 @anthropic-ai/claude-code@2.1.354
RUN git config --system --add safe.directory '*'
