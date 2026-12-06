import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const dotenv = require("dotenv");
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(?=[A-Za-z]:)/, "")), "../..");
const credentials = dotenv.parse(fs.readFileSync(path.join(root, ".env.validation-finale.local")));
const base = "http://127.0.0.1:3002/api/v1";
const playerId = "cmx9lwrx30000ygtj9dwh0rwy";

async function request(route, method = "GET", token, body) {
  const response = await fetch(`${base}${route}`, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(JSON.stringify({ route, status: response.status, error: result.error }));
  return result.data;
}

const session = await request("/auth/login", "POST", null, {
  identifier: "ecole-gardien-test.heritia.org",
  password: credentials.SCHOOL_PASSWORD,
});
const token = session.accessToken;
const queue = await request("/admin/player-verifications", "GET", token);
const pending = queue.items?.find((item) => item.playerUserId === playerId)
  ?? queue.data?.find((item) => item.playerUserId === playerId)
  ?? (Array.isArray(queue) ? queue.find((item) => item.playerUserId === playerId) : null);
if (!pending) throw new Error("L'affiliation Gabriel n'apparaît pas dans la file de l'école.");
console.log(JSON.stringify({ visibleInSchoolQueue: true, status: pending.status, documents: pending.documents?.map(({ id, kind, status }) => ({ id, kind, status })) }));

let detail = await request(`/admin/players/${playerId}`, "GET", token);
for (const document of detail.documents ?? []) {
  if (document.status === "VERIFIED") continue;
  await request(`/admin/players/${playerId}/documents/${document.id}/review`, "POST", token, {
    status: "VERIFIED",
    note: "Justificatif fictif de test, clairement marqué.",
  });
}
detail = await request(`/admin/players/${playerId}`, "GET", token);
if (detail.affiliationStatus !== "VERIFIED") {
  await request(`/admin/players/${playerId}/affiliation/review`, "POST", token, {
    action: "VERIFY",
    note: "Affiliation de test validée par l'administratrice de l'école.",
  });
}
detail = await request(`/admin/players/${playerId}`, "GET", token);
console.log(JSON.stringify({
  finalAffiliationStatus: detail.affiliationStatus,
  documentStatuses: detail.documents?.map(({ kind, status }) => ({ kind, status })),
  institutionId: detail.institutionId,
}));
