import { describe, expect, test } from "bun:test";
import { config, createMiddleware } from "./middleware.js";

const PASSWORD = "test-password-that-never-leaves-the-test";

function request(path = "/", init = {}) {
  return new Request(`https://tend.example${path}`, init);
}

describe("Tend WIP gate", () => {
  test("uses Edge pass-through semantics for the static landing page", () => {
    expect(config.runtime).toBe("edge");
  });

  test("shows the private-preview screen without exposing the password", async () => {
    const middleware = createMiddleware({ password: PASSWORD });

    const response = await middleware(request());
    const html = await response.text();

    expect(response.status).toBe(401);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.get("referrer-policy")).toBe("same-origin");
    expect(response.headers.get("x-robots-tag")).toContain("noindex");
    expect(html).toContain("Tend is still growing");
    expect(html).toContain('type="password"');
    expect(html).not.toContain(PASSWORD);
  });

  test("keeps the preview locked when the password is wrong", async () => {
    const middleware = createMiddleware({ password: PASSWORD });

    const response = await middleware(
      request("/unlock", {
        method: "POST",
        headers: {
          "content-type": "application/x-www-form-urlencoded",
          origin: "https://tend.example",
        },
        body: new URLSearchParams({ password: "wrong-password" }),
      }),
    );
    const html = await response.text();

    expect(response.status).toBe(401);
    expect(response.headers.get("set-cookie")).toBeNull();
    expect(html).toContain("That password did not open the gate.");
    expect(html).not.toContain("wrong-password");
  });

  test("unlocks the landing page with a signed server-only session cookie", async () => {
    const middleware = createMiddleware({ password: PASSWORD });

    const unlockResponse = await middleware(
      request("/unlock", {
        method: "POST",
        headers: {
          "content-type": "application/x-www-form-urlencoded",
          origin: "https://tend.example",
        },
        body: new URLSearchParams({ password: PASSWORD }),
      }),
    );
    const setCookie = unlockResponse.headers.get("set-cookie");

    expect(unlockResponse.status).toBe(303);
    expect(unlockResponse.headers.get("location")).toBe("https://tend.example/");
    expect(setCookie).toContain("tend_wip_access=");
    expect(setCookie).toContain("HttpOnly");
    expect(setCookie).toContain("Secure");
    expect(setCookie).toContain("SameSite=Lax");
    expect(setCookie).not.toContain(PASSWORD);

    const cookie = setCookie.split(";", 1)[0];
    const pageResponse = await middleware(
      request("/", { headers: { cookie } }),
    );

    expect(pageResponse).toBeUndefined();
  });

  test("fails closed when the server password is not configured", async () => {
    const middleware = createMiddleware({ password: "" });

    const response = await middleware(request());
    const html = await response.text();

    expect(response.status).toBe(503);
    expect(html).toContain("Preview access is temporarily unavailable.");
    expect(html).not.toContain("<form");
  });

  test("rejects forged cookies on the direct index URL", async () => {
    const middleware = createMiddleware({ password: PASSWORD });

    const response = await middleware(
      request("/index.html", {
        headers: { cookie: "__Host-tend_wip_access=forged" },
      }),
    );

    expect(response.status).toBe(401);
    expect(await response.text()).toContain("Tend is still growing");
  });

  test("rejects a signed session after its seven-day server expiry", async () => {
    let currentTime = 1_800_000_000_000;
    const middleware = createMiddleware({
      password: PASSWORD,
      now: () => currentTime,
    });

    const unlockResponse = await middleware(
      request("/unlock", {
        method: "POST",
        body: new URLSearchParams({ password: PASSWORD }),
      }),
    );
    const cookie = unlockResponse.headers.get("set-cookie").split(";", 1)[0];

    currentTime += 7 * 24 * 60 * 60 * 1000 + 1;
    const expiredResponse = await middleware(
      request("/", { headers: { cookie } }),
    );

    expect(expiredResponse.status).toBe(401);
  });

  test("rejects a cross-origin unlock submission", async () => {
    const middleware = createMiddleware({ password: PASSWORD });

    const response = await middleware(
      request("/unlock", {
        method: "POST",
        headers: { origin: "https://malicious.example" },
        body: new URLSearchParams({ password: PASSWORD }),
      }),
    );

    expect(response.status).toBe(401);
    expect(response.headers.get("set-cookie")).toBeNull();
  });
});
