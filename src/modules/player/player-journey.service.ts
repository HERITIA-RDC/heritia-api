import { z } from "zod";
import { prisma } from "../../lib/prisma.js";
import { BadRequestError, ForbiddenError } from "../../utils/errors.js";
import {
  getPublishedExpedition,
  listPublishedExpeditions,
} from "../content/docs-expedition.repository.js";
import { requirePlayer } from "./player.service.js";

export const playerJourneyEventSchema = z.object({
  type: z.enum(["start", "step"]),
  expeditionId: z.string().trim().min(1).max(200),
  stepId: z.string().trim().min(1).max(200).optional(),
  answer: z.string().trim().min(1).max(2_000).optional(),
}).strict().superRefine((value, context) => {
  if (value.type === "step" && !value.stepId) {
    context.addIssue({ code: "custom", path: ["stepId"], message: "Étape requise." });
  }
  if (value.type === "start" && value.stepId) {
    context.addIssue({ code: "custom", path: ["stepId"], message: "Étape inattendue." });
  }
  if (value.type === "start" && value.answer) {
    context.addIssue({ code: "custom", path: ["answer"], message: "Réponse inattendue." });
  }
});

type JourneyEventInput = z.infer<typeof playerJourneyEventSchema>;
type Expedition = Record<string, unknown>;

function object(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown> : {};
}

function stepIds(expedition: Expedition): string[] {
  return Array.isArray(expedition["steps"])
    ? expedition["steps"].map((step) => object(step)["id"])
      .filter((id): id is string => typeof id === "string")
    : [];
}

function eventKey(type: "start" | "step", expeditionId: string, stepId?: string) {
  return type === "start" ? `start:${expeditionId}` : `step:${expeditionId}:${stepId}`;
}

export async function playerJourneyState(userId: string) {
  await requirePlayer(userId);
  const records = await prisma.playerJourneyEvent.findMany({
    where: { playerUserId: userId },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
  });
  return {
    startedIds: records.filter((event) => event.type === "start")
      .map((event) => event.expeditionId),
    completedStepIds: [...new Set(records.filter((event) => event.type === "step")
      .flatMap((event) => event.stepId ? [event.stepId] : []))],
    events: records.map((event) => ({
      id: event.id,
      type: event.type,
      expeditionId: event.expeditionId,
      stepId: event.stepId ?? undefined,
      answer: event.answer ?? undefined,
      at: event.createdAt.toISOString(),
    })),
  };
}

export async function playerFragments(userId: string) {
  await requirePlayer(userId);
  const [expeditions, events] = await Promise.all([
    listPublishedExpeditions(),
    prisma.playerJourneyEvent.findMany({
      where: { playerUserId: userId },
      orderBy: { createdAt: "asc" },
    }),
  ]);
  return summarizeFragments(expeditions, events);
}

export function summarizeFragments(
  expeditions: readonly Expedition[],
  events: readonly { type: string; expeditionId: string; stepId: string | null; createdAt: Date }[],
) {
  const publishedIds = new Set(expeditions.map((expedition) => String(expedition["id"] ?? "")));
  const completedSteps = new Set(events.filter((event) => event.type === "step")
    .map((event) => eventKey("step", event.expeditionId, event.stepId ?? undefined)));
  const startedIds = new Set(events.filter((event) => event.type === "start")
    .map((event) => event.expeditionId));
  const completed = (expedition: Expedition): boolean => {
    const id = String(expedition["id"] ?? "");
    const steps = stepIds(expedition);
    return steps.length > 0 && steps.every((stepId) => completedSteps.has(eventKey("step", id, stepId)));
  };

  const items = expeditions.map((expedition) => {
    const expeditionId = String(expedition["id"] ?? "");
    const steps = stepIds(expedition);
    const found = completed(expedition);
    const started = startedIds.has(expeditionId);
    const prerequisite = object(expedition["prerequisites"])["previousExpedition"];
    const prerequisiteId = typeof prerequisite === "string" && prerequisite ? prerequisite : null;
    const previous = expeditions.find((item) => item["id"] === prerequisiteId);
    const locked = !found && !started && Boolean(prerequisiteId && (!previous || !completed(previous)));
    const completedStepCount = steps.filter((stepId) => completedSteps.has(eventKey("step", expeditionId, stepId))).length;
    const stamp = object(expedition["reward"])["passportStamp"];
    const fragmentId = typeof stamp === "string" && stamp.trim() ? stamp : null;
    const foundAt = fragmentId && found ? events.filter((event) => event.type === "step" && event.expeditionId === expeditionId)
      .at(-1)?.createdAt.toISOString() ?? null : null;
    return {
      fragmentId,
      expeditionId,
      title: String(expedition["title"] ?? ""),
      status: !fragmentId || !steps.length ? "UNAVAILABLE" : found ? "FOUND" : locked ? "LOCKED" : "AVAILABLE",
      started,
      completedSteps: completedStepCount,
      totalSteps: steps.length,
      prerequisiteId,
      foundAt,
    };
  });
  const unavailable = [...new Set(events.map((event) => event.expeditionId))]
    .filter((id) => !publishedIds.has(id))
    .map((expeditionId) => ({
      fragmentId: null,
      expeditionId,
      title: null,
      status: "UNAVAILABLE" as const,
      started: startedIds.has(expeditionId),
      completedSteps: 0,
      totalSteps: 0,
      prerequisiteId: null,
      foundAt: null,
    }));
  return { items: [...items, ...unavailable] };
}

export async function recordPlayerJourneyEvent(userId: string, input: JourneyEventInput) {
  const player = await requirePlayer(userId);
  if (player.mode !== "PLAYER") {
    throw new ForbiddenError("Activez le mode joueur pour commencer une expédition.", "PLAYER_MODE_REQUIRED");
  }
  const expedition = await getPublishedExpedition(input.expeditionId);
  const expeditionId = String(expedition["id"] ?? input.expeditionId);
  const steps = stepIds(expedition);
  if (!steps.length) {
    throw new BadRequestError("Cette expédition ne possède aucune étape publiée.", "EXPEDITION_EMPTY");
  }

  if (input.type === "start") {
    const prerequisiteId = object(expedition["prerequisites"])["previousExpedition"];
    if (typeof prerequisiteId === "string" && prerequisiteId) {
      const prerequisite = await getPublishedExpedition(prerequisiteId);
      const prerequisiteSteps = stepIds(prerequisite);
      const completed = await prisma.playerJourneyEvent.count({
        where: {
          playerUserId: userId,
          eventKey: { in: prerequisiteSteps.map((stepId) => eventKey("step", prerequisiteId, stepId)) },
        },
      });
      if (!prerequisiteSteps.length || completed !== prerequisiteSteps.length) {
        throw new ForbiddenError("Terminez d'abord l'expédition précédente.", "EXPEDITION_LOCKED");
      }
    }
  } else {
    if (!input.stepId || !steps.includes(input.stepId)) {
      throw new BadRequestError("Étape inconnue pour cette expédition.", "STEP_INVALID");
    }
    const started = await prisma.playerJourneyEvent.findUnique({
      where: {
        playerUserId_eventKey: {
          playerUserId: userId,
          eventKey: eventKey("start", expeditionId),
        },
      },
    });
    if (!started) {
      throw new ForbiddenError("Commencez l'expédition avant de valider une étape.", "EXPEDITION_NOT_STARTED");
    }
  }

  const key = eventKey(input.type, expeditionId, input.stepId);
  await prisma.playerJourneyEvent.upsert({
    where: { playerUserId_eventKey: { playerUserId: userId, eventKey: key } },
    create: {
      playerUserId: userId,
      eventKey: key,
      type: input.type,
      expeditionId,
      stepId: input.stepId,
      answer: input.answer,
    },
    update: {},
  });
  return playerJourneyState(userId);
}

export async function playerJourneyStatistics(userId: string) {
  const [records, expeditions] = await Promise.all([
    prisma.playerJourneyEvent.findMany({ where: { playerUserId: userId } }),
    listPublishedExpeditions(),
  ]);
  return summarizeJourney(records, expeditions);
}

export function summarizeJourney(
  records: readonly { type: string; expeditionId: string; stepId: string | null }[],
  expeditions: readonly Expedition[],
) {
  const completedSteps = new Set(records
    .filter((event) => event.type === "step")
    .map((event) => eventKey("step", event.expeditionId, event.stepId ?? undefined)));
  const completedExpeditions = expeditions.filter((expedition) => {
    const id = String(expedition["id"] ?? "");
    const steps = stepIds(expedition);
    return steps.length > 0 && steps.every((stepId) => (
      completedSteps.has(eventKey("step", id, stepId))
    ));
  });
  const badges = [...new Set(completedExpeditions
    .map((expedition) => object(expedition["reward"])["badge"] ?? expedition["badgeId"])
    .filter((id): id is string => typeof id === "string" && id.length > 0))];
  const rewardPoints = completedExpeditions.reduce((total, expedition) => {
    const points = object(expedition["reward"])["points"];
    return total + (typeof points === "number" && Number.isFinite(points) && points > 0 ? points : 0);
  }, 0);
  return {
    expeditionsStarted: records.filter((event) => event.type === "start").length,
    expeditionsCompleted: completedExpeditions.length,
    badgesEarned: badges.length,
    badges,
    rewardPoints,
    activitiesCompleted: completedSteps.size,
  };
}
