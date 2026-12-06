import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const dotenv = require("dotenv");
const directory = path.dirname(new URL(import.meta.url).pathname.replace(/^\/(?=[A-Za-z]:)/, ""));
const bootstrap = dotenv.parse(fs.readFileSync(path.resolve(directory, "../../.env.bootstrap")));
const local = dotenv.parse(fs.readFileSync(path.resolve(directory, "../../.env.validation-finale.local")));
const base = "http://127.0.0.1:3002/api/v1";

async function api(route, method = "GET", token, body) {
  const response = await fetch(`${base}${route}`, {
    method,
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(`${method} ${route}: ${response.status} ${result.error?.code}: ${result.error?.message}`);
  return result.data;
}

const credentials = {
  super: [bootstrap.HERITIA_SUPER_ADMIN_IDENTIFIER, bootstrap.HERITIA_SUPER_ADMIN_PASSWORD],
  central: [bootstrap.HERITIA_ADMIN_IDENTIFIER, bootstrap.HERITIA_ADMIN_PASSWORD],
  school: ["ecole-gardien-test.heritia.org", local.SCHOOL_PASSWORD],
};
const tokens = {};
for (const [label, [identifier, password]] of Object.entries(credentials)) {
  tokens[label] = (await api("/auth/login", "POST", null, { identifier, password })).accessToken;
}

const treasures = (await api("/content/weekly-treasures?currentWeek=true")).items;
const definitions = [
  { author: "super", reviewer: "central", publisher: "super", title: "À la découverte des anciens royaumes — TEST", treasure: "Le Royaume du Kongo — TEST", badge: "Explorateur des royaumes — TEST" },
  { author: "central", reviewer: "super", publisher: "central", title: "Exploration du patrimoine culturel congolais — TEST", treasure: "Les traditions du peuple Kuba — TEST", badge: "Explorateur du patrimoine — TEST" },
  { author: "school", reviewer: "central", publisher: "super", title: "Découverte de notre mémoire collective — TEST", treasure: "Les langues de notre patrimoine — TEST", badge: "Gardien de la mémoire scolaire — TEST" },
];

for (const definition of definitions) {
  let item = (await api("/admin/expeditions", "GET", tokens.super)).items.find((record) => record.title === definition.title);
  if (!item) {
    const imageUrl = treasures.find((treasure) => treasure.title === definition.treasure)?.imageUrl;
    if (!imageUrl) throw new Error(`Image de ${definition.treasure} absente.`);
    const draft = {
      title: definition.title,
      subtitle: "Parcours fictif de validation fonctionnelle HERITIA",
      description: `DÉMONSTRATION DE TEST. Parcours de découverte consacré à ${definition.title.replace(" — TEST", "").toLowerCase()}. Les contenus et évaluations sont fictifs et servent à vérifier la progression du joueur.`,
      coverName: definition.treasure,
      coverImages: [imageUrl],
      category: "Patrimoine culturel",
      type: "Parcours pédagogique",
      difficulty: "BEGINNER",
      estimatedDuration: "15 minutes",
      registrationStart: "2026-12-01",
      registrationEnd: "2026-12-04",
      startDate: "2026-12-05",
      endDate: "2027-01-31",
      location: "République démocratique du Congo",
      mode: "REMOTE",
      participantLimit: 100,
      audience: definition.author === "school" ? "Élèves affiliés à l'école de test" : "Tout joueur HERITIA",
      prerequisites: { minimumLevel: 1, institutionMembership: definition.author === "school" },
      steps: [
        {
          id: `${definition.author}-orientation`, kind: "orientation",
          title: "Découvrir le parcours", description: "Lire la présentation fictive du thème.",
          content: `TEST. Découvrez le thème : ${definition.title}. Ce texte ne présente pas de faits historiques.`,
          task: "Lire la consigne et poursuivre.", checkpoint: "Présentation lue",
          reward: "Première étape de test franchie",
        },
        {
          id: `${definition.author}-reflection`, kind: "reflection",
          title: "Question de validation", description: "Répondre à une question de test.",
          content: "TEST. Cette étape vérifie la réponse à une question et l'enregistrement de la progression.",
          task: "Indiquer que ce parcours est un contenu fictif de validation.",
          quiz: "Ce parcours est-il un contenu fictif de test ?",
          checkpoint: "Réponse de test enregistrée",
          reward: "Parcours de test terminé",
        },
      ],
      reward: { points: 100, badge: definition.badge, title: "Parcours de test terminé", passportStamp: definition.badge, progression: 100 },
    };
    item = await api("/admin/expeditions", "POST", tokens[definition.author], { data: draft });
  }
  const workflow = [
    ["DRAFT", "submit", definition.author],
    ["SUBMITTED", "start-review", definition.reviewer],
    ["UNDER_REVIEW", "approve", definition.reviewer],
    ["APPROVED", "publish", definition.publisher],
  ];
  for (const [status, action, actor] of workflow) {
    if (item.status === status) {
      item = await api(`/admin/expeditions/${item.id}/${action}`, "POST", tokens[actor], { version: item.version, comment: "Validation du parcours fictif de test." });
      console.log(JSON.stringify({ id: item.id, action, actor, status: item.status }));
    }
  }
  const published = (await api("/content/expeditions")).items.some((record) => record.id === item.id);
  if (item.status !== "PUBLISHED" || !published) throw new Error(`${definition.title}: publication absente (${item.status})`);
  console.log(JSON.stringify({ author: definition.author, id: item.id, title: item.title, status: item.status, published }));
}
