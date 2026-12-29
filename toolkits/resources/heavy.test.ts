import { describe, expect, test } from "bun:test";

import { heavyIn } from "./heavy";

describe("a heavy command", () => {
  test.each([
    ["bun run build", "bun run build"],
    ["cd apps/web && bun run build 2>&1 | tail -5", "bun run build"],
    ["NODE_ENV=production npx next build", "next build"],
    ["npx --yes eslint .", "eslint ."],
    ["timeout 560 bun test test/integration", "bun test test/integration"],
    [
      "nice -n 10 bash -c 'cd x; bunx eslint . --max-warnings=0'",
      "eslint . --max-warnings=0",
    ],
    ["(cd a && turbo run lint) & wait", "turbo run lint"],
    ["./node_modules/.bin/tsc --noEmit", "tsc --noEmit"],
    ["git pull && pnpm exec playwright test", "playwright test"],
    ["true\nmake", "make"],
    ["pnpm lint", "pnpm lint"],
    ["pnpm --filter web build", "pnpm --filter web build"],
    ["pnpm -r test", "pnpm -r test"],
    ["npm --prefix web run build:prod", "npm --prefix web run build:prod"],
    ["bun --cwd web test", "bun --cwd web test"],
    ["yarn workspace web build", "yarn workspace web build"],
    ["mise exec -- bun test", "bun test"],
    ["python3 -m pytest -q", "pytest -q"],
    ["uv run pytest", "pytest"],
    ["./gradlew build", "gradlew build"],
    ["nx run web:build", "nx run web:build"],
    ["bash -c 'cd web\nbun run build'", "bun run build"],
    ["cat > a.md <<'EOF'\nbun test\nEOF\nbun run lint", "bun run lint"],
    ['make -j"$(nproc)"', "make -j$(nproc)"],
    ["npm run -w web build", "npm run -w web build"],
    ["npm t", "npm t"],
    ["npm --prefix web t", "npm --prefix web t"],
    ["npm --prefix run t", "npm --prefix run t"],
    ["npm t -- run", "npm t -- run"],
    ["cargo nextest run", "cargo nextest run"],
    ["cargo nextest list", "cargo nextest list"],
    ["cargo nextest run -- --help", "cargo nextest run -- --help"],
    ["cargo test -v", "cargo test -v"],
    ["go test ./... -args --version", "go test ./... -args --version"],
    ["go test -args --help", "go test -args --help"],
    ["go test --version", "go test --version"],
    ["go test -v", "go test -v"],
    ["make build -- --version", "make build -- --version"],
    ["npm t -- --version", "npm t -- --version"],
    ["mvn test", "mvn test"],
    ["./mvnw package", "mvnw package"],
    ["ninja", "ninja"],
    ["ninja -C build", "ninja -C build"],
    ["make help build", "make help build"],
    ["echo $((1 << 3))\nbun test", "bun test"],
    ["# don't wait\nbun test", "bun test"],
    ["cat <<< hi\nbun test", "bun test"],
    ["bun test src/#1", "bun test src/#1"],
    ["cat <<A <<'B C'\nmake\nA\nmake\nB C\ntsc", "tsc"],
  ])("is found in %j", (line, found) => {
    expect(heavyIn(line)).toEqual([found]);
  });

  test.each([
    "echo bun run build",
    "git commit -m 'bun run build'",
    "grep -rn 'next build' .",
    "cat package.json | jq .scripts.build",
    "bun run dev",
    'git commit -m "Tidy up\n\nmake it work\nbun test passes"',
    "cat > notes.md <<EOF\nbun test passes\nEOF",
    "python3 - <<-'PY'\nmake = 1\n\tPY",
    "gh pr create --body \"$(cat <<'EOF'\nbun run build\nEOF\n)\"",
    "makepkg -si",
    "make help",
    "make --help",
    "tsc --version",
    "npx tsc --version",
    "tsc -v",
    "mvn --version",
    "ninja --version",
    "cargo nextest --help",
    "pnpm check-updates",
    "npm run t",
    "cat <<\\EOF\nbun test\nEOF",
    'cat <<"END OF"\nbun test\nEND OF',
    'gh pr create --body "$(cat <<\'EOF\'\na 5" pipe\nbun run build\nEOF\n)" --draft',
    "cat <<EOF\nbun test",
    "nx serve web",
    "turbo run dev",
    "pnpm install",
    "pnpm --filter build dev",
    "npx prettier --write a.ts",
    "ls && git status",
    "npx",
    "",
  ])("is not found in %j", (line) => {
    expect(heavyIn(line)).toEqual([]);
  });

  test("is found each time a line runs one", () => {
    expect(heavyIn("bun run lint && ls && bun run build")).toEqual([
      "bun run lint",
      "bun run build",
    ]);
  });
});
