-- Day 1 schema (LLD baseline)

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

CREATE TYPE doc_role AS ENUM ('owner', 'editor', 'commenter', 'viewer');

CREATE TABLE users (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email          TEXT NOT NULL UNIQUE,
  display_name   TEXT,
  password_hash  TEXT,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE documents (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id     UUID NOT NULL REFERENCES users (id),
  title        TEXT NOT NULL DEFAULT 'Untitled',
  parent_id    UUID REFERENCES documents (id),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at   TIMESTAMPTZ
);

CREATE INDEX idx_documents_owner_updated
  ON documents (owner_id, updated_at DESC)
  WHERE deleted_at IS NULL;

CREATE TABLE document_members (
  doc_id     UUID NOT NULL REFERENCES documents (id) ON DELETE CASCADE,
  user_id    UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  role       doc_role NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (doc_id, user_id)
);

CREATE INDEX idx_document_members_user ON document_members (user_id);

CREATE TABLE document_share_links (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  doc_id      UUID NOT NULL REFERENCES documents (id) ON DELETE CASCADE,
  token_hash  TEXT NOT NULL UNIQUE,
  role        doc_role NOT NULL,
  expires_at  TIMESTAMPTZ,
  created_by  UUID NOT NULL REFERENCES users (id),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_share_links_doc ON document_share_links (doc_id);

CREATE TABLE yjs_document_state (
  doc_id       UUID PRIMARY KEY REFERENCES documents (id) ON DELETE CASCADE,
  snapshot     BYTEA NOT NULL,
  snapshot_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  doc_version  BIGINT NOT NULL DEFAULT 1
);

CREATE TABLE yjs_updates (
  id           BIGSERIAL PRIMARY KEY,
  doc_id       UUID NOT NULL REFERENCES documents (id) ON DELETE CASCADE,
  update_data  BYTEA NOT NULL,
  user_id      UUID REFERENCES users (id),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_yjs_updates_doc_id ON yjs_updates (doc_id, id);

INSERT INTO users (id, email, display_name)
VALUES (
  '00000000-0000-4000-8000-000000000001',
  'dev@local.test',
  'Dev User'
)
ON CONFLICT (email) DO NOTHING;
