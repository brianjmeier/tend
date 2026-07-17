import { renderWipPage } from "./wip-page.js";

const COOKIE_NAME = "__Host-tend_wip_access";
const COOKIE_TTL_SECONDS = 60 * 60 * 24 * 7;
const COOKIE_TTL_MILLISECONDS = COOKIE_TTL_SECONDS * 1000;
const MAX_PASSWORD_LENGTH = 512;
const SESSION_MESSAGE = "tend-wip-access-v1";
const encoder = new TextEncoder();

const WIP_HEADERS = {
  "cache-control": "private, no-store",
  "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
  "content-type": "text/html; charset=utf-8",
  "permissions-policy": "camera=(), geolocation=(), microphone=()",
  "referrer-policy": "no-referrer",
  "strict-transport-security": "max-age=31536000; includeSubDomains",
  "x-content-type-options": "nosniff",
  "x-frame-options": "DENY",
  "x-robots-tag": "noindex, nofollow, noarchive",
};

export const config = {
  matcher: "/:path*",
  runtime: "nodejs",
};

function toBase64Url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary)
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
}

async function digest(value) {
  return new Uint8Array(
    await crypto.subtle.digest("SHA-256", encoder.encode(value)),
  );
}

async function matches(left, right) {
  const [leftDigest, rightDigest] = await Promise.all([
    digest(left),
    digest(right),
  ]);
  let difference = 0;
  for (let index = 0; index < leftDigest.length; index += 1) {
    difference |= leftDigest[index] ^ rightDigest[index];
  }
  return difference === 0;
}

async function createSessionSignature(password, expiresAt) {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(password),
    { hash: "SHA-256", name: "HMAC" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    encoder.encode(`${SESSION_MESSAGE}:${expiresAt}`),
  );
  return toBase64Url(new Uint8Array(signature));
}

async function createSessionToken(password, expiresAt) {
  const signature = await createSessionSignature(password, expiresAt);
  return `${expiresAt}.${signature}`;
}

async function isValidSessionToken(token, password, currentTime) {
  const [expiresAtText, presentedSignature, ...excess] = token.split(".");
  if (excess.length > 0 || !/^\d{13}$/.test(expiresAtText)) return false;

  const expiresAt = Number(expiresAtText);
  if (!Number.isSafeInteger(expiresAt) || expiresAt <= currentTime) return false;

  const expectedSignature = await createSessionSignature(password, expiresAt);
  return matches(presentedSignature, expectedSignature);
}

function readCookie(request) {
  const cookies = request.headers.get("cookie")?.split(";") ?? [];
  const prefix = `${COOKIE_NAME}=`;
  return cookies
    .map((cookie) => cookie.trim())
    .find((cookie) => cookie.startsWith(prefix))
    ?.slice(prefix.length);
}

function wipResponse({
  invalidPassword = false,
  status = 401,
  unavailable = false,
} = {}) {
  return new Response(renderWipPage({ invalidPassword, unavailable }), {
    status,
    headers: WIP_HEADERS,
  });
}

export function createMiddleware({ password, now = Date.now }) {
  return async function middleware(request) {
    if (!password) return wipResponse({ status: 503, unavailable: true });

    const url = new URL(request.url);
    const presentedCookie = readCookie(request);
    if (
      presentedCookie &&
      (await isValidSessionToken(presentedCookie, password, now()))
    ) {
      return undefined;
    }

    if (url.pathname !== "/unlock" || request.method !== "POST") {
      return wipResponse();
    }

    const origin = request.headers.get("origin");
    if (origin && origin !== url.origin) {
      return wipResponse({ invalidPassword: true });
    }

    let submittedPassword = "";
    try {
      const form = await request.formData();
      const value = form.get("password");
      submittedPassword = typeof value === "string" ? value : "";
    } catch {
      return wipResponse({ invalidPassword: true });
    }

    if (
      submittedPassword.length > MAX_PASSWORD_LENGTH ||
      !(await matches(submittedPassword, password))
    ) {
      return wipResponse({ invalidPassword: true });
    }

    const expiresAt = now() + COOKIE_TTL_MILLISECONDS;
    const sessionToken = await createSessionToken(password, expiresAt);
    return new Response(null, {
      status: 303,
      headers: {
        "cache-control": "private, no-store",
        location: new URL("/", request.url).toString(),
        "set-cookie": `${COOKIE_NAME}=${sessionToken}; Path=/; Max-Age=${COOKIE_TTL_SECONDS}; HttpOnly; Secure; SameSite=Lax`,
      },
    });
  };
}

export default createMiddleware({ password: process.env.TEND_WIP_PASSWORD });
