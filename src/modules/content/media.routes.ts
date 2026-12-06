import crypto from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { Router, type Request, type RequestHandler } from "express";
import express from "express";
import { authenticate } from "../../middlewares/authenticate.js";
import { requirePermission } from "../../middlewares/requirePermission.js";
import { BadRequestError } from "../../utils/errors.js";
import { sendSuccess } from "../../utils/response.js";

export const mediaDirectory = path.resolve(
  process.env.HERITIA_MEDIA_DIR || path.join(process.cwd(), "media"),
);

const allowedMedia: Readonly<Record<string, { extension: string; maxBytes: number; matches: (bytes: Buffer) => boolean }>> = {
  "image/jpeg": {
    extension: "jpg", maxBytes: 5 * 1024 * 1024,
    matches: (bytes) => bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff,
  },
  "image/png": {
    extension: "png", maxBytes: 5 * 1024 * 1024,
    matches: (bytes) => bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])),
  },
  "image/webp": {
    extension: "webp", maxBytes: 5 * 1024 * 1024,
    matches: (bytes) => bytes.subarray(0, 4).toString() === "RIFF" && bytes.subarray(8, 12).toString() === "WEBP",
  },
  "application/pdf": {
    extension: "pdf", maxBytes: 15 * 1024 * 1024,
    matches: (bytes) => bytes.subarray(0, 5).toString() === "%PDF-",
  },
  "video/mp4": {
    extension: "mp4", maxBytes: 25 * 1024 * 1024,
    matches: (bytes) => bytes.subarray(4, 8).toString() === "ftyp",
  },
};

const router = Router();
const asyncRoute = (
  handler: (req: Request, res: Parameters<RequestHandler>[1]) => Promise<void>,
): RequestHandler => (req, res, next) => {
  void handler(req, res).catch(next);
};

router.post(
  "/",
  authenticate,
  requirePermission("articles.create"),
  express.raw({ type: "*/*", limit: "25mb" }),
  asyncRoute(async (req, res) => {
    const mimeType = req.headers["content-type"]?.split(";")[0]?.toLowerCase() ?? "";
    const rule = allowedMedia[mimeType];
    const bytes: unknown = req.body;
    if (!rule || !Buffer.isBuffer(bytes) || bytes.length === 0
      || bytes.length > rule.maxBytes || !rule.matches(bytes)) {
      throw new BadRequestError(
        "Fichier invalide. Formats acceptés : JPG, PNG, WebP, PDF ou MP4, selon les limites de taille.",
        "INVALID_MEDIA",
      );
    }

    const hash = crypto.createHash("sha256").update(bytes).digest("hex");
    const filename = `${hash}.${rule.extension}`;
    await mkdir(mediaDirectory, { recursive: true });
    try {
      await writeFile(path.join(mediaDirectory, filename), bytes, { flag: "wx", mode: 0o644 });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    }
    sendSuccess(res, { path: `/media/${filename}`, mimeType, size: bytes.length }, undefined, 201);
  }),
);

export { router as mediaRouter };
