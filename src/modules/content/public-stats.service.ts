import type { QueryResultRow } from "pg";
import { queryDocs } from "../../lib/docs-database.js";
import { prisma } from "../../lib/prisma.js";

interface PublishedCountsRow extends QueryResultRow {
  contributions: string;
  expeditions: string;
  articles: string;
  museum: string;
}

export interface PublicHeritiaStats {
  activeMembers: number;
  institutions: number;
  communities: number;
  publishedContributions: number;
  publishedExpeditions: number;
  publishedArticles: number;
  publishedMuseumResources: number;
  publishedWeeklyTreasures: number;
  generatedAt: string;
}

export async function getPublicHeritiaStats(): Promise<PublicHeritiaStats> {
  const [
    activeMembers,
    institutions,
    communities,
    publishedWeeklyTreasures,
    published,
  ] = await Promise.all([
    prisma.user.count({ where: { status: "ACTIVE", deletedAt: null } }),
    prisma.adminInstitution.count({ where: { status: "VERIFIED" } }),
    prisma.adminRecord.count({ where: { domain: "communities" } }),
    prisma.weeklyTreasure.count({ where: { status: "PUBLISHED" } }),
    queryDocs<PublishedCountsRow>(`
      SELECT
        COUNT(DISTINCT i.id) FILTER (
          WHERE r.payload->>'resourceKind' = 'CONTRIBUTION'
        )::text AS contributions,
        COUNT(DISTINCT i.id) FILTER (
          WHERE r.payload->>'resourceKind' = 'EXPEDITION'
        )::text AS expeditions,
        COUNT(DISTINCT i.id) FILTER (
          WHERE r.payload->>'resourceKind' = 'ADMIN_RESOURCE'
            AND r.payload->>'domain' = 'articles'
        )::text AS articles,
        COUNT(DISTINCT i.id) FILTER (
          WHERE r.payload->>'resourceKind' = 'ADMIN_RESOURCE'
            AND r.payload->>'domain' = 'museum'
        )::text AS museum
      FROM "EditorialItem" i
      JOIN "ContentRevision" r
        ON r."itemId" = i.id AND r.version = i."latestVersion"
      JOIN "PublicationTarget" p
        ON p."itemId" = i.id
       AND p."revisionId" = r.id
       AND p.channel = 'WEB'
      WHERE r.status = 'PUBLISHED'
    `),
  ]);
  const counts = published.rows[0];

  return {
    activeMembers,
    institutions,
    communities,
    publishedContributions: Number(counts?.contributions ?? 0),
    publishedExpeditions: Number(counts?.expeditions ?? 0),
    publishedArticles: Number(counts?.articles ?? 0),
    publishedMuseumResources: Number(counts?.museum ?? 0),
    publishedWeeklyTreasures,
    generatedAt: new Date().toISOString(),
  };
}
