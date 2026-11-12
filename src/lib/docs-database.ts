import pg from "pg";
import { env } from "../config/env.js";
import {
  AppError,
  ConflictError,
  ServiceUnavailableError,
} from "../utils/errors.js";

const pool = new pg.Pool({
  connectionString: env.HERITIA_DOCS_DATABASE_URL,
  max: 10,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 5_000,
});

pool.on("error", (error) => {
  const pgError = error as Error & { code?: string };
  console.error("Connexion PostgreSQL Docs interrompue", { code: pgError.code });
});

function rethrowDocsError(error: unknown): never {
  if (error instanceof AppError) throw error;
  const code = error instanceof Error && "code" in error
    ? String((error as Error & { code?: unknown }).code)
    : undefined;
  if (code === "23505") {
    throw new ConflictError(
      "Un contenu portant le même identifiant fonctionnel existe déjà.",
      "DUPLICATE_CONTENT",
    );
  }
  console.error("Erreur de la base documentaire", { code });
  throw new ServiceUnavailableError(
    "La source documentaire HERITIA est temporairement indisponible.",
    "DOCS_DATABASE_UNAVAILABLE",
  );
}

export type DocsTransaction = pg.PoolClient;

export async function withDocsTransaction<T>(
  work: (client: DocsTransaction) => Promise<T>,
): Promise<T> {
  let client: pg.PoolClient | undefined;
  try {
    client = await pool.connect();
    await client.query("BEGIN");
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    if (client) await client.query("ROLLBACK").catch(() => undefined);
    return rethrowDocsError(error);
  } finally {
    client?.release();
  }
}

export async function queryDocs<T extends pg.QueryResultRow>(
  text: string,
  values: readonly unknown[] = [],
): Promise<pg.QueryResult<T>> {
  try {
    return await pool.query<T>(text, [...values]);
  } catch (error) {
    return rethrowDocsError(error);
  }
}

export async function checkDocsDatabase(): Promise<void> {
  await queryDocs("SELECT 1");
}

export async function disconnectDocsDatabase(): Promise<void> {
  await pool.end();
}
