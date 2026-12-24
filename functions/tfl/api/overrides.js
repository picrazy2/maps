import { authorised, denied, saveOverrides } from "./_auth.js";

export async function onRequestPut({ request, env }) {
  return authorised(request, env) ? saveOverrides(request, env) : denied();
}
