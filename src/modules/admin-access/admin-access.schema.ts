import { z } from "zod";
import { BadRequestError } from "../../utils/errors.js";
import { passwordSchema } from "../auth/password-policy.js";

export const adminAccessTypeSchema = z.enum([
  "HERITIA_ADMIN",
  "SCHOOL_ADMIN",
  "UNIVERSITY_ADMIN",
  "MUSEUM_ADMIN",
  "NATIONAL_PARK_ADMIN",
  "COMMUNITY_ADMIN",
  "TEACHER",
  "RESEARCHER",
  "HISTORIAN",
  "ARCHAEOLOGIST",
  "HERITAGE_PROFESSIONAL",
  "READING_PROFESSIONAL",
  "HISTORY_CULTURE_PROFESSIONAL",
]);

const administrativeIdentifierSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(
    /^[a-z0-9](?:[a-z0-9-]{1,61}[a-z0-9])?\.heritia\.org$/,
    "L'identifiant administratif doit respecter le format nom-autorise.heritia.org.",
  )
  .refine((identifier) => {
    const base = identifier.slice(0, -".heritia.org".length);
    return !new Set([
      "admin",
      "api",
      "app",
      "auth",
      "heritia",
      "mail",
      "root",
      "security",
      "support",
      "system",
      "www",
    ]).has(base);
  }, "Cet identifiant administratif est réservé.");

const commonApplicationSchema = z.object({
  accessType: adminAccessTypeSchema,
  administrativeIdentifier: administrativeIdentifierSchema,
  password: passwordSchema,
  confirmPassword: z.string(),
}).refine(
  (value) => value.password === value.confirmPassword,
  {
    message: "Les deux mots de passe ne correspondent pas.",
    path: ["confirmPassword"],
  },
);

export const institutionApplicationSchema = commonApplicationSchema.extend({
  organizationName: z.string().trim().min(2).max(180),
  description: z.string().trim().min(20).max(1_000),
  country: z.string().trim().min(2).max(100),
  city: z.string().trim().min(2).max(100),
  address: z.string().trim().min(4).max(300),
  officialEmail: z.string().trim().email().toLowerCase(),
  phone: z.string().trim().min(6).max(30),
  website: z.union([z.string().trim().url(), z.literal("")]).optional(),
  representativeFirstName: z.string().trim().min(2).max(80),
  representativeLastName: z.string().trim().min(2).max(80),
});

export const professionalApplicationSchema = commonApplicationSchema.extend({
  firstName: z.string().trim().min(2).max(80),
  lastName: z.string().trim().min(2).max(80),
  email: z.string().trim().email().toLowerCase(),
  phone: z.string().trim().min(6).max(30),
  specialization: z.string().trim().min(2).max(180),
  currentRole: z.string().trim().min(2).max(180),
  affiliationMode: z.enum(["registered", "external", "independent"]),
  institutionId: z.string().trim().optional(),
  institutionName: z.string().trim().max(180).optional(),
  experienceYears: z.coerce.number().int().min(0).max(80),
  qualifications: z.string().trim().min(10).max(1_200),
}).superRefine((value, context) => {
  if (value.affiliationMode === "registered" && !value.institutionId) {
    context.addIssue({
      code: "custom",
      message: "Une institution HERITIA vérifiée doit être sélectionnée.",
      path: ["institutionId"],
    });
  }
  if (value.affiliationMode === "external" && !value.institutionName) {
    context.addIssue({
      code: "custom",
      message: "Le nom de l'institution externe est requis.",
      path: ["institutionName"],
    });
  }
});

export const documentManifestSchema = z.array(z.object({
  requirementId: z.string().regex(/^[a-z][a-z0-9-]{2,80}$/),
  name: z.string().trim().min(2).max(180),
  required: z.boolean(),
  field: z.string().regex(/^documents\.[a-z][a-z0-9-]{2,80}$/),
})).max(10);

export const applicationDecisionSchema = z.object({
  decision: z.enum(["APPROVE", "REQUEST_REVISION", "REJECT", "SUSPEND"]),
  note: z.string().trim().max(1_200).optional(),
}).superRefine((value, context) => {
  if (value.decision !== "APPROVE" && (!value.note || value.note.length < 10)) {
    context.addIssue({
      code: "custom",
      message: "Une observation d'au moins 10 caractères est requise.",
      path: ["note"],
    });
  }
});

export const documentDecisionSchema = z.object({
  decision: z.enum(["APPROVE", "REQUEST_REPLACEMENT", "REJECT"]),
  note: z.string().trim().max(800).optional(),
}).superRefine((value, context) => {
  if (value.decision !== "APPROVE" && (!value.note || value.note.length < 10)) {
    context.addIssue({
      code: "custom",
      message: "Une observation d'au moins 10 caractères est requise.",
      path: ["note"],
    });
  }
});

export const applicationListQuerySchema = z.object({
  query: z.string().trim().max(180).optional(),
  kind: z.enum(["INSTITUTION", "PROFESSIONAL"]).optional(),
  status: z.enum([
    "DRAFT",
    "SUBMITTED",
    "UNDER_REVIEW",
    "REVISION_REQUIRED",
    "APPROVED",
    "REJECTED",
    "SUSPENDED",
    "ACTIVE",
  ]).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).default(0),
  sort: z.enum(["asc", "desc"]).default("desc"),
});

export type InstitutionApplicationInput = z.infer<typeof institutionApplicationSchema>;
export type ProfessionalApplicationInput = z.infer<typeof professionalApplicationSchema>;
export type DocumentManifest = z.infer<typeof documentManifestSchema>;
export type ApplicationDecisionInput = z.infer<typeof applicationDecisionSchema>;
export type DocumentDecisionInput = z.infer<typeof documentDecisionSchema>;

function formText(form: FormData, name: string, preserveWhitespace = false): string {
  const value = form.get(name);
  if (typeof value !== "string") return "";
  return preserveWhitespace ? value : value.trim();
}

function commonFormValues(form: FormData): Record<string, string> {
  return {
    accessType: formText(form, "accessType"),
    administrativeIdentifier: formText(form, "administrativeIdentifier"),
    password: formText(form, "password", true),
    confirmPassword: formText(form, "confirmPassword", true),
  };
}

export function parseInstitutionApplication(form: FormData): InstitutionApplicationInput {
  return institutionApplicationSchema.parse({
    ...commonFormValues(form),
    organizationName: formText(form, "organizationName"),
    description: formText(form, "description"),
    country: formText(form, "country"),
    city: formText(form, "city"),
    address: formText(form, "address"),
    officialEmail: formText(form, "officialEmail"),
    phone: formText(form, "phone"),
    website: formText(form, "website"),
    representativeFirstName: formText(form, "representativeFirstName"),
    representativeLastName: formText(form, "representativeLastName"),
  });
}

export function parseProfessionalApplication(form: FormData): ProfessionalApplicationInput {
  return professionalApplicationSchema.parse({
    ...commonFormValues(form),
    firstName: formText(form, "firstName"),
    lastName: formText(form, "lastName"),
    email: formText(form, "email"),
    phone: formText(form, "phone"),
    specialization: formText(form, "specialization"),
    currentRole: formText(form, "currentRole"),
    affiliationMode: formText(form, "affiliationMode"),
    institutionId: formText(form, "institutionId") || undefined,
    institutionName: formText(form, "institutionName") || undefined,
    experienceYears: formText(form, "experienceYears"),
    qualifications: formText(form, "qualifications"),
  });
}

export function parseDocumentManifest(form: FormData): DocumentManifest {
  const raw = formText(form, "documentManifest", true);
  if (!raw) throw new BadRequestError("Le manifeste documentaire est requis.", "DOCUMENT_MANIFEST_REQUIRED");

  try {
    return documentManifestSchema.parse(JSON.parse(raw));
  } catch (error) {
    if (error instanceof z.ZodError) throw error;
    throw new BadRequestError("Le manifeste documentaire est invalide.", "INVALID_DOCUMENT_MANIFEST");
  }
}
