import { denied, json } from "../api/_auth.js";
import { editorEmail } from "./_access.js";

export async function onRequestGet({ request, env }) {
  const email = await editorEmail(request, env);
  return email ? json({ email }) : denied();
}
