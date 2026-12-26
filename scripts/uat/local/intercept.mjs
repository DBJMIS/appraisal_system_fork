/**
 * Loaded only by the isolated local UAT application.
 * Microsoft token requests go to the local mock. Localhost passes through.
 * Every other outbound request is refused so production integrations stay unreachable.
 */
import http from "node:http";
import https from "node:https";
import { appendFileSync } from "node:fs";
import { join } from "node:path";
import { MOCK_PORT, RUNTIME_DIR } from "./paths.mjs";

const LOG = join(RUNTIME_DIR, "blocked.log");
const LOCAL = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);
const PASS = new Set(["fonts.googleapis.com", "fonts.gstatic.com"]);
const MOCKED = new Set(["login.microsoftonline.com"]);

function classify(host) {
  const name = String(host ?? "").toLowerCase().replace(/:\d+$/, "");
  if (LOCAL.has(name) || PASS.has(name)) return "pass";
  if (MOCKED.has(name)) return "mock";
  return "block";
}

function logBlocked(kind, host, path) {
  try {
    appendFileSync(LOG, `${new Date().toISOString()} ${kind} BLOCKED ${host}${String(path ?? "").split("?")[0]}\n`);
  } catch {}
}

const realFetch = globalThis.fetch;
globalThis.fetch = async function localOnlyFetch(input, init) {
  const req = input instanceof Request ? input : null;
  const url = new URL(req ? req.url : String(input));
  const kind = classify(url.host);
  if (kind === "pass") return realFetch(input, init);
  if (kind === "mock") {
    const target = `http://127.0.0.1:${MOCK_PORT}${url.pathname}${url.search}`;
    const headers = new Headers(init?.headers ?? req?.headers ?? {});
    headers.set("x-local-original-host", url.hostname);
    if (req) return realFetch(new Request(target, { method: req.method, headers, body: req.body, duplex: "half" }));
    return realFetch(target, { ...init, headers });
  }
  logBlocked("fetch", url.host, url.pathname);
  throw new TypeError(`fetch failed: outbound request to ${url.host} blocked by isolated UAT`);
};

function wrap(mod, protocol) {
  const realRequest = mod.request;
  const patched = function patchedRequest(a, b, c) {
    let opts = {};
    let cb = c;
    if (typeof a === "string" || a instanceof URL) {
      const url = new URL(String(a));
      opts = { protocol: url.protocol, hostname: url.hostname, port: url.port, path: url.pathname + url.search };
      if (typeof b === "function") cb = b;
      else Object.assign(opts, b ?? {});
    } else {
      opts = { ...(a ?? {}) };
      if (typeof b === "function") cb = b;
    }
    const host = opts.hostname ?? opts.host ?? "localhost";
    const kind = classify(host);
    if (kind === "pass") return realRequest.apply(mod, arguments);
    if (kind === "block") logBlocked(protocol, host, opts.path);
    return http.request(
      {
        method: opts.method ?? "GET",
        host: kind === "mock" ? "127.0.0.1" : "127.0.0.1",
        port: kind === "mock" ? MOCK_PORT : 9,
        path: opts.path ?? "/",
        headers: { ...(opts.headers ?? {}), "x-local-original-host": String(host) },
      },
      cb
    );
  };
  mod.request = patched;
  mod.get = function patchedGet(...args) {
    const req = patched(...args);
    req.end();
    return req;
  };
}

wrap(https, "https");
const realHttpRequest = http.request;
http.request = function patchedHttp(a, b, c) {
  const host =
    typeof a === "string" || a instanceof URL
      ? new URL(String(a)).hostname
      : (a?.hostname ?? a?.host ?? "localhost");
  if (classify(host) === "pass") return realHttpRequest.apply(http, arguments);
  logBlocked("http", host, typeof a === "object" && !(a instanceof URL) ? a?.path : "");
  return realHttpRequest.call(http, { host: "127.0.0.1", port: 9, path: "/", method: "GET" }, typeof b === "function" ? b : c);
};
