import type { QueryResultRow } from "pg";
import { queryDocs } from "../../lib/docs-database.js";
import { requirePlayer } from "./player.service.js";

interface QuizAttemptRow extends QueryResultRow {
  id: string;
  quiz_id: string;
  quiz_external_id: string;
  quiz_title: string;
  subject_id: string;
  subject_title: string;
  score_points: number | null;
  max_points: number | null;
  score_percent: string | null;
  passed: boolean | null;
  earned_xp: number;
  submitted_at: Date;
}

interface QuizSummaryRow extends QueryResultRow {
  attempts: number | string;
  average: string | null;
  passed: number | string;
}

interface PlayerQuizSummaryRow extends QuizSummaryRow {
  user_id: string;
}

export async function playerQuizStatistics(userId: string) {
  const result = await queryDocs<QuizSummaryRow>(`
    SELECT COUNT(*)::int AS attempts,
      AVG(a."scorePercent")::text AS average,
      COUNT(*) FILTER (WHERE a.passed = true)::int AS passed
    FROM "QuizAttempt" a
    JOIN "PlayerProfile" p ON p.id = a."playerId"
    WHERE p."externalUserId" = $1 AND a.status = 'SUBMITTED'
  `, [userId]);
  const row = result.rows[0];
  return {
    quizAttempts: Number(row?.attempts ?? 0),
    quizAverage: row?.average === null || row?.average === undefined
      ? 0 : Math.round(Number(row.average) * 10) / 10,
    quizPassed: Number(row?.passed ?? 0),
  };
}

export async function playerQuizStatisticsForUsers(userIds: readonly string[]) {
  if (!userIds.length) return new Map<string, Awaited<ReturnType<typeof playerQuizStatistics>>>();
  const result = await queryDocs<PlayerQuizSummaryRow>(`
    SELECT p."externalUserId" AS user_id,
      COUNT(*)::int AS attempts,
      AVG(a."scorePercent")::text AS average,
      COUNT(*) FILTER (WHERE a.passed = true)::int AS passed
    FROM "QuizAttempt" a
    JOIN "PlayerProfile" p ON p.id = a."playerId"
    WHERE p."externalUserId" = ANY($1::text[]) AND a.status = 'SUBMITTED'
    GROUP BY p."externalUserId"
  `, [[...userIds]]);
  return new Map(result.rows.map((row) => [row.user_id, {
    quizAttempts: Number(row.attempts),
    quizAverage: row.average === null ? 0 : Math.round(Number(row.average) * 10) / 10,
    quizPassed: Number(row.passed),
  }]));
}

export async function playerQuizHistory(userId: string, page: number, pageSize: number) {
  await requirePlayer(userId);
  const [attempts, summary] = await Promise.all([
    queryDocs<QuizAttemptRow>(`
      SELECT a.id, q.id AS quiz_id, q."externalId" AS quiz_external_id,
        q.title AS quiz_title, n."externalId" AS subject_id,
        n.title AS subject_title, a."scorePoints" AS score_points,
        a."maxPoints" AS max_points, a."scorePercent"::text AS score_percent,
        a.passed, a."earnedXp" AS earned_xp, a."submittedAt" AS submitted_at
      FROM "QuizAttempt" a
      JOIN "PlayerProfile" p ON p.id = a."playerId"
      JOIN "Quiz" q ON q.id = a."quizId"
      JOIN "KnowledgeNode" n ON n.id = q."subjectNodeId"
      WHERE p."externalUserId" = $1 AND a.status = 'SUBMITTED'
      ORDER BY a."submittedAt" DESC, a.id DESC
      LIMIT $2 OFFSET $3
    `, [userId, pageSize, (page - 1) * pageSize]),
    playerQuizStatistics(userId),
  ]);
  return {
    items: attempts.rows.map((attempt) => ({
      id: attempt.id,
      quizId: attempt.quiz_id,
      quizExternalId: attempt.quiz_external_id,
      quizTitle: attempt.quiz_title,
      subjectId: attempt.subject_id,
      subjectTitle: attempt.subject_title,
      scorePoints: attempt.score_points,
      maxPoints: attempt.max_points,
      scorePercent: attempt.score_percent === null ? null : Number(attempt.score_percent),
      passed: attempt.passed,
      earnedXp: attempt.earned_xp,
      submittedAt: attempt.submitted_at.toISOString(),
    })),
    summary,
    pagination: {
      page,
      pageSize,
      total: summary.quizAttempts,
      totalPages: Math.ceil(summary.quizAttempts / pageSize),
    },
  };
}
