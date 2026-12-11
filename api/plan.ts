import { defaultRouteDeps } from "./_lib/defaultDeps.js";
import { createPlanHandler } from "./_lib/routes.js";

export const config = { runtime: "nodejs" };

// [P3.1] Forma Web que Vercel invoca en Node; ver api/auth.ts.
async function handler(request: Request): Promise<Response> {
  return createPlanHandler(defaultRouteDeps)(request);
}

export default { fetch: handler };
