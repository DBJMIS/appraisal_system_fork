/**
 * Local-only HRMIS stand-in. Bound to 127.0.0.1.
 * Adobe, mail and AI stay disabled in UAT. Results from this mock are not live integration acceptance.
 */
import { createServer } from "node:http";
import { MOCK_PORT } from "./paths.mjs";
import { xrmEmployees, systemUsers, DEPARTMENTS } from "./fixtures.mjs";

const ENTITIES = {
  xrm1_employees: xrmEmployees(),
  systemusers: systemUsers(),
  xrm1_departments: DEPARTMENTS,
};

function tokenize(input) {
  const out = [];
  const re = /\s*(\(|\)|,|'(?:[^']|'')*'|[A-Za-z_@.][\w@.\-]*|-?\d[\w:.\-]*)/y;
  let match;
  while (re.lastIndex < input.length && (match = re.exec(input))) out.push(match[1]);
  return out;
}

function parse(tokens) {
  let i = 0;
  const peek = () => tokens[i];
  const next = () => tokens[i++];
  function value() {
    const token = next();
    if (token === "(") {
      const expr = or();
      next();
      return expr;
    }
    if (token === "not") {
      const expr = value();
      return (row) => !expr(row);
    }
    if (token === "tolower") {
      next();
      const inner = value();
      next();
      return (row) => String(inner(row) ?? "").toLowerCase();
    }
    if (token?.startsWith("'")) {
      const literal = token.slice(1, -1).replace(/''/g, "'");
      return () => literal;
    }
    if (token === "null") return () => null;
    if (token === "true" || token === "false") return () => token === "true";
    if (/^-?\d+$/.test(token ?? "")) return () => Number(token);
    if (token && (token.includes("-") || /^SYN-/i.test(token))) return () => token;
    return (row) => row[token] ?? null;
  }
  function cmp() {
    const left = value();
    const op = peek();
    if (!["eq", "ne", "gt", "lt", "ge", "le"].includes(op)) return left;
    next();
    const right = value();
    return (row) => {
      let a = left(row);
      let b = right(row);
      if (typeof a === "string" && typeof b === "string") {
        a = a.toLowerCase();
        b = b.toLowerCase();
      }
      if (op === "eq") return a === b || (a != null && b != null && String(a) === String(b));
      if (op === "ne") return !(a === b || (a != null && b != null && String(a) === String(b)));
      if (a == null || b == null) return false;
      return op === "gt" ? a > b : op === "lt" ? a < b : op === "ge" ? a >= b : a <= b;
    };
  }
  function and() {
    let left = cmp();
    while (peek() === "and") {
      next();
      const right = cmp();
      const prev = left;
      left = (row) => prev(row) && right(row);
    }
    return left;
  }
  function or() {
    let left = and();
    while (peek() === "or") {
      next();
      const right = and();
      const prev = left;
      left = (row) => prev(row) || right(row);
    }
    return left;
  }
  return or();
}

function send(res, status, body) {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(body == null ? "" : JSON.stringify(body));
}

function dataverse(req, res, url) {
  const path = url.pathname.replace(/^\/api\/data\/v9\.\d\//, "");
  const single = /^(\w+)\(([^)]+)\)$/.exec(path);
  if (single) {
    const rows = ENTITIES[single[1]] ?? [];
    const key = single[1] === "xrm1_departments" ? "xrm1_departmentid" : single[1] === "systemusers" ? "systemuserid" : "xrm1_employeeid";
    const row = rows.find((item) => item[key] === decodeURIComponent(single[2]));
    return row ? send(res, 200, row) : send(res, 404, { error: { message: "Does Not Exist" } });
  }
  const rows = ENTITIES[path];
  if (!rows) return send(res, 404, { error: { message: `Unknown entity ${path}` } });
  const filter = url.searchParams.get("$filter");
  const top = Number(url.searchParams.get("$top") ?? "5000");
  const out = filter ? rows.filter(parse(tokenize(filter))) : rows;
  return send(res, 200, { value: out.slice(0, top) });
}

export function startMocks() {
  return createServer((req, res) => {
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => {
      const url = new URL(req.url ?? "/", "http://local");
      if (url.pathname.endsWith("/oauth2/v2.0/token")) {
        return send(res, 200, { access_token: "local-mock-token", token_type: "Bearer", expires_in: 3600 });
      }
      if (url.pathname.startsWith("/api/data/")) return dataverse(req, res, url);
      return send(res, 404, { error: `local UAT mock refuses ${req.method} ${url.pathname}` });
    });
  }).listen(MOCK_PORT, "127.0.0.1");
}

if (process.argv[1]?.endsWith("mocks.mjs")) {
  startMocks();
  console.log(`local UAT HRMIS mock on http://127.0.0.1:${MOCK_PORT}`);
}
