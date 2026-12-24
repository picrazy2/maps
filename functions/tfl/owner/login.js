import { denied } from "../api/_auth.js";
import { editorEmail } from "./_access.js";

// Visiting this makes Access ask for a Google sign-in, then returns to the map.
export async function onRequestGet({ request, env }) {
  if (!(await editorEmail(request, env))) return denied();
  return new Response(null, { status: 302, headers: { Location: "/tfl/", "Cache-Control": "no-store" } });
}
