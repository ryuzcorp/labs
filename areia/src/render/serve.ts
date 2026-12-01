import { createServer } from "node:http";
import type { Server } from "node:http";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { Effect } from "effect";
import type { Scope } from "effect/Scope";
import type { RenderManifestV1 } from "./manifest.ts";

const CONTENT_TYPES: Record<string, string> = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".ttf": "font/ttf",
  ".woff2": "font/woff2",
  ".json": "application/json",
};

function contentType(path: string): string {
  const dot = path.lastIndexOf(".");
  const ext = dot >= 0 ? path.slice(dot) : "";
  return CONTENT_TYPES[ext] ?? "application/octet-stream";
}

interface StartedServer {
  readonly server: Server;
  readonly origin: string;
}

/**
 * Serve a verified `.areia` directory on 127.0.0.1:0. Only GET requests for
 * paths listed in the manifest are served; everything else is 404. The server
 * root is the `.areia` directory, so `/bundle/index.html` matches listed paths.
 */
export function serveBundle(
  directory: string,
  manifest: RenderManifestV1,
): Effect.Effect<string, never, Scope> {
  const listed = new Set<string>(manifest.files.map((file) => file.path));
  const start = Effect.promise((): Promise<StartedServer> => {
    const { promise, resolve, reject } = Promise.withResolvers<StartedServer>();
    const server = createServer((req, res) => {
      void (async () => {
        try {
          if (req.method !== "GET") {
            res.writeHead(404).end();
            return;
          }
          const url = new URL(req.url ?? "/", "http://127.0.0.1");
          const rel = decodeURIComponent(url.pathname).replace(/^\/+/, "");
          if (rel === "" || rel.includes("..") || rel.includes("\\") || !listed.has(rel)) {
            res.writeHead(404).end();
            return;
          }
          const body = await readFile(join(directory, ...rel.split("/")));
          res.writeHead(200, { "Content-Type": contentType(rel) }).end(body);
        } catch {
          if (!res.headersSent) res.writeHead(404).end();
          else res.end();
        }
      })();
    });
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (address === null || typeof address === "string") {
        reject(new Error("bundle server failed to bind"));
        server.close();
        return;
      }
      resolve({ server, origin: `http://127.0.0.1:${address.port}` });
    });
    return promise;
  });
  const stop = (started: StartedServer): Effect.Effect<void> =>
    Effect.promise(async () => {
      started.server.closeAllConnections();
      await new Promise<void>((resolve) => started.server.close(() => resolve()));
    });
  return Effect.acquireRelease(start, stop).pipe(Effect.map(({ origin }) => origin));
}
