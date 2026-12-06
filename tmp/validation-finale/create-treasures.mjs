import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const dotenv = require("dotenv");
const directory = path.dirname(new URL(import.meta.url).pathname.replace(/^\/(?=[A-Za-z]:)/, ""));
const bootstrap = dotenv.parse(fs.readFileSync(path.resolve(directory, "../../.env.bootstrap")));
const local = dotenv.parse(fs.readFileSync(path.resolve(directory, "../../.env.validation-finale.local")));
const base = "http://127.0.0.1:3002/api/v1";

async function api(route, method = "GET", token, body, mimeType = "application/json") {
  const response = await fetch(`${base}${route}`, {
    method,
    headers: { "Content-Type": mimeType, ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    ...(body ? { body: mimeType === "application/json" ? JSON.stringify(body) : body } : {}),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(`${method} ${route}: ${response.status} ${result.error?.code}: ${result.error?.message}`);
  return result.data;
}

const definitions = [
  { label: "super", identifier: bootstrap.HERITIA_SUPER_ADMIN_IDENTIFIER, password: bootstrap.HERITIA_SUPER_ADMIN_PASSWORD, title: "Le Royaume du Kongo — TEST", image: "treasure-kongo-test.png", subject: "Le Royaume du Kongo" },
  { label: "central", identifier: bootstrap.HERITIA_ADMIN_IDENTIFIER, password: bootstrap.HERITIA_ADMIN_PASSWORD, title: "Les traditions du peuple Kuba — TEST", image: "treasure-kuba-test.png", subject: "Les traditions du peuple Kuba" },
  { label: "school", identifier: "ecole-gardien-test.heritia.org", password: local.SCHOOL_PASSWORD, title: "Les langues de notre patrimoine — TEST", image: "treasure-languages-test.png", subject: "Les langues de notre patrimoine" },
];

for (const definition of definitions) {
  const session = await api("/auth/login", "POST", null, { identifier: definition.identifier, password: definition.password });
  const token = session.accessToken;
  const existing = (await api("/admin/weekly-treasures", "GET", token)).items.find((item) => item.title === definition.title);
  let treasure = existing;
  if (!treasure) {
    const image = fs.readFileSync(path.join(directory, definition.image));
    const uploaded = await api("/admin/media", "POST", token, image, "image/png");
    const draft = {
      title: definition.title,
      description: `Contenu de démonstration HERITIA pour tester la publication de ${definition.subject}. Ce texte est fictif.`,
      story: `DÉMONSTRATION DE TEST. Ce trésor permet de vérifier l'affichage, la navigation et les transitions de la sélection hebdomadaire. Il ne présente pas de faits historiques vérifiés sur ${definition.subject}.`,
      imageUrl: `http://localhost:3002${uploaded.path}`,
      sourceDate: "2026-12-05",
      sourcePlace: "République démocratique du Congo",
      sourceReference: "HERITIA, jeu de données fictif de validation fonctionnelle, décembre 2026.",
      linkedArticleSlug: null,
      linkedResources: [],
    };
    treasure = await api("/admin/weekly-treasures", "POST", token, { data: draft });
  }
  if (treasure.status === "DRAFT") {
    treasure = await api(`/admin/weekly-treasures/${treasure.id}/publish`, "POST", token, { version: treasure.version });
  }
  if (treasure.status !== "PUBLISHED") throw new Error(`${definition.label}: statut ${treasure.status}`);
  const visible = (await api("/content/weekly-treasures?currentWeek=true")).items.some((item) => item.id === treasure.id);
  if (!visible) throw new Error(`${definition.label}: trésor absent de l'API publique`);
  console.log(JSON.stringify({ author: definition.label, id: treasure.id, title: treasure.title, status: treasure.status, visible }));
}
