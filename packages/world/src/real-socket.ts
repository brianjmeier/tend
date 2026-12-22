import { createConnection, createServer, type Socket } from "node:net";
import { chmod, lstat, mkdir, unlink } from "node:fs/promises";
import { dirname } from "node:path";

import {
  pathOf,
  type Accepting,
  type Arrived,
  type Dialed,
  type Listening,
  type Serve,
  type Served,
  type Sockets,
  type Wire,
} from "./index";

type Identity = { readonly dev: number; readonly ino: number };

const missing = (error: unknown): boolean =>
  (error as NodeJS.ErrnoException).code === "ENOENT";

const statOf = async (path: string) => {
  try {
    return await lstat(path);
  } catch (error) {
    if (missing(error)) return null;
    throw error;
  }
};

const answers = (socket: string): Promise<boolean> =>
  new Promise((resolve) => {
    const probe = createConnection({ path: socket });
    probe.once("connect", () => {
      probe.destroy();
      resolve(true);
    });
    probe.once("error", () => {
      probe.destroy();
      resolve(false);
    });
  });

const privateFolder = async (
  folder: string,
  uid: number,
): Promise<string | null> => {
  const found = await statOf(folder);
  if (found === null) {
    await mkdir(folder, { recursive: true, mode: 0o700 });
    await chmod(folder, 0o700);
    return null;
  }
  if (!found.isDirectory() || found.isSymbolicLink())
    return `${folder} is not a folder`;
  if (found.uid !== uid) return `${folder} belongs to someone else`;
  if ((found.mode & 0o077) !== 0)
    return `${folder} is open to others (mode ${(found.mode & 0o777).toString(8)}); a socket is served only from a folder only its owner opens`;
  return null;
};

const freed = async (socket: string): Promise<string | null> => {
  const found = await statOf(socket);
  if (found === null) return null;
  if (!found.isSocket())
    return `${socket} is there already and is not a socket`;
  if (await answers(socket)) return `${socket} is already listened on`;
  await unlink(socket);
  return null;
};

const prepared = async (socket: string): Promise<string | null> => {
  const uid = process.getuid?.();
  if (uid === undefined || !socket.startsWith("/"))
    return `${socket} is not an absolute path on a system with owners`;
  return (await privateFolder(dirname(socket), uid)) ?? (await freed(socket));
};

const madeOwnerOnly = async (socket: string): Promise<Identity> => {
  await chmod(socket, 0o600);
  const made = await lstat(socket);
  return { dev: made.dev, ino: made.ino };
};

const wireOf = (connection: Socket): Wire => {
  connection.on("error", () => {});
  const waiting = new Set<() => void>();
  connection.once("close", () => {
    for (const closed of [...waiting]) closed();
  });
  const settles = <T>(
    start: (settle: (value: T) => void) => void,
    gone: T,
  ): Promise<T> =>
    new Promise((resolve) => {
      let settled = false;
      const settle = (value: T): void => {
        if (settled) return;
        settled = true;
        waiting.delete(closed);
        resolve(value);
      };
      const closed = (): void => settle(gone);
      waiting.add(closed);
      start(settle);
    });
  let open = true;
  const incoming = new ReadableStream<Uint8Array>({
    start: (controller) => {
      const finish = (): void => {
        if (!open) return;
        open = false;
        controller.close();
      };
      connection.on("data", (chunk: Buffer) => {
        if (!open) return;
        controller.enqueue(new Uint8Array(chunk));
        if ((controller.desiredSize ?? 0) <= 0) connection.pause();
      });
      connection.on("end", finish);
      connection.on("close", finish);
    },
    pull: () => {
      connection.resume();
    },
    cancel: () => {
      open = false;
      connection.destroy();
    },
  });
  return {
    incoming,
    write: (bytes) => {
      if (connection.destroyed || !connection.writable)
        return Promise.resolve(false);
      return settles<boolean>((settle) => {
        connection.write(bytes, (error) =>
          settle(error === undefined || error === null),
        );
      }, false);
    },
    end: () => {
      if (connection.destroyed || connection.writableEnded)
        return Promise.resolve();
      return settles<void>((settle) => {
        connection.end(() => settle());
      }, undefined);
    },
  };
};

const arrivedOf = async (request: Request): Promise<Arrived> => ({
  method: request.method,
  path: pathOf(request.url),
  headers: [...request.headers.entries()],
  body: new Uint8Array(await request.arrayBuffer()),
  signal: request.signal,
});

const streamOf = (
  lines: AsyncIterable<Uint8Array>,
): ReadableStream<Uint8Array> => {
  const reading = lines[Symbol.asyncIterator]();
  return new ReadableStream<Uint8Array>({
    pull: async (controller) => {
      const next = await reading.next();
      if (next.done === true) controller.close();
      else controller.enqueue(next.value);
    },
    cancel: async () => {
      await reading.return?.();
    },
  });
};

const responseOf = (served: Served): Response => {
  const headers = served.headers.map(([name, value]): [string, string] => [
    name,
    value,
  ]);
  if (served.kind === "whole")
    return new Response(new Uint8Array(served.body), {
      status: served.status,
      headers,
    });
  return new Response(streamOf(served.lines), {
    status: served.status,
    headers,
  });
};

const answeredBy =
  (serve: Serve) =>
  async (request: Request): Promise<Response> =>
    responseOf(await serve(await arrivedOf(request)));

export const realLoopback = (
  hostname: string,
  port: number,
  serve: Serve,
): { readonly port: number; close(): Promise<void> } => {
  const server = Bun.serve({ hostname, port, fetch: answeredBy(serve) });
  return { port: server.port ?? port, close: () => server.stop(true) };
};

const sameFile = (found: Identity | null, ours: Identity): boolean =>
  found !== null && found.dev === ours.dev && found.ino === ours.ino;

const removedIfOurs = async (socket: string, ours: Identity): Promise<void> => {
  if (sameFile(await statOf(socket), ours)) await unlink(socket);
};

type UnixListen = Bun.Serve.UnixServeOptions<undefined> & {
  readonly idleTimeout: 0;
  fetch(request: Request): Promise<Response>;
};

const neverIdledOut = (options: UnixListen): Bun.Server<undefined> =>
  Bun.serve(options as unknown as Bun.Serve.Options<undefined>);

export const realSockets = (): Sockets => ({
  accept: async (socket): Promise<Accepting> => {
    const why = await prepared(socket);
    if (why !== null) return { kind: "refused", why };
    const server = createServer({ allowHalfOpen: true });
    let taking = true;
    let controller: ReadableStreamDefaultController<Wire> | null = null;
    server.on("connection", (connection) => {
      if (taking) controller?.enqueue(wireOf(connection));
      else connection.destroy();
    });
    const listened = await new Promise<string | null>((resolve) => {
      server.once("error", (error) => resolve(`${socket}: ${String(error)}`));
      server.listen(socket, () => resolve(null));
    });
    if (listened !== null) return { kind: "refused", why: listened };
    const ours = await madeOwnerOnly(socket);
    let closing: Promise<void> | null = null;
    const close = (): Promise<void> => {
      closing ??= (async () => {
        taking = false;
        server.close();
        controller?.close();
        controller = null;
        await removedIfOurs(socket, ours);
      })();
      return closing;
    };
    const wires = new ReadableStream<Wire>({
      start: (started) => {
        controller = started;
      },
      cancel: async () => {
        controller = null;
        await close();
      },
    });
    return { kind: "accepting", wires, close };
  },
  dial: (socket): Promise<Dialed> =>
    new Promise((resolve) => {
      const connection = createConnection({
        path: socket,
        allowHalfOpen: true,
      });
      const failed = (error: Error): void => {
        connection.destroy();
        resolve({ kind: "unreachable", why: `${socket}: ${String(error)}` });
      };
      connection.once("error", failed);
      connection.once("connect", () => {
        connection.removeListener("error", failed);
        resolve({ kind: "dialed", wire: wireOf(connection) });
      });
    }),
  listen: async (socket, serve: Serve): Promise<Listening> => {
    const why = await prepared(socket);
    if (why !== null) return { kind: "refused", why };
    const server = neverIdledOut({
      unix: socket,
      idleTimeout: 0,
      fetch: answeredBy(serve),
    });
    const ours = await madeOwnerOnly(socket);
    let closing: Promise<void> | null = null;
    return {
      kind: "listening",
      listener: {
        socket,
        close: () => {
          closing ??= (async () => {
            await server.stop(true);
            await removedIfOurs(socket, ours);
          })();
          return closing;
        },
      },
    };
  },
});
