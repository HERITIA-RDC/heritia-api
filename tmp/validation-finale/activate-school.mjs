import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const dotenv = require("dotenv");
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(?=[A-Za-z]:)/, "")), "../..");
const secrets = dotenv.parse(fs.readFileSync(path.join(root, ".env.bootstrap")));
const base = "http://127.0.0.1:3002/api/v1";
const applicationId = "e6afd58e-1132-4a5d-a882-372b91563733";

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

async function login(identifier, password) {
  const result = await request("/auth/login", "POST", null, { identifier, password });
  return result.accessToken;
}

const superToken = await login(secrets.HERITIA_SUPER_ADMIN_IDENTIFIER, secrets.HERITIA_SUPER_ADMIN_PASSWORD);
let detail = await request(`/admin-access/applications/${applicationId}`, "GET", superToken);
console.log(JSON.stringify({ status: detail.status, requiredApprovals: detail.requiredApprovals, documents: detail.documents?.map(({ id, requirementId, status }) => ({ id, requirementId, status })) }));

for (const document of detail.documents ?? []) {
  if (document.status === "APPROVED") continue;
  await request(`/admin-access/applications/${applicationId}/documents/${document.id}/decisions`, "POST", superToken, {
    decision: "APPROVE",
    note: "Pièce fictive clairement marquée, réservée à la validation fonctionnelle locale.",
  });
}

detail = await request(`/admin-access/applications/${applicationId}`, "GET", superToken);
if (detail.status !== "ACTIVE") {
  await request(`/admin-access/applications/${applicationId}/decisions`, "POST", superToken, {
    decision: "APPROVE",
    note: "Institution fictive de test ; validation du parcours local.",
  });
}
detail = await request(`/admin-access/applications/${applicationId}`, "GET", superToken);
if (detail.status !== "ACTIVE" && detail.requiredApprovals > 1) {
  const adminToken = await login(secrets.HERITIA_ADMIN_IDENTIFIER, secrets.HERITIA_ADMIN_PASSWORD);
  await request(`/admin-access/applications/${applicationId}/decisions`, "POST", adminToken, {
    decision: "APPROVE",
    note: "Deuxième contrôle de l'institution fictive de test.",
  });
}
detail = await request(`/admin-access/applications/${applicationId}`, "GET", superToken);
console.log(JSON.stringify({ finalStatus: detail.status, institutionId: detail.institution?.id ?? detail.institutionId, documentStatuses: detail.documents?.map(({ requirementId, status }) => ({ requirementId, status })) }));
