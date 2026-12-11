// [P3/P4] Handler de Better Auth.
//
// Vercel enruta /api/auth/* hacia esta función con una rewrite que pasa
// el resto de la ruta en __auth_path (ver vercel.json). Aquí se
// reconstruye la URL original para que Better Auth vea exactamente
// /api/auth/sign-in/email, /api/auth/sign-up/email,
// /api/auth/get-session, etc. [P4] Login con email y contraseña,
// sin Google.

import { getAuth } from "./_lib/auth.js";
import { errorResponse } from "./_lib/http.js";

export const config = { runtime: "nodejs" };

function reconstructAuthRequest(request: Request): Request {
  const url = new URL(request.url);
  const authPath = url.searchParams.get("__auth_path");
  if (authPath === null) return request;
  url.searchParams.delete("__auth_path");
  const suffix = authPath.replace(/^\/+/, "");
  url.pathname = suffix ? `/api/auth/${suffix}` : "/api/auth";
  return new Request(url.toString(), request);
}

// [P3.1] Vercel espera el handler Web como `export default { fetch }`;
// un default export función se interpreta como handler Node (req, res)
// y el Response devuelto se ignora, dejando la petición colgada.
async function handler(request: Request): Promise<Response> {
  try {
    return await getAuth().handler(reconstructAuthRequest(request));
  } catch (error) {
    return errorResponse(error);
  }
}

export default { fetch: handler };
