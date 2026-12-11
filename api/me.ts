import { defaultRouteDeps } from "./_lib/defaultDeps.js";
import { createMeHandler } from "./_lib/routes.js";

export const config = { runtime: "nodejs" };

export default async function handler(request: Request): Promise<Response> {
  return createMeHandler(defaultRouteDeps)(request);
}
