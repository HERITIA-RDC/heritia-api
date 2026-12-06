import "dotenv/config";
import { disconnectPrisma, prisma } from "../lib/prisma.js";
import { ensureCulturalPassport, passportInitials } from "../modules/player/passport.service.js";

const apply = process.argv.includes("--apply");

async function main() {
  let cursor: string | undefined;
  let eligible = 0;
  let issued = 0;
  const errors: Array<{ userId: string; reason: string }> = [];

  for (;;) {
    const players = await prisma.playerProfile.findMany({
      where: { mode: "PLAYER", user: { status: "ACTIVE", deletedAt: null, emailVerified: true } },
      select: {
        userId: true,
        firstName: true,
        lastName: true,
        user: { select: { culturalPassport: { select: { passportNumber: true } } } },
      },
      orderBy: { userId: "asc" },
      ...(cursor ? { cursor: { userId: cursor }, skip: 1 } : {}),
      take: 100,
    });
    if (!players.length) break;
    cursor = players.at(-1)!.userId;

    for (const player of players) {
      if (player.user.culturalPassport) continue;
      eligible++;
      try {
        passportInitials(player.firstName, player.lastName);
        if (apply) {
          await ensureCulturalPassport(player.userId);
          issued++;
        }
      } catch (error) {
        errors.push({
          userId: player.userId,
          reason: error instanceof Error ? error.message : String(error),
        });
      }
    }
  }

  process.stdout.write(`${JSON.stringify({ mode: apply ? "apply" : "dry-run", eligible, issued, errors }, null, 2)}\n`);
  if (errors.length) process.exitCode = 1;
}

main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.stack : String(error)}\n`);
  process.exitCode = 1;
}).finally(disconnectPrisma);
