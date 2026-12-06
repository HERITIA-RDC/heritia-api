CREATE TABLE "player_document_revisions" (
  "id" TEXT NOT NULL,
  "documentId" TEXT NOT NULL,
  "fileName" TEXT NOT NULL,
  "mimeType" TEXT NOT NULL,
  "size" INTEGER NOT NULL,
  "storageKey" TEXT NOT NULL,
  "replacedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "player_document_revisions_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "player_document_revisions_documentId_replacedAt_idx"
  ON "player_document_revisions"("documentId", "replacedAt");

ALTER TABLE "player_document_revisions"
  ADD CONSTRAINT "player_document_revisions_documentId_fkey"
  FOREIGN KEY ("documentId") REFERENCES "player_documents"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;
