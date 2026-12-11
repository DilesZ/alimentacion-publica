import { defaultRouteDeps } from "./_lib/defaultDeps.js";
import { createProfileHandler } from "./_lib/routes.js";

export const config = { runtime: "nodejs" };

// [P3.1] Forma Web que Vercel invoca en Node; ver api/auth.ts.
async function handler(request: Request): Promise<Response> {
  return createProfileHandler(defaultRouteDeps)(request);
}

export default { fetch: handler };
