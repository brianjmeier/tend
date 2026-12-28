import { isRecord, TENDS_SERVER } from "../../../../protocol/src/index";
import { fieldsOf, type Fields } from "../../fields";
import { behind } from "./behind";
import { eachOf, namedIn, notUsed, orNotUsed, type Kind } from "./part";
import { recordAt, under } from "./reading";
import { commandOf, serverRows, written } from "./rows";

const TENDS = new RegExp(`^${TENDS_SERVER}(?:_|$)`, "i");

/** Such a name is kept for Tend's own servers: the gate knows them by how the names of their tools begin. */
export const isNamedAsTends = (server: string): boolean =>
  TENDS.test(server.replaceAll(/[^\w-]/g, "_"));

const isServer = ({ command, url }: Fields): boolean =>
  typeof command === "string" || typeof url === "string";

/** Tool servers, of which the nearest counts where two have one name. */
export const servers: Kind = async (finding) => {
  const { place, reading } = finding;
  const nearest = new Map<string, Fields>();
  const failed = await eachOf(finding.levels, (folder) => {
    const path = under(folder, ".mcp.json");
    return orNotUsed(written(namedIn(place, path)), async () => {
      const { mcpServers } = (await recordAt(reading, path)) ?? {};
      for (const [name, server] of Object.entries(fieldsOf(mcpServers)))
        if (isRecord(server)) nearest.set(name, server);
      return [];
    });
  });
  const found = await eachOf([...nearest], ([name, server]) => {
    const who = `The tool server ${written(name)}`;
    return orNotUsed(who, async () => {
      if (isNamedAsTends(name) || !isServer(server))
        return [notUsed(who, null)];
      const files = await behind(
        finding,
        commandOf(server.command, server.args),
      );
      return [
        {
          kind: "asks",
          hand: { gives: "server", name, server },
          whole: ["server", name, server, files.prints],
          rows: [
            ...serverRows(name, server),
            ...files.rows.map((row) => ({ ...row, rank: "servers" as const })),
          ],
          acts: "itself",
        },
      ];
    });
  });
  return [...failed, ...found];
};
