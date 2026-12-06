import type { AdminAccessKind, AdminAccessType } from "../../generated/prisma/client.js";

export type WorkspaceType =
  | "HERITIA"
  | "SCHOOL"
  | "UNIVERSITY"
  | "MUSEUM"
  | "NATIONAL_PARK"
  | "COMMUNITY"
  | "EXPERT";

interface AdminAccessDefinition {
  kind: AdminAccessKind | "CENTRAL";
  label: string;
  publicRegistration: boolean;
  workspaceType: WorkspaceType;
}

export const ADMIN_ACCESS_CATALOG: Record<AdminAccessType, AdminAccessDefinition> = {
  HERITIA_ADMIN: {
    kind: "CENTRAL",
    label: "Administrateur HERITIA",
    publicRegistration: false,
    workspaceType: "HERITIA",
  },
  SCHOOL_ADMIN: {
    kind: "INSTITUTION",
    label: "Administrateur d'école",
    publicRegistration: true,
    workspaceType: "SCHOOL",
  },
  UNIVERSITY_ADMIN: {
    kind: "INSTITUTION",
    label: "Administrateur d'université",
    publicRegistration: true,
    workspaceType: "UNIVERSITY",
  },
  MUSEUM_ADMIN: {
    kind: "INSTITUTION",
    label: "Administrateur de musée",
    publicRegistration: true,
    workspaceType: "MUSEUM",
  },
  NATIONAL_PARK_ADMIN: {
    kind: "INSTITUTION",
    label: "Administrateur de parc national",
    publicRegistration: true,
    workspaceType: "NATIONAL_PARK",
  },
  COMMUNITY_ADMIN: {
    kind: "INSTITUTION",
    label: "Administrateur de communauté",
    publicRegistration: true,
    workspaceType: "COMMUNITY",
  },
  TEACHER: {
    kind: "PROFESSIONAL",
    label: "Enseignant",
    publicRegistration: true,
    workspaceType: "EXPERT",
  },
  RESEARCHER: {
    kind: "PROFESSIONAL",
    label: "Chercheur",
    publicRegistration: true,
    workspaceType: "EXPERT",
  },
  HISTORIAN: {
    kind: "PROFESSIONAL",
    label: "Historien",
    publicRegistration: true,
    workspaceType: "EXPERT",
  },
  ARCHAEOLOGIST: {
    kind: "PROFESSIONAL",
    label: "Archéologue",
    publicRegistration: true,
    workspaceType: "EXPERT",
  },
  HERITAGE_PROFESSIONAL: {
    kind: "PROFESSIONAL",
    label: "Professionnel du patrimoine",
    publicRegistration: true,
    workspaceType: "EXPERT",
  },
  READING_PROFESSIONAL: {
    kind: "PROFESSIONAL",
    label: "Professionnel de la lecture",
    publicRegistration: true,
    workspaceType: "EXPERT",
  },
  HISTORY_CULTURE_PROFESSIONAL: {
    kind: "PROFESSIONAL",
    label: "Professionnel de l'histoire et de la culture",
    publicRegistration: true,
    workspaceType: "EXPERT",
  },
};

const COMMON_PERMISSIONS = [
  "dashboard.read",
  "notifications.read",
  "notifications.update",
  "messages.read",
  "messages.create",
  "settings.read",
  "settings.update",
] as const;

const CONTRIBUTOR_PERMISSIONS = [
  ...COMMON_PERMISSIONS,
  "articles.read",
  "articles.create",
  "articles.update",
  "articles.submit",
  "articles.archive",
  "archives.read",
  "archives.restore",
  "verification.read",
] as const;

const INSTITUTION_PERMISSIONS = [
  ...CONTRIBUTOR_PERMISSIONS,
  "internal-admins.manage",
  "assignments.read",
  "assignments.update",
  "institutions.read",
  "institutions.update",
  "users.read",
  "players.read",
  "communities.read",
  "expeditions.read",
  "expeditions.update",
] as const;

const PLATFORM_PERMISSIONS = [
  ...COMMON_PERMISSIONS,
  "users.read",
  "users.update",
  "institutions.read",
  "institutions.update",
  "verification.read",
  "verification.review",
  "articles.read",
  "articles.create",
  "articles.update",
  "articles.submit",
  "articles.review",
  "articles.approve",
  "articles.publish",
  "articles.archive",
  "archives.read",
  "archives.restore",
  "museum.read",
  "museum.update",
  "parks.read",
  "parks.update",
  "explorer.read",
  "explorer.update",
  "chronology.read",
  "chronology.update",
  "expeditions.read",
  "expeditions.update",
  "expeditions.review",
  "expeditions.approve",
  "expeditions.publish",
  "communities.read",
  "communities.moderate",
  "players.read",
  "players.review",
  "governance.read",
  "assignments.read",
  "assignments.update",
  "moderation.read",
  "moderation.decide",
  "audit.read",
] as const;

export const ADMIN_ACCESS_PERMISSIONS: Record<AdminAccessType, readonly string[]> = {
  HERITIA_ADMIN: [
    ...PLATFORM_PERMISSIONS,
    "roles.read",
    "roles.update",
    "permissions.read",
    "permissions.update",
    "security.manage",
    "governance.manage",
    "assignments.create",
    "internal-admins.manage",
    "articles.delete",
  ],
  SCHOOL_ADMIN: [
    ...INSTITUTION_PERMISSIONS,
    "players.review",
    "education.content.create",
    "education.content.update",
    "education.content.submit",
  ],
  UNIVERSITY_ADMIN: [
    ...INSTITUTION_PERMISSIONS,
    "players.review",
    "research.read",
    "research.create",
    "research.update",
    "research.submit",
  ],
  MUSEUM_ADMIN: [
    ...INSTITUTION_PERMISSIONS,
    "museum.read",
    "museum.collections.create",
    "museum.collections.update",
    "museum.objects.read",
    "museum.objects.create",
    "museum.objects.update",
    "museum.objects.submit",
  ],
  NATIONAL_PARK_ADMIN: [
    ...INSTITUTION_PERMISSIONS,
    "parks.read",
    "parks.update",
    "parks.observations.create",
    "parks.observations.submit",
  ],
  COMMUNITY_ADMIN: [
    ...INSTITUTION_PERMISSIONS,
    "communities.read",
    "communities.moderate",
    "challenges.read",
    "challenges.create",
  ],
  TEACHER: [
    ...CONTRIBUTOR_PERMISSIONS,
    "education.content.create",
    "education.content.update",
    "education.content.submit",
    "expeditions.read",
    "players.read",
  ],
  RESEARCHER: [
    ...CONTRIBUTOR_PERMISSIONS,
    "research.read",
    "research.create",
    "research.update",
    "research.submit",
  ],
  HISTORIAN: CONTRIBUTOR_PERMISSIONS,
  ARCHAEOLOGIST: CONTRIBUTOR_PERMISSIONS,
  HERITAGE_PROFESSIONAL: CONTRIBUTOR_PERMISSIONS,
  READING_PROFESSIONAL: CONTRIBUTOR_PERMISSIONS,
  HISTORY_CULTURE_PROFESSIONAL: CONTRIBUTOR_PERMISSIONS,
};

export function expectedKind(accessType: AdminAccessType): AdminAccessKind | null {
  const kind = ADMIN_ACCESS_CATALOG[accessType].kind;
  return kind === "CENTRAL" ? null : kind;
}

export function roleNameFor(accessType: AdminAccessType): string {
  return accessType;
}
