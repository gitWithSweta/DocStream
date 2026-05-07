-- Speed listing Yjs content revisions per document (append-only log).
CREATE INDEX IF NOT EXISTS idx_yjs_updates_doc_id_desc ON yjs_updates (doc_id, id DESC);
