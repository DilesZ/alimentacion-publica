import { defaultRouteDeps } from "./_lib/defaultDeps.js";
import { createMigrateHandler } from "./_lib/routes.js";

export const config = { runtime: "nodejs" };

export default async function handler(request: Request): Promise<Response> {
  return createMigrateHandler(defaultRouteDeps)(request);
}
