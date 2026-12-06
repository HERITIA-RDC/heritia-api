import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const dotenv = require("dotenv");
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(?=[A-Za-z]:)/, "")), "../..");
const local = dotenv.parse(fs.readFileSync(path.join(root, ".env.validation-finale.local")));
const base = "http://127.0.0.1:3002/api/v1";
const loginResponse = await fetch(`${base}/auth/login`, {
  method: "POST", headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ identifier: "ecole-gardien-test.heritia.org", password: local.SCHOOL_PASSWORD }),
});
const school = (await loginResponse.json()).data;
if (!school?.accessToken) throw new Error("Connexion école impossible.");
const headers = { "Content-Type": "application/json", Authorization: `Bearer ${school.accessToken}` };
const messages = (await (await fetch(`${base}/admin/messages`, { headers })).json()).data.items;
const ownThread = messages.find((item) => item.senderId === school.user.id && item.recipientIds.includes("cmx9lwrx30000ygtj9dwh0rwy"));
if (!ownThread) throw new Error("Fil de test introuvable.");
async function attempt(input) {
  const response = await fetch(`${base}/admin/messages`, { method: "POST", headers, body: JSON.stringify(input) });
  const payload = await response.json();
  return { status: response.status, code: payload.error?.code };
}
const unrelatedRecipient = await attempt({
  recipientIds: ["cmwqrfin3000001p503al7ygn"], subject: "Test de portée", body: "Cette transmission doit être refusée.",
});
const unrelatedThreadRecipient = await attempt({
  recipientIds: ["cmwai3olg000hkgtj967is6bl"], threadId: ownThread.threadId,
  subject: "Test de portée", body: "Ce destinataire ne participe pas à ce fil.",
});
console.log(JSON.stringify({ unrelatedRecipient, unrelatedThreadRecipient }));
if (unrelatedRecipient.status !== 403 || unrelatedThreadRecipient.status !== 403) process.exitCode = 1;
