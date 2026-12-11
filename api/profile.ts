import { defaultRouteDeps } from "./_lib/defaultDeps.js";
import { createProfileHandler } from "./_lib/routes.js";

export const config = { runtime: "nodejs" };

export default async function handler(request: Request): Promise<Response> {
  return createProfileHandler(defaultRouteDeps)(request);
}
