// The upload script changes TfL data with a bearer token. Editing in the browser goes through
// /tfl/owner instead, behind Google sign-in.
const sameToken = (a, b) => {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
};

export function authorised(request, env) {
  const token = (request.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  return sameToken(token, env.TFL_ADMIN_TOKEN);
}

export async function saveOverrides(request, env) {
  const overrides = await request.json().catch(() => null);
  if (typeof overrides !== "object" || overrides === null || Array.isArray(overrides)) return json({ error: "expected an object" }, 400);
  await env.TFL.put("overrides", JSON.stringify(overrides));
  return json({ ok: true });
}

export const json = (body, status = 200, cache = "no-store") =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": cache },
  });

export const denied = () => json({ error: "unauthorised" }, 401);
