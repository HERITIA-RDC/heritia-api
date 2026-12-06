import type { Request } from "express";
import {
  BadRequestError,
  PayloadTooLargeError,
} from "../../utils/errors.js";
import { MULTIPART_MAX_SIZE_BYTES } from "./document-requirements.js";

/**
 * Lit un multipart avec une limite stricte avant de le confier au parseur
 * FormData natif de Node.js. Cette approche évite d'exposer les fichiers dans
 * un dossier public ou de dépendre d'un second serveur d'upload.
 */
export async function parseMultipartRequest(req: Request): Promise<FormData> {
  const contentType = req.headers["content-type"];
  if (!contentType?.toLowerCase().startsWith("multipart/form-data")) {
    throw new BadRequestError(
      "La requête doit utiliser multipart/form-data.",
      "MULTIPART_REQUIRED",
    );
  }

  const declaredLength = Number(req.headers["content-length"] ?? 0);
  if (declaredLength > MULTIPART_MAX_SIZE_BYTES) {
    throw new PayloadTooLargeError(
      "La demande et ses justificatifs dépassent la taille autorisée.",
      "ADMIN_ACCESS_PAYLOAD_TOO_LARGE",
    );
  }

  const chunks: Buffer[] = [];
  let totalSize = 0;

  for await (const chunk of req) {
    let buffer: Buffer;
    if (Buffer.isBuffer(chunk)) {
      buffer = chunk;
    } else if (chunk instanceof Uint8Array) {
      buffer = Buffer.from(chunk);
    } else if (typeof chunk === "string") {
      buffer = Buffer.from(chunk);
    } else {
      throw new BadRequestError("Corps multipart invalide.", "INVALID_MULTIPART_BODY");
    }

    totalSize += buffer.length;
    if (totalSize > MULTIPART_MAX_SIZE_BYTES) {
      throw new PayloadTooLargeError(
        "La demande et ses justificatifs dépassent la taille autorisée.",
        "ADMIN_ACCESS_PAYLOAD_TOO_LARGE",
      );
    }
    chunks.push(buffer);
  }

  try {
    const response = new Response(Buffer.concat(chunks), {
      headers: { "content-type": contentType },
    });
    return await response.formData();
  } catch {
    throw new BadRequestError("Le formulaire multipart est invalide.", "INVALID_MULTIPART_BODY");
  }
}
