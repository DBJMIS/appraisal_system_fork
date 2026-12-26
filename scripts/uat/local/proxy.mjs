/**
 * Local Supabase stand-in on 127.0.0.1:54321.
 * /rest/v1 -> PostgREST, /storage/v1 -> local files. Never contacts production.
 */
import { createServer, request } from "node:http";
import { mkdirSync, writeFileSync, rmSync, existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { API_PORT, POSTGREST_PORT, RUNTIME_DIR } from "./paths.mjs";

const STORE = join(RUNTIME_DIR, "storage");

function readBody(req) {
  return new Promise((resolve) => {
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => resolve(Buffer.concat(chunks)));
  });
}

function json(res, status, body) {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
}

function safeJoin(bucket, key) {
  const file = join(STORE, bucket, key);
  if (!file.startsWith(join(STORE, bucket))) throw new Error("invalid storage path");
  return file;
}

async function storage(req, res, path) {
  const clean = path.split("?")[0];
  const sign = /^\/object\/sign\/([^/]+)\/?(.*)$/.exec(clean);
  if (sign && req.method === "POST") {
    const [, bucket, key] = sign;
    return json(res, 200, { signedURL: `/object/public/${bucket}/${key}` });
  }
  const object = /^\/object\/(?:sign\/|public\/|authenticated\/)?([^/]+)\/?(.*)$/.exec(clean);
  if (!object) return json(res, 404, { error: "not found" });
  const [, bucket, key] = object;
  const file = safeJoin(bucket, decodeURIComponent(key));
  if (req.method === "POST" || req.method === "PUT") {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, await readBody(req));
    return json(res, 200, { Key: `${bucket}/${key}`, Id: key });
  }
  if (req.method === "DELETE") {
    const body = JSON.parse((await readBody(req)).toString() || "{}");
    for (const prefix of body.prefixes ?? []) rmSync(safeJoin(bucket, prefix), { force: true });
    return json(res, 200, (body.prefixes ?? []).map((name) => ({ name })));
  }
  if (req.method === "GET") {
    if (!existsSync(file)) return json(res, 404, { error: "not found" });
    res.writeHead(200);
    return res.end(readFileSync(file));
  }
  return json(res, 405, { error: "method" });
}

export function startProxy() {
  return createServer(async (req, res) => {
    const url = req.url ?? "/";
    if (url.startsWith("/storage/v1")) return storage(req, res, url.slice("/storage/v1".length));
    if (!url.startsWith("/rest/v1")) return json(res, 404, { error: "unsupported in local UAT stack" });
    const upstream = request(
      {
        host: "127.0.0.1",
        port: POSTGREST_PORT,
        path: url.slice("/rest/v1".length) || "/",
        method: req.method,
        headers: { ...req.headers, host: `127.0.0.1:${POSTGREST_PORT}` },
      },
      (response) => {
        res.writeHead(response.statusCode ?? 502, response.headers);
        response.pipe(res);
      }
    );
    upstream.on("error", (error) => json(res, 502, { error: error.message }));
    req.pipe(upstream);
  }).listen(API_PORT, "127.0.0.1");
}

if (process.argv[1]?.endsWith("proxy.mjs")) {
  startProxy();
  console.log(`local UAT API on http://127.0.0.1:${API_PORT}`);
}
