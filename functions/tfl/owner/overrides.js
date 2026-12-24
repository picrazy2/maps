import { denied, saveOverrides } from "../api/_auth.js";
import { editorEmail } from "./_access.js";

export async function onRequestPut({ request, env }) {
  // Access uses a cookie, so a page on another site must not be able to write with it.
  if (request.headers.get("Origin") !== new URL(request.url).origin) return denied();
  if (!(await editorEmail(request, env))) return denied();
  return saveOverrides(request, env);
}
