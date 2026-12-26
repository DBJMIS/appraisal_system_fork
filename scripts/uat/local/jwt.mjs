import { createHmac } from "node:crypto";

export function signJwt(secret, payload) {
  const b64 = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const header = b64({ alg: "HS256", typ: "JWT" });
  const body = b64(payload);
  const signature = createHmac("sha256", secret).update(`${header}.${body}`).digest("base64url");
  return `${header}.${body}.${signature}`;
}

export function serviceRoleKey(secret) {
  return signJwt(secret, { role: "service_role", iss: "supabase", iat: Math.floor(Date.now() / 1000), exp: 2000000000 });
}
