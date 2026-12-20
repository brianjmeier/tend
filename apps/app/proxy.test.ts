import { describe, expect, test } from "bun:test";

import { answerOf, isRefused } from "../../packages/client/src/index";
import {
  bearerOf,
  CREDENTIAL,
  daemonOf,
  endsWith,
  SOCKET,
  fromThePage,
  unreached,
  type Asked,
} from "./proxy";
import { installUnder } from "../../packages/world/src/install";

describe("where the page's /v1 goes", () => {
  test("is named by variables of its own, never the TEND_SOCKET or TEND_SESSION_TOKEN the older Tend hands its agents", () => {
    expect([SOCKET, CREDENTIAL]).toEqual([
      "TEND_DEV_SOCKET",
      "TEND_DEV_CREDENTIAL",
    ]);
    expect(
      daemonOf({
        TEND_SOCKET: installUnder("/tmp/t").socket,
        TEND_SESSION_TOKEN: "/tmp/t/credentials/app",
      }).kind,
    ).toBe("refused");
  });

  test("both the socket and the credential file are named, as absolute paths", () => {
    expect(
      daemonOf({
        TEND_DEV_SOCKET: installUnder("/tmp/t").socket,
        TEND_DEV_CREDENTIAL: "/tmp/t/credentials/app",
      }),
    ).toEqual({
      kind: "ready",
      socket: installUnder("/tmp/t").socket,
      credential: "/tmp/t/credentials/app",
    });
  });

  test("with either missing it refuses and says which; it never falls back to a socket of its own", () => {
    const socketless = daemonOf({
      TEND_DEV_CREDENTIAL: "/tmp/t/credentials/app",
      HOME: "/Users/someone",
    });
    expect(socketless.kind).toBe("refused");
    expect(socketless.kind === "refused" ? socketless.why : "").toStartWith(
      "TEND_DEV_SOCKET is not set",
    );
    const credentialless = daemonOf({
      TEND_DEV_SOCKET: installUnder("/tmp/t").socket,
    });
    expect(
      credentialless.kind === "refused" ? credentialless.why : "",
    ).toStartWith("TEND_DEV_CREDENTIAL is not set");
    const neither = daemonOf({});
    expect(
      neither.kind === "refused"
        ? neither.why.split("\n").map((line) => line.split(" ")[0])
        : [],
    ).toEqual(["TEND_DEV_SOCKET", "TEND_DEV_CREDENTIAL"]);
  });

  test("a relative path is refused", () => {
    const relative = daemonOf({
      TEND_DEV_SOCKET: "daemon.sock",
      TEND_DEV_CREDENTIAL: "/tmp/t/credentials/app",
    });
    expect(relative).toEqual({
      kind: "refused",
      why: "TEND_DEV_SOCKET must be an absolute path, not daemon.sock",
    });
  });

  test("the credential file's text rides as a bearer, without its line end", () => {
    expect(bearerOf("abc123\n")).toBe("Bearer abc123");
  });
});

describe("whose requests carry the person's credential", () => {
  const PORT = 5299;
  const call: Asked = {
    method: "POST",
    host: "localhost:5299",
    origin: "http://localhost:5299",
    site: "same-origin",
    contentType: "application/json",
  };

  test("the page's own calls and its stream do, on either name of this machine", () => {
    expect(fromThePage(call, PORT)).toBe(true);
    expect(
      fromThePage(
        { ...call, host: "127.0.0.1:5299", origin: "http://127.0.0.1:5299" },
        PORT,
      ),
    ).toBe(true);
    expect(
      fromThePage(
        {
          method: "GET",
          host: "localhost:5299",
          origin: null,
          site: "same-origin",
          contentType: null,
        },
        PORT,
      ),
    ).toBe(true);
  });

  test("a program that is no browser does too, since it says nothing of where it is from", () => {
    expect(fromThePage({ ...call, origin: null, site: null }, PORT)).toBe(true);
    expect(
      fromThePage(
        {
          method: "GET",
          host: "127.0.0.1:5299",
          origin: null,
          site: null,
          contentType: null,
        },
        PORT,
      ),
    ).toBe(true);
  });

  test("another site's page does not, whether it names its origin or posts a form to skip the check a browser makes", () => {
    expect(
      fromThePage({ ...call, origin: "https://elsewhere.example" }, PORT),
    ).toBe(false);
    expect(fromThePage({ ...call, origin: "null" }, PORT)).toBe(false);
    expect(
      fromThePage({ ...call, origin: null, contentType: "text/plain" }, PORT),
    ).toBe(false);
    expect(
      fromThePage({ ...call, origin: null, contentType: null }, PORT),
    ).toBe(false);
  });

  test("another site's page does not by loading a /v1 address as its own picture, script or frame", () => {
    const read: Asked = {
      method: "GET",
      host: "localhost:5299",
      origin: null,
      site: "cross-site",
      contentType: null,
    };
    expect(fromThePage(read, PORT)).toBe(false);
    expect(fromThePage({ ...read, site: "same-site" }, PORT)).toBe(false);
    expect(fromThePage({ ...read, site: "none" }, PORT)).toBe(true);
  });

  test("a request that reached this server under another name does not", () => {
    expect(fromThePage({ ...call, host: "elsewhere.example:5299" }, PORT)).toBe(
      false,
    );
    expect(fromThePage({ ...call, host: null }, PORT)).toBe(false);
    expect(fromThePage({ ...call, host: "localhost:5300" }, PORT)).toBe(false);
  });

  test("no other method does", () => {
    expect(fromThePage({ ...call, method: "PUT" }, PORT)).toBe(false);
  });
});

describe("when the daemon's side of a proxied answer closes", () => {
  const scene = (ended: boolean) => {
    const closes: (() => void)[] = [];
    const answer = {
      writableEnded: ended,
      destroyed: 0,
      destroy: () => {
        answer.destroyed += 1;
      },
    };
    endsWith(
      {
        on: (_event, act) => {
          closes.push(act);
        },
      },
      answer,
    );
    return { answer, close: () => closes.forEach((act) => act()) };
  };

  test("an answer still open is cut, so a page following the data stream learns the daemon is gone", () => {
    const { answer, close } = scene(false);
    expect(answer.destroyed).toBe(0);
    close();
    expect(answer.destroyed).toBe(1);
  });

  test("an answer that ended in full is left as it is", () => {
    const { answer, close } = scene(true);
    close();
    expect(answer.destroyed).toBe(0);
  });
});

describe("when nothing answers at the daemon's socket", () => {
  const scene = (headersSent: boolean) => {
    const answer = {
      headersSent,
      status: null as number | null,
      headers: null as Readonly<Record<string, string>> | null,
      body: null as string | null,
      destroyed: 0,
      writeHead: (
        status: number,
        headers: Readonly<Record<string, string>>,
      ) => {
        answer.status = status;
        answer.headers = headers;
      },
      end: (body: string) => {
        answer.body = body;
      },
      destroy: () => {
        answer.destroyed += 1;
      },
    };
    unreached(answer);
    return answer;
  };

  test("a call is answered with a refusal the page reads as Tend not being reachable, in words a person can read", () => {
    const answer = scene(false);
    const read = answerOf(
      "boards.page",
      answer.status!,
      JSON.parse(answer.body!),
    );
    expect([answer.status, answer.headers, answer.destroyed]).toEqual([
      503,
      { "content-type": "application/json" },
      0,
    ]);
    expect(isRefused(read) ? [read.kind, read.why] : read).toEqual([
      "unreachable",
      "nothing answers at the daemon's address",
    ]);
  });

  test("an answer already begun is cut and nothing more is written to it", () => {
    const answer = scene(true);
    expect([answer.status, answer.body, answer.destroyed]).toEqual([
      null,
      null,
      1,
    ]);
  });
});
