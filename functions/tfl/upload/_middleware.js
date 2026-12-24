import { authorised, denied } from "../api/_auth.js";

// The site is behind Google sign-in, which a script can't use. This path skips it, so every request
// here, reads included, needs the upload token.
export function onRequest({ request, env, next }) {
  return authorised(request, env) ? next() : denied();
}
