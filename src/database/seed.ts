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

const pool = new pg.Pool({ connectionString: process.env["DATABASE_URL"] });
const adapter = new PrismaPg(pool);
const prisma = new PrismaClient({ adapter });

// ── Données de référence ──────────────────────────────────────────────────────

const ROLES = [
  { name: "ADMIN", description: "Full platform access" },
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
];

// Rôle → permissions associées
const ROLE_PERMISSIONS: Record<string, string[]> = {
  ADMIN: PERMISSIONS.map((p) => p.name), // Admin a tout
  MODERATOR: ["user:read", "user:ban", "content:read", "community:read", "community:moderate"],
  EDITOR: ["content:read", "content:write", "content:review", "heritage:read", "heritage:write", "community:read", "community:write"],
  CONTRIBUTOR: ["content:read", "content:write", "heritage:read", "community:read", "community:write"],
  LEARNER: ["content:read", "heritage:read", "community:read", "community:write"],
};

// ── Seed ─────────────────────────────────────────────────────────────────────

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
  if (process.env["NODE_ENV"] !== "production") {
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
