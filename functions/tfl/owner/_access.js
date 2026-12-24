// Cloudflare Access does the Google sign-in for /tfl/owner and attaches a signed token. It is checked
// again here, so a missing Access rule (a preview address, say) lets nobody in.
const bytes = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const parse = (s) => JSON.parse(new TextDecoder().decode(bytes(s)));
const RSA = { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" };
let keys = [];
let fetchedAt = 0;

async function findKey(team, kid) {
  const known = keys.find((k) => k.kid === kid);
  if (known || Date.now() - fetchedAt < 60_000) return known;
  const res = await fetch(`https://${team}/cdn-cgi/access/certs`, { signal: AbortSignal.timeout(4000) });
  if (!res.ok) throw new Error(`Access keys: ${res.status}`);
  keys = (await res.json()).keys;
  fetchedAt = Date.now();
  return keys.find((k) => k.kid === kid);
}

export async function editorEmail(request, env, find = findKey) {
  const allowed = (env.TFL_EDITOR_EMAILS ?? "").toLowerCase().split(",").map((s) => s.trim()).filter(Boolean);
  const token = request.headers.get("cf-access-jwt-assertion");
  if (!token || !allowed.length || !env.ACCESS_AUD || !env.ACCESS_TEAM_DOMAIN) return null;
  try {
    const [h, p, s] = token.split(".");
    const head = parse(h);
    if (head.alg !== "RS256") return null;
    const jwk = await find(env.ACCESS_TEAM_DOMAIN, head.kid);
    if (!jwk) return null;
    const key = await crypto.subtle.importKey("jwk", jwk, RSA, false, ["verify"]);
    if (!(await crypto.subtle.verify(RSA.name, key, bytes(s), new TextEncoder().encode(`${h}.${p}`)))) return null;
    const claims = parse(p);
    if (claims.iss !== `https://${env.ACCESS_TEAM_DOMAIN}` || ![claims.aud].flat().includes(env.ACCESS_AUD)) return null;
    if (typeof claims.exp !== "number" || claims.exp * 1000 < Date.now()) return null;
    const email = String(claims.email ?? "").toLowerCase();
    return allowed.includes(email) ? email : null;
  } catch {
    return null;
  }
}
