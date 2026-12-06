import crypto from "node:crypto";
import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { mediaDirectory } from "../content/media.routes.js";
import {
  BadRequestError,
  ConflictError,
  PayloadTooLargeError,
} from "../../utils/errors.js";
import { prisma } from "../../lib/prisma.js";
import { playerPersonalProfile } from "./player-personal.service.js";
import { requirePlayer } from "./player.service.js";

const photoDirectory = path.join(mediaDirectory, "player-photos");
const maxPhotoBytes = 3 * 1024 * 1024;
const inputFormats = {
  "image/jpeg": "jpeg",
  "image/png": "png",
  "image/webp": "webp",
} as const;

async function removeOwnedPhoto(url: string | null): Promise<void> {
  const match = /^\/media\/player-photos\/([a-f0-9-]+\.(?:jpg|png|webp))$/.exec(url ?? "");
  if (match) await rm(path.join(photoDirectory, match[1]!), { force: true });
}

export async function savePlayerPhoto(userId: string, form: FormData) {
  const player = await requirePlayer(userId);
  if (!player.user.profile) throw new BadRequestError("Profil du joueur introuvable.");
  const file = form.get("photo");
  if (!(file instanceof File)) {
    throw new BadRequestError("Une photo est requise.", "PHOTO_REQUIRED");
  }
  if (file.size === 0 || file.size > maxPhotoBytes) {
    throw new PayloadTooLargeError("La photo doit peser moins de 3 Mo.", "PHOTO_SIZE_INVALID");
  }
  const bytes = Buffer.from(await file.arrayBuffer());
  const expectedFormat = inputFormats[file.type.toLowerCase() as keyof typeof inputFormats];
  if (!expectedFormat) {
    throw new BadRequestError("Photo JPG, PNG ou WebP invalide.", "PHOTO_INVALID");
  }
  let photoBytes: Buffer;
  try {
    const image = sharp(bytes, { failOn: "error", limitInputPixels: 16_000_000 });
    const metadata = await image.metadata();
    if (metadata.format !== expectedFormat || !metadata.width || !metadata.height
      || (metadata.pages ?? 1) !== 1) {
      throw new Error("Image format or dimensions invalid");
    }
    photoBytes = await image.rotate().resize({ width: 1024, height: 1024,
      fit: "inside", withoutEnlargement: true }).webp({ quality: 82 }).toBuffer();
    if (photoBytes.length === 0 || photoBytes.length > maxPhotoBytes) {
      throw new Error("Processed image size invalid");
    }
  } catch {
    throw new BadRequestError("Photo JPG, PNG ou WebP invalide.", "PHOTO_INVALID");
  }

  const filename = `${crypto.randomUUID()}.webp`;
  const filePath = path.join(photoDirectory, filename);
  const photoUrl = `/media/player-photos/${filename}`;
  await mkdir(photoDirectory, { recursive: true });
  await writeFile(filePath, photoBytes, { flag: "wx", mode: 0o600 });
  try {
    const updated = await prisma.profile.updateMany({
      where: { userId, avatarUrl: player.user.profile.avatarUrl },
      data: { avatarUrl: photoUrl, profileImageKind: "PHOTO" },
    });
    if (!updated.count) throw new ConflictError("La photo a changé. Rechargez le profil.", "PHOTO_CHANGED");
  } catch (error) {
    await rm(filePath, { force: true });
    throw error;
  }
  await removeOwnedPhoto(player.user.profile.avatarUrl);
  return playerPersonalProfile(userId);
}

export async function removePlayerPhoto(userId: string) {
  const player = await requirePlayer(userId);
  if (!player.user.profile) throw new BadRequestError("Profil du joueur introuvable.");
  if (!player.user.profile.avatarUrl) return playerPersonalProfile(userId);
  const updated = await prisma.profile.updateMany({
    where: { userId, avatarUrl: player.user.profile.avatarUrl },
    data: {
      avatarUrl: null,
      profileImageKind: player.user.profile.heritiaAvatarId ? "HERITIA" : null,
    },
  });
  if (!updated.count) throw new ConflictError("La photo a changé. Rechargez le profil.", "PHOTO_CHANGED");
  await removeOwnedPhoto(player.user.profile.avatarUrl);
  return playerPersonalProfile(userId);
}
