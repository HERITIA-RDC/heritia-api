import crypto from "crypto";
import { mkdir, rm, writeFile } from "fs/promises";
import path from "path";
import jwt from "jsonwebtoken";
import { env } from "../../config/env.js";
import {
  BadRequestError,
  ForbiddenError,
  PayloadTooLargeError,
  UnprocessableEntityError,
} from "../../utils/errors.js";
import type { DocumentManifest } from "./admin-access.schema.js";
import {
  DOCUMENT_MAX_FILES,
  DOCUMENT_MAX_SIZE_BYTES,
  type DocumentRequirement,
} from "./document-requirements.js";

const storageRoot = path.resolve(env.ADMIN_ACCESS_DOCUMENT_STORAGE_DIR);
const allowedBrowserMimeTypes = new Set([
  "",
  "application/octet-stream",
  "application/pdf",
  "image/jpeg",
  "image/png",
]);

export interface StoredDocumentInput {
  id: string;
  requirementId: string;
  name: string;
  description: string;
  required: boolean;
  fileName?: string;
  mimeType?: string;
  size?: number;
  sha256?: string;
  storageKey?: string;
  status: "MISSING" | "UPLOADED";
  uploadedAt?: Date;
}

interface ValidatedFile {
  documentId: string;
  requirement: DocumentRequirement;
  file: File;
  buffer: Buffer;
  mimeType: "application/pdf" | "image/jpeg" | "image/png";
  extension: ".pdf" | ".jpg" | ".png";
  sha256: string;
}

function detectFileType(buffer: Buffer): Pick<ValidatedFile, "mimeType" | "extension"> | null {
  if (buffer.subarray(0, 5).toString("ascii") === "%PDF-") {
    return { mimeType: "application/pdf", extension: ".pdf" };
  }
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { mimeType: "image/jpeg", extension: ".jpg" };
  }
  if (
    buffer.length >= 8
    && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  ) {
    return { mimeType: "image/png", extension: ".png" };
  }
  return null;
}

async function validateFile(
  file: File,
  documentId: string,
  requirement: DocumentRequirement,
): Promise<ValidatedFile> {
  if (file.size <= 0) {
    throw new UnprocessableEntityError(
      `Le fichier « ${file.name} » est vide.`,
      "EMPTY_DOCUMENT",
    );
  }
  if (file.size > DOCUMENT_MAX_SIZE_BYTES) {
    throw new PayloadTooLargeError(
      `Le fichier « ${file.name} » dépasse 10 Mo.`,
      "DOCUMENT_TOO_LARGE",
    );
  }
  if (file.name.length > 255 || file.name.includes("\0")) {
    throw new UnprocessableEntityError("Nom de fichier invalide.", "INVALID_DOCUMENT_NAME");
  }
  if (!allowedBrowserMimeTypes.has(file.type.toLowerCase())) {
    throw new UnprocessableEntityError(
      `Le type annoncé pour « ${file.name} » n'est pas autorisé.`,
      "DOCUMENT_TYPE_NOT_ALLOWED",
    );
  }

  const buffer = Buffer.from(await file.arrayBuffer());
  const detected = detectFileType(buffer);
  if (!detected) {
    throw new UnprocessableEntityError(
      `Le contenu de « ${file.name} » n'est ni un PDF, ni une image JPG ou PNG valide.`,
      "DOCUMENT_CONTENT_INVALID",
    );
  }
  const fileName = file.name.toLocaleLowerCase("en");
  const extensionMatches = detected.mimeType === "application/pdf"
    ? fileName.endsWith(".pdf")
    : detected.mimeType === "image/png"
      ? fileName.endsWith(".png")
      : fileName.endsWith(".jpg") || fileName.endsWith(".jpeg");
  if (!extensionMatches) {
    throw new UnprocessableEntityError(
      `L'extension de « ${file.name} » ne correspond pas à son contenu.`,
      "DOCUMENT_EXTENSION_MISMATCH",
    );
  }
  if (
    file.type
    && file.type !== "application/octet-stream"
    && file.type.toLowerCase() !== detected.mimeType
  ) {
    throw new UnprocessableEntityError(
      `Le contenu de « ${file.name} » ne correspond pas à son type déclaré.`,
      "DOCUMENT_MIME_MISMATCH",
    );
  }

  return {
    documentId,
    requirement,
    file,
    buffer,
    ...detected,
    sha256: crypto.createHash("sha256").update(buffer).digest("hex"),
  };
}

export async function storeApplicationDocuments(input: {
  applicationId: string;
  form: FormData;
  manifest: DocumentManifest;
  requirements: readonly DocumentRequirement[];
}): Promise<StoredDocumentInput[]> {
  const manifestByRequirement = new Map(
    input.manifest.map((item) => [item.requirementId, item]),
  );
  if (manifestByRequirement.size !== input.manifest.length) {
    throw new BadRequestError(
      "Le manifeste contient des justificatifs en double.",
      "DUPLICATE_DOCUMENT_REQUIREMENT",
    );
  }
  if (input.manifest.length > DOCUMENT_MAX_FILES) {
    throw new BadRequestError("Trop de justificatifs ont été transmis.", "TOO_MANY_DOCUMENTS");
  }

  const allowedRequirements = new Map(
    input.requirements.map((requirement) => [requirement.id, requirement]),
  );
  for (const item of input.manifest) {
    const requirement = allowedRequirements.get(item.requirementId);
    if (!requirement || item.field !== `documents.${item.requirementId}`) {
      throw new BadRequestError(
        `Le justificatif « ${item.requirementId} » n'est pas attendu pour cette catégorie.`,
        "UNEXPECTED_DOCUMENT_REQUIREMENT",
      );
    }
  }

  const validatedFiles: ValidatedFile[] = [];
  const documentIds = new Map<string, string>();
  for (const requirement of input.requirements) {
    const documentId = crypto.randomUUID();
    documentIds.set(requirement.id, documentId);
    const manifestEntry = manifestByRequirement.get(requirement.id);
    const entry = manifestEntry ? input.form.get(manifestEntry.field) : null;

    if (!manifestEntry || !(entry instanceof File)) {
      if (requirement.required) {
        throw new UnprocessableEntityError(
          `Le justificatif obligatoire « ${requirement.name} » manque.`,
          "REQUIRED_DOCUMENT_MISSING",
        );
      }
      continue;
    }
    validatedFiles.push(await validateFile(entry, documentId, requirement));
  }

  for (const [field, value] of input.form.entries()) {
    if (field.startsWith("documents.") && value instanceof File) {
      const declared = input.manifest.some((item) => item.field === field);
      if (!declared) {
        throw new BadRequestError(
          `Le fichier transmis dans « ${field} » n'est pas déclaré.`,
          "UNDECLARED_DOCUMENT",
        );
      }
    }
  }

  const applicationDirectory = path.join(storageRoot, input.applicationId);
  await mkdir(applicationDirectory, { recursive: true });

  try {
    await Promise.all(validatedFiles.map(async (item) => {
      const filePath = path.join(applicationDirectory, `${item.documentId}${item.extension}`);
      await writeFile(filePath, item.buffer, { flag: "wx" });
    }));
  } catch (error) {
    await rm(applicationDirectory, { recursive: true, force: true });
    throw error;
  }

  const byRequirement = new Map(
    validatedFiles.map((item) => [item.requirement.id, item]),
  );
  return input.requirements.map((requirement) => {
    const stored = byRequirement.get(requirement.id);
    const documentId = documentIds.get(requirement.id);
    if (!documentId) {
      throw new Error("Identifiant documentaire non généré.");
    }
    if (!stored) {
      return {
        id: documentId,
        requirementId: requirement.id,
        name: requirement.name,
        description: requirement.description,
        required: requirement.required,
        status: "MISSING" as const,
      };
    }
    return {
      id: documentId,
      requirementId: requirement.id,
      name: requirement.name,
      description: requirement.description,
      required: requirement.required,
      fileName: stored.file.name,
      mimeType: stored.mimeType,
      size: stored.file.size,
      sha256: stored.sha256,
      storageKey: `${input.applicationId}/${stored.documentId}${stored.extension}`,
      status: "UPLOADED" as const,
      uploadedAt: new Date(),
    };
  });
}

export async function storeReplacementDocument(input: {
  applicationId: string;
  documentId: string;
  reviewRound: number;
  requirement: DocumentRequirement;
  file: File;
}): Promise<Omit<StoredDocumentInput, "id" | "requirementId" | "name" | "description" | "required">> {
  const validated = await validateFile(input.file, input.documentId, input.requirement);
  const storageKey = `${input.applicationId}/${input.documentId}-r${input.reviewRound}${validated.extension}`;
  const filePath = getStoredDocumentPath(storageKey);
  await mkdir(path.dirname(filePath), { recursive: true });
  await writeFile(filePath, validated.buffer, { flag: "wx" });
  return {
    fileName: input.file.name,
    mimeType: validated.mimeType,
    size: input.file.size,
    sha256: validated.sha256,
    storageKey,
    status: "UPLOADED",
    uploadedAt: new Date(),
  };
}

export async function cleanupApplicationDocuments(applicationId: string): Promise<void> {
  await rm(path.join(storageRoot, applicationId), { recursive: true, force: true });
}

export async function removeStoredDocument(storageKey: string): Promise<void> {
  await rm(getStoredDocumentPath(storageKey), { force: true });
}

export function getStoredDocumentPath(storageKey: string): string {
  const resolved = path.resolve(storageRoot, storageKey);
  if (!resolved.startsWith(`${storageRoot}${path.sep}`)) {
    throw new ForbiddenError("Chemin documentaire non autorisé.", "INVALID_DOCUMENT_PATH");
  }
  return resolved;
}

export function createDocumentDownloadToken(documentId: string): string {
  return jwt.sign(
    { documentId, purpose: "admin-access-document" },
    env.JWT_ACCESS_SECRET,
    {
      expiresIn: "5m",
      issuer: "heritia-api",
      audience: "heritia-admin-document",
    },
  );
}

export function verifyDocumentDownloadToken(token: string, documentId: string): void {
  try {
    const payload = jwt.verify(token, env.JWT_ACCESS_SECRET, {
      issuer: "heritia-api",
      audience: "heritia-admin-document",
    });
    if (
      typeof payload === "string"
      || payload["purpose"] !== "admin-access-document"
      || payload["documentId"] !== documentId
    ) {
      throw new Error("Invalid document token");
    }
  } catch {
    throw new ForbiddenError(
      "Le lien de consultation est invalide ou expiré.",
      "DOCUMENT_LINK_INVALID",
    );
  }
}
