import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const dotenv = require("dotenv");
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(?=[A-Za-z]:)/, "")), "../..");
const local = dotenv.parse(fs.readFileSync(path.join(root, ".env.validation-finale.local")));
const bootstrap = dotenv.parse(fs.readFileSync(path.join(root, ".env.bootstrap")));
const base = "http://127.0.0.1:3002/api/v1";

async function request(route, method = "GET", token, body) {
  const response = await fetch(`${base}${route}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const result = await response.json();
  return { status: response.status, result };
}

const accounts = [
  ["super", bootstrap.HERITIA_SUPER_ADMIN_IDENTIFIER, bootstrap.HERITIA_SUPER_ADMIN_PASSWORD],
  ["central", bootstrap.HERITIA_ADMIN_IDENTIFIER, bootstrap.HERITIA_ADMIN_PASSWORD],
  ["school", "ecole-gardien-test.heritia.org", local.SCHOOL_PASSWORD],
  ["learner", "gabriel-mwamba-test@example.test", local.PUPIL_PASSWORD],
];

for (const [label, identifier, password] of accounts) {
  const { status, result } = await request("/auth/login", "POST", null, { identifier, password });
  const token = result.data?.accessToken;
  const messages = token ? await request(label === "learner" ? "/players/me/messages" : "/admin/messages", "GET", token) : null;
  const recipients = token && label !== "learner" ? await request("/admin/users?pageSize=100&messageRecipients=1", "GET", token) : null;
  console.log(JSON.stringify({
    label,
    login: status,
    error: result.error?.code,
    userId: result.data?.user?.id,
    profileType: result.data?.user?.profileType,
    roles: result.data?.user?.roles,
    messageStatus: messages?.status,
    messageCount: messages?.result.data?.items?.length,
    messageError: messages?.result.error?.code,
    recipientStatus: recipients?.status,
    recipientCount: recipients?.result.data?.items?.length,
    recipientError: recipients?.result.error?.code,
    recipientIds: recipients?.result.data?.items?.map((item) => ({ id: item.id, name: item.name, email: item.email, profileType: item.profileType })),
  }));
}
