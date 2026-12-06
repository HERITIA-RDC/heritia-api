// ─────────────────────────────────────────────────────────────────────────────
// src/database/seed.ts — Données initiales (rôles, permissions, admin)
// ─────────────────────────────────────────────────────────────────────────────
// Exécuter avec: npm run db:seed
// Idempotent — peut être relancé sans erreur (upsert)
// ─────────────────────────────────────────────────────────────────────────────

import "dotenv/config";
import bcrypt from "bcryptjs";
import { PrismaPg } from "@prisma/adapter-pg";
import pg from "pg";
import { PrismaClient } from "../generated/prisma/client";
import { passwordSchema } from "../modules/auth/password-policy.js";

const pool = new pg.Pool({ connectionString: process.env["DATABASE_URL"] });
const adapter = new PrismaPg(pool);
const prisma = new PrismaClient({ adapter });

// ── Données de référence ──────────────────────────────────────────────────────

const ROLES = [
  { name: "ADMIN", description: "Full platform access" },
  {
    name: "HERITIA_ADMIN",
    description: "Administration opérationnelle de la plateforme HERITIA",
  },
  { name: "MODERATOR", description: "Community moderation" },
  { name: "EDITOR", description: "Content creation and editing" },
  { name: "CONTRIBUTOR", description: "Can submit content for review" },
  { name: "LEARNER", description: "Default role — explore and learn" },
];

const PERMISSIONS = [
  // Utilisateurs
  { name: "user:read", description: "View user profiles" },
  { name: "user:write", description: "Modify user accounts" },
  { name: "user:ban", description: "Suspend or ban users" },
  // Contenu
  { name: "content:read", description: "Read published content" },
  { name: "content:write", description: "Create and edit content" },
  { name: "content:review", description: "Review and approve content" },
  { name: "content:publish", description: "Publish content" },
  { name: "content:archive", description: "Archive and restore content" },
  { name: "content:delete", description: "Delete content" },
  // Héritage
  { name: "heritage:read", description: "View heritage data" },
  { name: "heritage:write", description: "Create and edit heritage data" },
  // Communauté
  { name: "community:read", description: "View community posts" },
  { name: "community:write", description: "Create posts and comments" },
  { name: "community:moderate", description: "Moderate community content" },
  // Administration HERITIA
  { name: "dashboard.read", description: "Consulter le tableau de bord" },
  { name: "notifications.read", description: "Consulter les notifications" },
  { name: "notifications.update", description: "Mettre à jour les notifications" },
  { name: "messages.read", description: "Consulter les messages" },
  { name: "messages.create", description: "Créer des messages" },
  { name: "settings.read", description: "Consulter les paramètres" },
  { name: "settings.update", description: "Mettre à jour les paramètres" },
  { name: "users.read", description: "Consulter les utilisateurs" },
  { name: "users.update", description: "Mettre à jour les utilisateurs" },
  { name: "institutions.read", description: "Consulter les institutions" },
  { name: "institutions.update", description: "Mettre à jour les institutions" },
  { name: "verification.read", description: "Consulter les vérifications" },
  { name: "verification.review", description: "Examiner les vérifications" },
  { name: "articles.read", description: "Consulter les articles" },
  { name: "articles.create", description: "Créer des articles" },
  { name: "articles.update", description: "Mettre à jour les articles" },
  { name: "articles.submit", description: "Soumettre des articles" },
  { name: "articles.review", description: "Examiner les articles" },
  { name: "articles.approve", description: "Approuver les articles" },
  { name: "articles.publish", description: "Publier les articles" },
  { name: "articles.archive", description: "Archiver les articles" },
  { name: "archives.read", description: "Consulter les archives" },
  { name: "archives.restore", description: "Restaurer les archives" },
  { name: "museum.read", description: "Consulter les musées" },
  { name: "museum.update", description: "Mettre à jour les musées" },
  { name: "parks.read", description: "Consulter les parcs" },
  { name: "parks.update", description: "Mettre à jour les parcs" },
  { name: "explorer.read", description: "Consulter l'explorateur" },
  { name: "explorer.update", description: "Mettre à jour l'explorateur" },
  { name: "chronology.read", description: "Consulter la chronologie" },
  { name: "chronology.update", description: "Mettre à jour la chronologie" },
  { name: "expeditions.read", description: "Consulter les expéditions" },
  { name: "expeditions.update", description: "Mettre à jour les expéditions" },
  { name: "expeditions.review", description: "Examiner les expéditions" },
  { name: "expeditions.approve", description: "Approuver les expéditions" },
  { name: "expeditions.publish", description: "Publier les expéditions" },
  { name: "communities.read", description: "Consulter les communautés" },
  { name: "communities.moderate", description: "Modérer les communautés" },
  { name: "players.read", description: "Consulter les joueurs" },
  { name: "players.review", description: "Examiner les affiliations des joueurs" },
  { name: "governance.read", description: "Consulter la gouvernance" },
  { name: "assignments.read", description: "Consulter les affectations" },
  { name: "assignments.update", description: "Mettre à jour les affectations" },
  { name: "moderation.read", description: "Consulter la modération" },
  { name: "moderation.decide", description: "Décider une modération" },
  { name: "audit.read", description: "Consulter le journal d'audit" },
  // Permissions réservées au Super Admin
  { name: "roles.read", description: "Consulter les rôles" },
  { name: "roles.update", description: "Mettre à jour les rôles" },
  { name: "permissions.read", description: "Consulter les permissions" },
  { name: "permissions.update", description: "Mettre à jour les permissions" },
  { name: "security.manage", description: "Administrer la sécurité" },
  { name: "governance.manage", description: "Administrer la gouvernance" },
  { name: "assignments.create", description: "Créer des affectations" },
  { name: "internal-admins.manage", description: "Administrer les comptes internes" },
  { name: "articles.delete", description: "Supprimer définitivement des articles" },
];

const SUPER_ADMIN_ONLY_PERMISSIONS = new Set([
  "roles.read",
  "roles.update",
  "permissions.read",
  "permissions.update",
  "security.manage",
  "governance.manage",
  "assignments.create",
  "internal-admins.manage",
  "articles.delete",
]);

const HERITIA_ADMIN_PERMISSIONS = PERMISSIONS
  .map((permission) => permission.name)
  .filter((permission) => (
    permission.includes(".")
    && !SUPER_ADMIN_ONLY_PERMISSIONS.has(permission)
  ));

// Rôle → permissions associées
const ROLE_PERMISSIONS: Record<string, string[]> = {
  ADMIN: PERMISSIONS.map((p) => p.name), // Admin a tout
  HERITIA_ADMIN: HERITIA_ADMIN_PERMISSIONS,
  MODERATOR: ["user:read", "user:ban", "content:read", "community:read", "community:moderate"],
  EDITOR: ["content:read", "content:write", "content:review", "heritage:read", "heritage:write", "community:read", "community:write"],
  CONTRIBUTOR: ["content:read", "content:write", "heritage:read", "community:read", "community:write"],
  LEARNER: ["content:read", "heritage:read", "community:read", "community:write"],
};

// ── Seed ─────────────────────────────────────────────────────────────────────

interface CentralAccountConfig {
  label: string;
  roleName: "ADMIN" | "HERITIA_ADMIN";
  email: string;
  identifier: string;
  password: string;
  displayName: string;
}

function readCentralAccountConfig(
  prefix: "HERITIA_SUPER_ADMIN" | "HERITIA_ADMIN",
  roleName: CentralAccountConfig["roleName"],
  defaultDisplayName: string,
): CentralAccountConfig | null {
  const email = process.env[`${prefix}_EMAIL`]?.trim().toLowerCase();
  const identifier = process.env[`${prefix}_IDENTIFIER`]?.trim().toLowerCase();
  const password = process.env[`${prefix}_PASSWORD`];
  const displayName = process.env[`${prefix}_DISPLAY_NAME`]?.trim()
    || defaultDisplayName;
  const configuredValues = [email, identifier, password].filter(Boolean);

  if (configuredValues.length === 0) return null;
  if (!email || !identifier || !password) {
    throw new Error(
      `${prefix}: EMAIL, IDENTIFIER et PASSWORD doivent être définis ensemble.`,
    );
  }
  if (!/^[a-z0-9](?:[a-z0-9-]{1,61}[a-z0-9])?\.heritia\.org$/.test(identifier)) {
    throw new Error(`${prefix}_IDENTIFIER doit respecter le format nom.heritia.org.`);
  }

  passwordSchema.parse(password);
  return {
    label: defaultDisplayName,
    roleName,
    email,
    identifier,
    password,
    displayName,
  };
}

async function upsertCentralAccount(config: CentralAccountConfig): Promise<void> {
  const username = config.identifier.slice(0, -".heritia.org".length);
  const [existingEmail, existingProfile] = await Promise.all([
    prisma.user.findUnique({ where: { email: config.email } }),
    prisma.profile.findUnique({ where: { username } }),
  ]);

  if (
    existingEmail
    && existingProfile
    && existingEmail.id !== existingProfile.userId
  ) {
    throw new Error(
      `${config.label}: l'e-mail et l'identifiant appartiennent à deux comptes différents.`,
    );
  }

  const synchronizePassword = process.env["HERITIA_BOOTSTRAP_SYNC_PASSWORDS"]
    ?.trim()
    .toLowerCase() === "true";
  const passwordHash = await bcrypt.hash(config.password, 12);
  const user = existingEmail ?? (existingProfile
    ? await prisma.user.findUniqueOrThrow({
        where: { id: existingProfile.userId },
      })
    : await prisma.user.create({
        data: {
          email: config.email,
          emailVerified: true,
          status: "ACTIVE",
        },
      }));

  await prisma.user.update({
    where: { id: user.id },
    data: {
      email: config.email,
      emailVerified: true,
      status: "ACTIVE",
      deletedAt: null,
    },
  });
  await prisma.profile.upsert({
    where: { userId: user.id },
    update: {
      username,
      displayName: config.displayName,
    },
    create: {
      userId: user.id,
      username,
      displayName: config.displayName,
    },
  });
  await prisma.credential.upsert({
    where: {
      userId_type: {
        userId: user.id,
        type: "PASSWORD",
      },
    },
    update: synchronizePassword ? { passwordHash } : {},
    create: {
      userId: user.id,
      type: "PASSWORD",
      passwordHash,
    },
  });

  const role = await prisma.role.findUniqueOrThrow({
    where: { name: config.roleName },
  });
  await prisma.userRole.upsert({
    where: {
      userId_roleId: {
        userId: user.id,
        roleId: role.id,
      },
    },
    update: {},
    create: {
      userId: user.id,
      roleId: role.id,
    },
  });

  // Les deux comptes centraux n'ont jamais le même niveau de privilège.
  const conflictingRoleName = config.roleName === "ADMIN"
    ? "HERITIA_ADMIN"
    : "ADMIN";
  const conflictingRole = await prisma.role.findUnique({
    where: { name: conflictingRoleName },
  });
  if (conflictingRole) {
    await prisma.userRole.deleteMany({
      where: {
        userId: user.id,
        roleId: conflictingRole.id,
      },
    });
  }

  console.log(`  ✓ ${config.label}: ${config.identifier}`);
}

async function bootstrapCentralAccounts(): Promise<boolean> {
  const accounts = [
    readCentralAccountConfig(
      "HERITIA_SUPER_ADMIN",
      "ADMIN",
      "Super Admin HERITIA",
    ),
    readCentralAccountConfig(
      "HERITIA_ADMIN",
      "HERITIA_ADMIN",
      "Administrateur HERITIA",
    ),
  ].filter((account): account is CentralAccountConfig => Boolean(account));

  if (accounts.length === 0) {
    console.log("  → Aucun compte central configuré dans l'environnement.");
    return false;
  }

  console.log("  → Creating central HERITIA accounts...");
  for (const account of accounts) {
    await upsertCentralAccount(account);
  }
  return true;
}

async function main() {
  console.log("🌱 Seeding database...");

  // 1. Créer les rôles
  console.log("  → Creating roles...");
  for (const role of ROLES) {
    await prisma.role.upsert({
      where: { name: role.name },
      update: { description: role.description },
      create: role,
    });
  }

  // 2. Créer les permissions
  console.log("  → Creating permissions...");
  for (const perm of PERMISSIONS) {
    await prisma.permission.upsert({
      where: { name: perm.name },
      update: { description: perm.description },
      create: perm,
    });
  }

  // 3. Associer permissions aux rôles
  console.log("  → Assigning permissions to roles...");
  for (const [roleName, permNames] of Object.entries(ROLE_PERMISSIONS)) {
    const role = await prisma.role.findUniqueOrThrow({ where: { name: roleName } });
    for (const permName of permNames) {
      const perm = await prisma.permission.findUniqueOrThrow({ where: { name: permName } });
      await prisma.rolePermission.upsert({
        where: { roleId_permissionId: { roleId: role.id, permissionId: perm.id } },
        update: {},
        create: { roleId: role.id, permissionId: perm.id },
      });
    }
  }

  // 4. Créer l'admin par défaut (dev uniquement)
  // Les comptes centraux sont créés uniquement lorsque leurs variables
  // d'environnement sont complètement renseignées.
  const centralAccountsConfigured = await bootstrapCentralAccounts();

  if (
    process.env["NODE_ENV"] !== "production"
    && !centralAccountsConfigured
  ) {
    console.log("  → Creating default admin user (dev only)...");
    const adminRole = await prisma.role.findUniqueOrThrow({ where: { name: "ADMIN" } });
    const passwordHash = await bcrypt.hash("Admin1234!", 10);

    const admin = await prisma.user.upsert({
      where: { email: "admin@heritia.local" },
      update: {},
      create: {
        email: "admin@heritia.local",
        emailVerified: true,
        profile: { create: { username: "admin", displayName: "Admin" } },
        credentials: { create: { type: "PASSWORD", passwordHash } },
      },
    });

    await prisma.userRole.upsert({
      where: { userId_roleId: { userId: admin.id, roleId: adminRole.id } },
      update: {},
      create: { userId: admin.id, roleId: adminRole.id },
    });

    console.log("  ✓ Admin: admin@heritia.local / Admin1234!");
  }

  console.log("✅ Seed completed!");
}

main()
  .catch((err) => {
    console.error("❌ Seed failed:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
    await pool.end();
  });
