ALTER TABLE document_share_links
ADD COLUMN allowed_email TEXT;

CREATE INDEX idx_share_links_allowed_email ON document_share_links (allowed_email);
