import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const dotenv = require("dotenv");
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(?=[A-Za-z]:)/, "")), "../..");
const pupil = dotenv.parse(fs.readFileSync(path.join(root, ".env.validation-finale.local")));
const admin = dotenv.parse(fs.readFileSync(path.join(root, ".env.bootstrap")));

for (const port of [3001, 3002]) {
  const base = `http://127.0.0.1:${port}/api/v1`;
  async function login(pathname, body, origin) {
    const response = await fetch(`${base}${pathname}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: origin },
      body: JSON.stringify(body),
    });
    return { response, result: await response.json() };
  }
  const learner = await login("/player-auth/login", { email: "gabriel-mwamba-test@example.test", password: pupil.PUPIL_PASSWORD }, "http://127.0.0.1:5173");
  const central = await login("/auth/login", { identifier: admin.HERITIA_SUPER_ADMIN_IDENTIFIER, password: admin.HERITIA_SUPER_ADMIN_PASSWORD }, "http://127.0.0.1:5174");
  const token = central.result.data?.accessToken;
  async function get(route) {
    const response = await fetch(`${base}${route}`, { headers: { Authorization: `Bearer ${token}` } });
    const result = await response.json();
    return { status: response.status, count: result.data?.items?.length ?? result.data?.length, array: Array.isArray(result.data), keys: Object.keys(result.data ?? {}).slice(0, 6), error: result.error?.code };
  }
  console.log(JSON.stringify({
    port,
    pupilLoginStatus: learner.response.status,
    pupilRoles: learner.result.data?.user?.roles,
    pupilProfileType: learner.result.data?.user?.profileType,
    pupilError: learner.result.error?.code,
    adminLoginStatus: central.response.status,
    institutions: token ? await get("/admin/institutions") : null,
    players: token ? await get("/admin/players?pageSize=100") : null,
  }));
}
