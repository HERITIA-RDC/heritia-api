import { spawn } from "node:child_process";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

const edgePath = process.env.EDGE_PATH
  ?? "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const frontendUrl = process.env.HERITIA_ADMIN_URL ?? "http://127.0.0.1:5173";
const debuggingPort = Number(process.env.CDP_PORT ?? 9333);
const artifactsDirectory = path.resolve(
  process.env.UI_E2E_ARTIFACTS ?? ".ui-e2e-artifacts",
);
const userDataDirectory = path.resolve(`.edge-e2e-${process.pid}`);
const treasureImagePath = process.env.HERITIA_UI_TREASURE_IMAGE;

const accounts = {
  superAdmin: {
    key: "SUPER_ADMIN",
    identifier: process.env.HERITIA_SUPER_ADMIN_IDENTIFIER,
    password: process.env.HERITIA_SUPER_ADMIN_PASSWORD,
    displayName: process.env.HERITIA_SUPER_ADMIN_DISPLAY_NAME,
  },
  heritiaAdmin: {
    key: "HERITIA_ADMIN",
    identifier: process.env.HERITIA_ADMIN_IDENTIFIER,
    password: process.env.HERITIA_ADMIN_PASSWORD,
    displayName: process.env.HERITIA_ADMIN_DISPLAY_NAME,
  },
  schoolAdmin: {
    key: "SCHOOL_ADMIN",
    identifier: process.env.HERITIA_SCHOOL_ADMIN_IDENTIFIER,
    password: process.env.HERITIA_SCHOOL_ADMIN_PASSWORD,
    displayName: process.env.HERITIA_SCHOOL_ADMIN_DISPLAY_NAME ?? "Hubert Akonkwa",
  },
};

for (const account of Object.values(accounts)) {
  if (!account.identifier || !account.password) {
    throw new Error(`Identifiants manquants pour ${account.key}.`);
  }
}

mkdirSync(artifactsDirectory, { recursive: true });

const delay = (duration) => new Promise((resolve) => setTimeout(resolve, duration));
const results = [];
const browserErrors = [];
const networkErrors = [];

function record(account, area, action, status, detail = "") {
  const item = { account, area, action, status, detail };
  results.push(item);
  process.stdout.write(`${status.padEnd(5)} ${account.padEnd(14)} ${area} - ${action}${detail ? ` (${detail})` : ""}\n`);
}

async function waitForEndpoint(url, timeout = 15_000) {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeout) {
    try {
      const response = await fetch(url);
      if (response.ok) return;
    } catch {
      // Le navigateur peut avoir besoin de quelques centaines de millisecondes.
    }
    await delay(150);
  }
  throw new Error(`Le point de contrôle ${url} n'est pas disponible.`);
}

const externalBrowser = process.env.UI_E2E_EXTERNAL_BROWSER === "true";
const browser = externalBrowser
  ? null
  : spawn(edgePath, [
      "--headless=new",
      "--no-sandbox",
      "--disable-gpu",
      "--no-first-run",
      "--no-default-browser-check",
      "--remote-debugging-address=127.0.0.1",
      `--remote-debugging-port=${debuggingPort}`,
      `--user-data-dir=${userDataDirectory}`,
      "about:blank",
    ], {
      stdio: "ignore",
      windowsHide: true,
    });

let socket;
let currentAccount = "SYSTEM";

try {
  await waitForEndpoint(`http://127.0.0.1:${debuggingPort}/json/version`);
  const target = await fetch(
    `http://127.0.0.1:${debuggingPort}/json/new?${encodeURIComponent(`${frontendUrl}/login`)}`,
    { method: "PUT" },
  ).then((response) => response.json());

  socket = new WebSocket(target.webSocketDebuggerUrl);
  const pending = new Map();
  let messageId = 0;

  socket.addEventListener("message", (event) => {
    const message = JSON.parse(event.data);
    if (message.id) {
      const promise = pending.get(message.id);
      if (!promise) return;
      pending.delete(message.id);
      if (message.error) promise.reject(new Error(message.error.message));
      else promise.resolve(message.result);
      return;
    }
    if (message.method === "Runtime.consoleAPICalled" && message.params.type === "error") {
      browserErrors.push({
        account: currentAccount,
        text: message.params.args.map((argument) => argument.value ?? argument.description).join(" "),
      });
    }
    if (message.method === "Network.responseReceived") {
      const { response, type } = message.params;
      if (["Fetch", "XHR"].includes(type) && response.status >= 400) {
        networkErrors.push({
          account: currentAccount,
          status: response.status,
          url: response.url,
        });
      }
    }
  });

  await new Promise((resolve, reject) => {
    socket.addEventListener("open", resolve, { once: true });
    socket.addEventListener("error", reject, { once: true });
  });

  function command(method, params = {}) {
    const id = ++messageId;
    socket.send(JSON.stringify({ id, method, params }));
    return new Promise((resolve, reject) => pending.set(id, { resolve, reject }));
  }

  async function evaluate(expression) {
    const response = await command("Runtime.evaluate", {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (response.exceptionDetails) {
      throw new Error(
        response.exceptionDetails.exception?.description
          ?? response.exceptionDetails.text,
      );
    }
    return response.result.value;
  }

  async function waitFor(expression, timeout = 12_000, message = expression) {
    const startedAt = Date.now();
    while (Date.now() - startedAt < timeout) {
      if (await evaluate(expression)) return;
      await delay(100);
    }
    throw new Error(`Délai dépassé : ${message}`);
  }

  async function navigate(pathname) {
    await command("Page.navigate", { url: `${frontendUrl}${pathname}` });
    await waitFor("document.readyState === 'complete'", 12_000, pathname);
    await delay(100);
  }

  async function setValue(selector, value) {
    await evaluate(`(() => {
      const element = document.querySelector(${JSON.stringify(selector)});
      if (!element) throw new Error('Champ introuvable: ' + ${JSON.stringify(selector)});
      const prototype = element instanceof HTMLSelectElement
        ? HTMLSelectElement.prototype
        : element instanceof HTMLTextAreaElement
          ? HTMLTextAreaElement.prototype
          : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(prototype, 'value').set.call(
        element,
        ${JSON.stringify(String(value))},
      );
      element.dispatchEvent(new Event('input', { bubbles: true }));
      element.dispatchEvent(new Event('change', { bubbles: true }));
    })()`);
  }

  async function clickByText(text, selector = "button") {
    await evaluate(`(() => {
      const expected = ${JSON.stringify(text)}.replace(/[’‘]/g, "'");
      const element = [...document.querySelectorAll(${JSON.stringify(selector)})]
        .find((item) => item.getClientRects().length
          && item.textContent?.replace(/[’‘]/g, "'").replace(/\\s+/g, ' ').trim().includes(expected));
      if (!element) throw new Error('Action introuvable: ' + expected);
      element.click();
    })()`);
  }

  async function confirmMutation() {
    try {
      await waitFor(
        `(() => {
          const dialog = [...document.querySelectorAll('[role="dialog"]')]
            .reverse()
            .find((item) => {
              const labels = [...item.querySelectorAll('button')]
                .map((button) => button.textContent?.trim());
              return item.getClientRects().length
                && !item.querySelector('input,textarea,select')
                && labels.includes('Annuler')
                && labels.some((label) => label && !['Annuler', 'Fermer'].includes(label));
            });
          if (!dialog) return false;
          const button = [...dialog.querySelectorAll('button')]
            .find((item) => item.getClientRects().length
              && !['Annuler', 'Fermer'].includes(item.textContent?.trim() ?? ''));
          if (!button) return false;
          button.click();
          return true;
        })()`,
        5_000,
        "confirmation de l'action",
      );
    } catch (error) {
      const dialogs = await evaluate(`[...document.querySelectorAll('[role="dialog"]')]
        .map((item) => item.textContent?.replace(/\\s+/g, ' ').trim())`);
      throw new Error(`${error.message}\nDialogues: ${JSON.stringify(dialogs)}`);
    }
    await waitFor(
      `![...document.querySelectorAll('[role="dialog"]')].some((dialog) => {
        const labels = [...dialog.querySelectorAll('button')]
          .map((button) => button.textContent?.trim());
        return dialog.getClientRects().length
          && !dialog.querySelector('input,textarea,select')
          && labels.includes('Annuler')
          && labels.some((label) => label && !['Annuler', 'Fermer'].includes(label));
      })`,
      5_000,
      "fermeture de la confirmation",
    );
  }

  async function login(account) {
    currentAccount = account.key;
    await navigate("/login");
    await evaluate("localStorage.clear(); sessionStorage.clear();");
    await navigate("/login");
    await setValue('input[name="identifier"]', account.identifier);
    await setValue('input[name="password"]', account.password);
    await clickByText("Se connecter");
    await waitFor(
      "location.pathname !== '/login' && Boolean(document.querySelector('nav[aria-label=\"Navigation principale\"]'))",
      15_000,
      `connexion ${account.key}`,
    );
    await delay(300);
    const landing = await evaluate("location.pathname");
    record(account.key, "Authentification", "Connexion réelle", "OK", landing);
  }

  async function clickSidebarLink(href) {
    await evaluate(`(() => {
      const link = [...document.querySelectorAll('nav[aria-label="Navigation principale"] a')]
        .find((item) => item.getAttribute('href') === ${JSON.stringify(href)});
      if (!link) throw new Error('Lien sidebar introuvable: ' + ${JSON.stringify(href)});
      link.click();
    })()`);
    await waitFor(`location.pathname === ${JSON.stringify(href)}`, 10_000, href);
    await waitFor("Boolean(document.querySelector('h1'))", 10_000, `titre ${href}`);
    await delay(100);
  }

  async function auditSidebar(account) {
    const links = await evaluate(`[
      ...document.querySelectorAll('nav[aria-label="Navigation principale"] a')
    ].map((link) => ({
      label: link.textContent?.replace(/\\s+/g, ' ').trim(),
      href: link.getAttribute('href'),
    }))`);
    for (const link of links) {
      try {
        await clickSidebarLink(link.href);
        const state = await evaluate(`({
          heading: document.querySelector('h1')?.textContent?.trim() ?? '',
          text: document.body.innerText,
        })`);
        const failureText = [
          "Route not found",
          "Accès refusé",
          "Impossible de charger",
          "Une erreur est survenue",
        ].find((text) => state.text.includes(text));
        if (failureText) throw new Error(failureText);
        record(account.key, "Sidebar", link.label, "OK", state.heading);
      } catch (error) {
        record(account.key, "Sidebar", link.label, "FAIL", error.message);
      }
    }
  }

  async function openMessages() {
    const href = await evaluate(`[
      ...document.querySelectorAll('nav[aria-label="Navigation principale"] a')
    ].find((link) => link.textContent?.includes('Messagerie'))?.getAttribute('href')`);
    if (!href) throw new Error("Lien Messagerie introuvable.");
    await clickSidebarLink(href);
    await waitFor("document.querySelector('h1')?.textContent?.includes('Messagerie')");
  }

  async function openSidebar(label) {
    const href = await evaluate(`[
      ...document.querySelectorAll('nav[aria-label="Navigation principale"] a')
    ].find((link) => link.textContent?.replace(/\\s+/g, ' ').trim() === ${JSON.stringify(label)})?.getAttribute('href')`);
    if (!href) throw new Error(`Section introuvable dans la sidebar : ${label}`);
    await clickSidebarLink(href);
    return href;
  }

  async function clickActionFor(title) {
    await waitFor(
      `![...document.querySelectorAll('[role="menuitem"]')]
        .some((item) => item.getClientRects().length)`,
      3_000,
      "fermeture du menu Actions précédent",
    );
    await evaluate(`(() => {
      const button = [...document.querySelectorAll(
        ${JSON.stringify('button[aria-label="Actions pour ')} + CSS.escape(${JSON.stringify(title)}) + ${JSON.stringify('"]')}
      )].find((item) => item.getClientRects().length);
      if (!button) throw new Error('Menu Actions introuvable pour ' + ${JSON.stringify(title)});
      button.dispatchEvent(new PointerEvent('pointerdown', {
        bubbles: true,
        cancelable: true,
        button: 0,
        pointerId: 1,
        pointerType: 'mouse',
      }));
    })()`);
    await waitFor(
      `[...document.querySelectorAll('button,[role="menuitem"]')]
        .some((item) => item.textContent?.includes('Faire avancer le statut'))`,
      5_000,
      `menu Actions ${title}`,
    );
  }

  async function clickButtonForRecord(title, label) {
    await evaluate(`(() => {
      const title = ${JSON.stringify(title)};
      const label = ${JSON.stringify(label)}.replace(/[’‘]/g, "'");
      const heading = [...document.querySelectorAll('h1,h2,h3,button')]
        .find((item) => item.getClientRects().length && item.textContent?.trim() === title);
      let container = heading;
      while (container) {
        const button = [...container.querySelectorAll('button')]
          .find((item) => item.getClientRects().length
            && item.textContent?.replace(/[’‘]/g, "'").replace(/\\s+/g, ' ').trim().includes(label));
        if (button) {
          button.click();
          return;
        }
        container = container.parentElement;
      }
      throw new Error('Action ' + label + ' introuvable pour ' + title);
    })()`);
  }

  async function waitForRecordStatus(title, statusLabel) {
    await waitFor(`(() => {
      const title = ${JSON.stringify(title)};
      const expected = ${JSON.stringify(statusLabel)}.replace(/[’‘]/g, "'");
      const heading = [...document.querySelectorAll('button,h2,h3')]
        .find((item) => item.getClientRects().length && item.textContent?.trim() === title);
      const container = heading?.closest('tr,article');
      return Boolean(container?.textContent
        ?.replace(/[’‘]/g, "'")
        .replace(/\\s+/g, ' ')
        .includes(expected));
    })()`, 12_000, `${title} - ${statusLabel}`);
  }

  async function setFileInput(selector, filePath) {
    if (!filePath || !existsSync(filePath)) {
      throw new Error(`Fichier de test introuvable : ${filePath ?? 'non configuré'}`);
    }
    const document = await command("DOM.getDocument", { depth: -1, pierce: true });
    const node = await command("DOM.querySelector", {
      nodeId: document.root.nodeId,
      selector,
    });
    if (!node.nodeId) throw new Error(`Champ fichier introuvable : ${selector}`);
    await command("DOM.setFileInputFiles", {
      nodeId: node.nodeId,
      files: [filePath],
    });
  }

  async function createAndPublishTreasure(title) {
    await openSidebar("Trésors de la semaine");
    const prepareAvailable = await evaluate(`[...document.querySelectorAll('button')]
      .some((item) => item.getClientRects().length && item.textContent?.includes('Préparer mon trésor'))`);
    if (!prepareAvailable) {
      const draftTitle = await evaluate(`(() => {
        const publish = [...document.querySelectorAll('button')]
          .find((item) => item.getClientRects().length && item.textContent?.trim().includes('Publier'));
        if (!publish) return null;
        let container = publish.parentElement;
        while (container && !container.querySelector('h3')) container = container.parentElement;
        return container?.querySelector('h3')?.textContent?.trim() ?? null;
      })()`);
      if (!draftTitle) {
        record(currentAccount, "Trésors", "Création et publication", "SKIP", "Un trésor publié existe déjà pour ce compte");
        return;
      }
      await clickButtonForRecord(draftTitle, "Publier");
      await confirmMutation();
      await waitFor("document.body.innerText.includes('Voir dans HERITIA Web')", 15_000, draftTitle);
      record(currentAccount, "Trésors", "Publication HERITIA Web du brouillon existant", "OK", draftTitle);
      return;
    }
    await clickByText("Préparer mon trésor");
    await waitFor("Boolean(document.querySelector('#treasure-title'))");
    const values = [
      ['#treasure-title', title],
      ['#treasure-description', "Une courte découverte documentée issue de la mémoire congolaise et préparée pour HERITIA."],
      ['#treasure-story', "Ce récit de validation rappelle le rôle des écoles dans la conservation, la transmission et la vérification des connaissances culturelles congolaises."],
      ['#treasure-date', "2026-11-20"],
      ['#treasure-place', "Kinshasa, RDC"],
      ['#treasure-reference', "Archives pédagogiques de l'École Gardien de la Mémoire Congolaise, 2026"],
    ];
    for (const [selector, value] of values) await setValue(selector, value);
    await setFileInput('#treasure-image', treasureImagePath);
    await waitFor("Boolean(document.querySelector('img[alt=\"Aperçu du trésor\"]'))", 8_000, "aperçu du trésor");
    await evaluate("document.querySelector('form:has(#treasure-title)').requestSubmit()");
    await confirmMutation();
    await delay(500);
    await navigate(await evaluate("location.pathname"));
    await waitFor(`document.body.innerText.includes(${JSON.stringify(title)})`, 20_000, title);
    await clickButtonForRecord(title, "Publier");
    await confirmMutation();
    await waitFor(`document.body.innerText.includes(${JSON.stringify(title)}) && document.body.innerText.includes('Voir dans HERITIA Web')`, 15_000, title);
    record(currentAccount, "Trésors", "Création et publication HERITIA Web", "OK", title);
  }

  async function testSettings() {
    await openSidebar("Paramètres");
    const categories = await evaluate(`[...document.querySelectorAll('nav[aria-label="Catégories de paramètres"] button')]
      .filter((item) => item.getClientRects().length)
      .map((item) => item.textContent?.replace(/\\s+/g, ' ').trim())`);
    for (const category of categories) {
      await clickByText(category, 'nav[aria-label="Catégories de paramètres"] button');
      await delay(50);
      record(currentAccount, "Paramètres", `Section ${category}`, "OK");
    }
    if (categories.includes("Notifications")) {
      await clickByText("Notifications", 'nav[aria-label="Catégories de paramètres"] button');
      await waitFor("Boolean(document.querySelector('input[name=\"notificationWorkflow\"]'))");
      await evaluate("document.querySelector('input[name=\"notificationWorkflow\"]').click()");
      await evaluate("document.querySelector('form:has(input[name=\"notificationWorkflow\"])').requestSubmit()");
      await confirmMutation();
      await delay(150);
      await evaluate("document.querySelector('input[name=\"notificationWorkflow\"]').click()");
      await evaluate("document.querySelector('form:has(input[name=\"notificationWorkflow\"])').requestSubmit()");
      await confirmMutation();
      await delay(150);
      record(currentAccount, "Paramètres", "Enregistrer et restaurer les préférences", "OK");
    }
  }

  async function markAllNotifications() {
    await openSidebar("Notifications");
    const available = await evaluate(`(() => {
      const button = [...document.querySelectorAll('button')]
        .find((item) => item.getClientRects().length && item.textContent?.includes('Tout marquer comme lu'));
      return button ? !button.disabled : false;
    })()`);
    if (!available) {
      record(currentAccount, "Notifications", "Tout marquer comme lu", "SKIP", "Aucune notification disponible");
      return;
    }
    await clickByText("Tout marquer comme lu");
    await confirmMutation();
    await delay(200);
    record(currentAccount, "Notifications", "Tout marquer comme lu", "OK");
  }

  async function createAndPublishGeneric(label, domain, primaryAction, title) {
    await openSidebar(label);
    await clickByText(primaryAction);
    await waitFor(`Boolean(document.querySelector('#${domain}-title'))`);
    await setValue(`#${domain}-title`, title);
    await setValue(`#${domain}-detail`, `Validation fonctionnelle du module ${label} depuis l'interface Admin HERITIA.`);
    await evaluate(`document.querySelector('form:has(#${domain}-title)').requestSubmit()`);
    await confirmMutation();
    await waitFor(`document.body.innerText.includes(${JSON.stringify(title)})`, 12_000, title);
    for (const status of ["Soumis", "En examen", "Approuvé", "Publié"]) {
      await clickActionFor(title);
      await clickByText("Faire avancer le statut", '[role="menuitem"]');
      await confirmMutation();
      await waitForRecordStatus(title, status);
    }
    record(currentAccount, label, "Création et cycle jusqu'à publication", "OK", title);
  }

  async function createAndSubmitArticle(title) {
    await openSidebar("Contenus");
    await clickByText("Créer un article");
    await waitFor("Boolean(document.querySelector('#articles-title'))");
    await setValue('#articles-title', title);
    await setValue('#articles-category', "Histoire");
    await setValue('#articles-detail', "Article de validation consacré à la transmission de la mémoire congolaise par les écoles.");
    await evaluate("document.querySelector('form:has(#articles-title)').requestSubmit()");
    await confirmMutation();
    await waitFor(`document.body.innerText.includes(${JSON.stringify(title)}) && !document.querySelector('#articles-title')`, 12_000, title);
    await clickActionFor(title);
    await clickByText("Faire avancer le statut", '[role="menuitem"]');
    await confirmMutation();
    await waitForRecordStatus(title, "Soumis");
    record(currentAccount, "Articles", "Création et soumission depuis l'École", "OK", title);
  }

  async function createAndSubmitContribution(title) {
    await openSidebar("Contributions");
    await clickByText("Nouvelle contribution");
    await waitFor("Boolean(document.querySelector('input[name=\"title\"]'))");
    await setValue('input[name="title"]', title);
    await setValue('input[name="category"]', "Patrimoine et éducation");
    await setValue('textarea[name="shortDescription"]', "Une ressource pédagogique de validation sur la mémoire culturelle congolaise.");
    await setValue('textarea[name="fullDescription"]', "Cette contribution est créée depuis l'interface École afin de valider le circuit complet de rédaction, de soumission, d'examen, d'approbation et de publication HERITIA.");
    await setValue('textarea[name="sources"]', "Archives pédagogiques de l'École Gardien de la Mémoire Congolaise");
    await setValue('textarea[name="references"]', "Dossier institutionnel de validation 2026");
    await evaluate("document.querySelector('form:has(input[name=\"title\"])').requestSubmit()");
    await confirmMutation();
    await waitFor("location.pathname.includes('/contributions/') && !location.pathname.endsWith('/new')", 15_000, title);
    await waitFor(`document.body.innerText.includes(${JSON.stringify(title)})`);
    await clickByText("Soumettre à HERITIA");
    await confirmMutation();
    await delay(250);
    record(currentAccount, "Contributions", "Création et soumission depuis l'École", "OK", title);
  }

  async function createAndSubmitExpedition(title) {
    await openSidebar("Expéditions");
    await clickByText("Nouvelle expédition");
    await waitFor("Boolean(document.querySelector('#exp-title'))");
    const fields = [
      ['#exp-title', title],
      ['#exp-subtitle', "Parcours pédagogique de validation HERITIA"],
      ['#exp-category', "Mémoire congolaise"],
      ['#exp-location', "Kinshasa"],
      ['#exp-duration', "2 h 30"],
      ['#exp-audience', "Élèves et enseignants"],
      ['#exp-limit', "30"],
      ['#exp-description', "Parcours de validation créé depuis l'interface École pour tester toutes les étapes du cycle de publication."],
      ['#reg-start', "2027-01-01"],
      ['#reg-end', "2027-01-05"],
      ['#exp-start', "2027-01-10"],
      ['#exp-end', "2027-01-12"],
    ];
    for (const [selector, value] of fields) await setValue(selector, value);
    await evaluate("document.querySelector('form:has(#exp-title)').requestSubmit()");
    await confirmMutation();
    await waitFor("location.pathname.includes('/expeditions/') && !location.pathname.endsWith('/new')", 20_000, title);
    await waitFor(`document.body.innerText.includes(${JSON.stringify(title)})`);
    await clickByText("Soumettre à HERITIA");
    await confirmMutation();
    await delay(250);
    record(currentAccount, "Expéditions", "Création et soumission depuis l'École", "OK", title);
  }

  async function validateArticle(title) {
    await openSidebar("Articles");
    await waitFor(`document.body.innerText.includes(${JSON.stringify(title)})`, 12_000, title);
    for (const status of ["En examen", "Approuvé", "Publié"]) {
      await clickActionFor(title);
      await clickByText("Faire avancer le statut", '[role="menuitem"]');
      await confirmMutation();
      await waitForRecordStatus(title, status);
    }
    record(currentAccount, "Articles", "Examen, approbation et publication", "OK", title);
  }

  async function validateContribution(title) {
    await openSidebar("Contributions");
    await setValue('input[aria-label="Rechercher des contributions"]', title);
    await waitFor(`document.body.innerText.includes(${JSON.stringify(title)})`, 12_000, title);
    await clickButtonForRecord(title, "Voir le détail");
    await waitFor(`document.querySelector('h1')?.textContent?.includes(${JSON.stringify(title)})`, 12_000, title);
    for (const action of ["Commencer l'examen", "Approuver", "Publier officiellement"]) {
      await clickByText(action);
      await confirmMutation();
      await delay(250);
    }
    record(currentAccount, "Contributions", "Examen, approbation et publication", "OK", title);
  }

  async function validateExpedition(title) {
    await openSidebar("Expéditions");
    await setValue('input[aria-label="Rechercher une expédition"]', title);
    await waitFor(`document.body.innerText.includes(${JSON.stringify(title)})`, 12_000, title);
    for (const action of ["Commencer l'examen", "Approuver", "Publier"]) {
      await clickButtonForRecord(title, action);
      await confirmMutation();
      await delay(250);
    }
    record(currentAccount, "Expéditions", "Examen, approbation et publication", "OK", title);
  }

  async function sendMessage(account, recipientName, subject, body) {
    await openMessages();
    await clickByText("Nouveau message");
    await waitFor("Boolean(document.querySelector('select[name=\"recipientId\"]'))");
    const recipient = await evaluate(`(() => {
      const expected = ${JSON.stringify(recipientName)}.toLocaleLowerCase('fr');
      const select = document.querySelector('select[name="recipientId"]');
      const options = [...select.options];
      const option = options.find((item) => item.textContent.toLocaleLowerCase('fr').includes(expected));
      return option ? { value: option.value, text: option.textContent } : {
        value: options[0]?.value,
        text: options[0]?.textContent,
      };
    })()`);
    if (!recipient.value) {
      throw new Error(`Aucun destinataire disponible pour ${account.key}.`);
    }
    await setValue('select[name="recipientId"]', recipient.value);
    await setValue('input[name="subject"]', subject);
    await setValue('textarea[name="body"]', body);
    await setValue('select[name="priority"]', "HIGH");
    await evaluate("document.querySelector('form:has(select[name=\"recipientId\"])').requestSubmit()");
    await confirmMutation();
    try {
      await waitFor(
        `!document.querySelector('select[name="recipientId"]')`,
        12_000,
        `envoi ${subject}`,
      );
    } catch (error) {
      const diagnostic = await evaluate(`({
        alerts: [...document.querySelectorAll('[role="alert"]')]
          .map((item) => item.textContent?.replace(/\\s+/g, ' ').trim())
          .filter(Boolean),
        page: document.body.innerText.slice(-2500),
      })`);
      throw new Error(`${error.message}\n${JSON.stringify(diagnostic, null, 2)}`);
    }
    record(account.key, "Messagerie", `Envoyer à ${recipient.text}`, "OK", subject);
  }

  async function verifyIncoming(account, subject, replyText) {
    const notificationsHref = await evaluate(`[
      ...document.querySelectorAll('nav[aria-label="Navigation principale"] a')
    ].find((link) => link.textContent?.includes('Notifications'))?.getAttribute('href')`);
    await clickSidebarLink(notificationsHref);
    await waitFor(
      `document.body.innerText.includes(${JSON.stringify(subject)})`,
      12_000,
      `notification ${subject}`,
    );
    record(account.key, "Notifications", "Notification de message reçue", "OK", subject);

    await openMessages();
    await waitFor(`document.body.innerText.includes(${JSON.stringify(subject)})`, 12_000, subject);
    await evaluate(`(() => {
      const subject = ${JSON.stringify(subject)};
      const button = [...document.querySelectorAll('button')]
        .find((item) => item.textContent?.includes(subject));
      if (!button) throw new Error('Conversation introuvable');
      button.click();
    })()`);
    await waitFor("Boolean(document.querySelector('textarea[name=\"reply\"]'))");
    await confirmMutation();
    await delay(150);
    await setValue('textarea[name="reply"]', replyText);
    await evaluate("document.querySelector('form:has(textarea[name=\"reply\"])').requestSubmit()");
    await confirmMutation();
    await waitFor(`document.body.innerText.includes(${JSON.stringify(replyText)})`, 12_000, replyText);
    record(account.key, "Messagerie", "Réception et réponse", "OK", subject);
  }

  async function captureResponsive(account) {
    await openMessages();
    const viewports = [
      { name: "mobile", width: 390, height: 844 },
      { name: "tablet", width: 820, height: 1180 },
      { name: "desktop", width: 1440, height: 1000 },
    ];
    for (const viewport of viewports) {
      await command("Emulation.setDeviceMetricsOverride", {
        width: viewport.width,
        height: viewport.height,
        deviceScaleFactor: 1,
        mobile: viewport.width < 600,
      });
      await delay(100);
      const layout = await evaluate(`({
        bodyWidth: document.body.scrollWidth,
        viewportWidth: window.innerWidth,
        headingVisible: Boolean(document.querySelector('h1')?.getClientRects().length),
      })`);
      const screenshot = await command("Page.captureScreenshot", {
        format: "png",
        captureBeyondViewport: false,
      });
      writeFileSync(
        path.join(artifactsDirectory, `${account.key}-${viewport.name}-messages.png`),
        Buffer.from(screenshot.data, "base64"),
      );
      const overflow = layout.bodyWidth > layout.viewportWidth + 2;
      record(
        account.key,
        "Responsive",
        `Messagerie ${viewport.name}`,
        !overflow && layout.headingVisible ? "OK" : "FAIL",
        `${layout.bodyWidth}/${layout.viewportWidth}`,
      );
    }
    await command("Emulation.clearDeviceMetricsOverride");
  }

  await command("Runtime.enable");
  await command("Page.enable");
  await command("Network.enable");
  await command("DOM.enable");

  const runId = new Date().toISOString().replace(/[-:.TZ]/g, "").slice(0, 14);
  const schoolSubject = `E2E UI École vers HERITIA ${runId}`;
  const adminSubject = `E2E UI HERITIA vers Super Admin ${runId}`;
  const superSubject = `E2E UI Super Admin vers École ${runId}`;
  const articleTitle = `Article UI Mémoire ${runId}`;
  const contributionTitle = `Contribution UI Mémoire ${runId}`;
  const expeditionTitle = `Expédition UI Mémoire ${runId}`;
  const treasureTitle = `Trésor UI Mémoire ${runId}`;

  await login(accounts.schoolAdmin);
  await auditSidebar(accounts.schoolAdmin);
  await sendMessage(
    accounts.schoolAdmin,
    accounts.heritiaAdmin.displayName ?? "HERITIA",
    schoolSubject,
    "Message de validation envoyé depuis le formulaire réel de l'interface École.",
  );
  await captureResponsive(accounts.schoolAdmin);
  await createAndSubmitArticle(articleTitle);
  await createAndSubmitContribution(contributionTitle);
  await createAndSubmitExpedition(expeditionTitle);
  await createAndPublishTreasure(treasureTitle);
  await testSettings();

  await login(accounts.heritiaAdmin);
  await verifyIncoming(
    accounts.heritiaAdmin,
    schoolSubject,
    `Réponse HERITIA confirmée ${runId}`,
  );
  await auditSidebar(accounts.heritiaAdmin);
  await validateArticle(articleTitle);
  await validateContribution(contributionTitle);
  await validateExpedition(expeditionTitle);
  await createAndPublishGeneric("Musée", "museum", "Ajouter au catalogue", `Musée UI ${runId}`);
  await createAndPublishGeneric("Parcs", "parks", "Ajouter une observation", `Parc UI ${runId}`);
  await createAndPublishGeneric("Explorer", "explorer", "Créer un sujet", `Explorer UI ${runId}`);
  await createAndPublishGeneric("Chronologie", "chronology", "Ajouter un événement", `Chronologie UI ${runId}`);
  await testSettings();
  await markAllNotifications();
  await sendMessage(
    accounts.heritiaAdmin,
    accounts.superAdmin.displayName ?? "Super",
    adminSubject,
    "Message de validation envoyé depuis le formulaire réel de l'Admin HERITIA.",
  );

  await login(accounts.superAdmin);
  await verifyIncoming(
    accounts.superAdmin,
    adminSubject,
    `Réponse Super Admin confirmée ${runId}`,
  );
  await auditSidebar(accounts.superAdmin);
  await testSettings();
  await markAllNotifications();
  await sendMessage(
    accounts.superAdmin,
    accounts.schoolAdmin.displayName ?? "Hubert",
    superSubject,
    "Message de validation envoyé depuis le formulaire réel du Super Admin.",
  );

  await login(accounts.schoolAdmin);
  await verifyIncoming(
    accounts.schoolAdmin,
    superSubject,
    `Réponse École confirmée ${runId}`,
  );

  const failed = results.filter((item) => item.status === "FAIL");
  const relevantNetworkErrors = networkErrors.filter(({ status, url }) =>
    status !== 401 && !url.endsWith("/admin/events")
  );
  const report = {
    generatedAt: new Date().toISOString(),
    totals: {
      checks: results.length,
      passed: results.length - failed.length,
      failed: failed.length,
    },
    results,
    browserErrors,
    networkErrors: relevantNetworkErrors,
  };
  writeFileSync(
    path.join(artifactsDirectory, "report.json"),
    `${JSON.stringify(report, null, 2)}\n`,
  );
  process.stdout.write(`SUMMARY ${JSON.stringify(report.totals)}\n`);
  if (failed.length || browserErrors.length || relevantNetworkErrors.length) {
    process.exitCode = 1;
  }
} finally {
  if (socket?.readyState === WebSocket.OPEN) socket.close();
  browser?.kill();
  await delay(300);
  if (!externalBrowser) {
    try {
      rmSync(userDataDirectory, { recursive: true, force: true });
    } catch {
      // Les processus enfants Edge peuvent finir leur nettoyage un peu plus tard.
    }
  }
}
