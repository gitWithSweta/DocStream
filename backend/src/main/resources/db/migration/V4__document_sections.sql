-- Sharded Yjs body: one row per section; large docs load/edit per section.

CREATE TABLE document_sections (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  doc_id           UUID NOT NULL REFERENCES documents (id) ON DELETE CASCADE,
  ordinal          INT NOT NULL,
  title            TEXT,
  snapshot         BYTEA,
  snapshot_at      TIMESTAMPTZ,
  section_version  BIGINT NOT NULL DEFAULT 1,
  CONSTRAINT uq_document_sections_doc_ordinal UNIQUE (doc_id, ordinal)
);

CREATE INDEX idx_document_sections_doc ON document_sections (doc_id, ordinal);

CREATE TABLE yjs_section_updates (
  id           BIGSERIAL PRIMARY KEY,
  section_id   UUID NOT NULL REFERENCES document_sections (id) ON DELETE CASCADE,
  update_data  BYTEA NOT NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_yjs_section_updates_section ON yjs_section_updates (section_id, id DESC);

-- One default section per non-deleted document; migrate legacy monolithic Yjs into it.
WITH ins AS (
  INSERT INTO document_sections (id, doc_id, ordinal, title, snapshot, snapshot_at, section_version)
  SELECT gen_random_uuid(),
         d.id,
         0,
         'Section 1',
         y.snapshot,
         COALESCE(y.snapshot_at, now()),
         COALESCE(y.doc_version, 1)
  FROM documents d
  LEFT JOIN yjs_document_state y ON y.doc_id = d.id
  WHERE d.deleted_at IS NULL
  RETURNING id, doc_id
)
INSERT INTO yjs_section_updates (section_id, update_data, created_at)
SELECT ins.id, u.update_data, u.created_at
FROM yjs_updates u
JOIN ins ON ins.doc_id = u.doc_id;
