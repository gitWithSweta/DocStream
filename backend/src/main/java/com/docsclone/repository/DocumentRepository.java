package com.docsclone.repository;

import com.docsclone.web.dto.DocumentRow;
import com.docsclone.web.dto.response.DocumentSectionSummaryResponse;
import com.docsclone.web.dto.response.ShareLinkResponse;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.stereotype.Repository;

@Repository
public class DocumentRepository {

  public record ShareTokenLookup(DocumentRow document, String shareRole, String allowedEmail) {}

  private static final RowMapper<DocumentRow> DOCUMENT_ROW_MAPPER =
      (rs, rowNum) ->
          new DocumentRow(
              rs.getObject("id", UUID.class),
              rs.getString("title"),
              rs.getObject("created_at", OffsetDateTime.class),
              rs.getObject("updated_at", OffsetDateTime.class));

  private final JdbcTemplate jdbc;

  public DocumentRepository(JdbcTemplate jdbc) {
    this.jdbc = jdbc;
  }

  public List<DocumentRow> listForOwner(UUID ownerId) {
    return jdbc.query(
        """
        SELECT id, title, created_at, updated_at
        FROM documents
        WHERE owner_id = ? AND deleted_at IS NULL
        ORDER BY updated_at DESC
        """,
        DOCUMENT_ROW_MAPPER,
        ownerId);
  }

  public Optional<DocumentRow> findByIdForOwner(UUID ownerId, UUID docId) {
    return jdbc
        .query(
            """
            SELECT id, title, created_at, updated_at
            FROM documents
            WHERE id = ? AND owner_id = ? AND deleted_at IS NULL
            """,
            DOCUMENT_ROW_MAPPER,
            docId,
            ownerId)
        .stream()
        .findFirst();
  }

  public boolean exists(UUID docId) {
    Integer count =
        jdbc.queryForObject("SELECT COUNT(*)::int FROM documents WHERE id = ?", Integer.class, docId);
    return count != null && count > 0;
  }

  public boolean isOwner(UUID docId, UUID userId) {
    Integer count =
        jdbc.queryForObject(
            """
            SELECT COUNT(*)::int
            FROM documents
            WHERE id = ? AND owner_id = ? AND deleted_at IS NULL
            """,
            Integer.class,
            docId,
            userId);
    return count != null && count > 0;
  }

  public Optional<DocumentRow> create(UUID ownerId, String title) {
    Optional<DocumentRow> row =
        jdbc
            .query(
                """
                INSERT INTO documents (owner_id, title)
                VALUES (?, ?)
                RETURNING id, title, created_at, updated_at
                """,
                DOCUMENT_ROW_MAPPER,
                ownerId,
                title)
            .stream()
            .findFirst();
    row.ifPresent(d -> insertDefaultSection(d.id()));
    return row;
  }

  private void insertDefaultSection(UUID docId) {
    jdbc.update(
        """
        INSERT INTO document_sections (doc_id, ordinal, title)
        VALUES (?, 0, ?)
        """,
        docId,
        "Section 1");
  }

  public boolean sectionBelongsToDoc(UUID sectionId, UUID docId) {
    Integer n =
        jdbc.queryForObject(
            """
            SELECT COUNT(*)::int
            FROM document_sections
            WHERE id = ? AND doc_id = ?
            """,
            Integer.class,
            sectionId,
            docId);
    return n != null && n > 0;
  }

  public List<DocumentSectionSummaryResponse> listSectionSummaries(UUID docId) {
    return jdbc.query(
        """
        SELECT id, ordinal, title
        FROM document_sections
        WHERE doc_id = ?
        ORDER BY ordinal ASC, id ASC
        """,
        (rs, rowNum) ->
            new DocumentSectionSummaryResponse(
                rs.getObject("id", UUID.class),
                rs.getInt("ordinal"),
                rs.getString("title")),
        docId);
  }

  public Optional<UUID> insertSectionAtEnd(UUID docId, String title) {
    Integer maxOrd =
        jdbc.queryForObject(
            "SELECT COALESCE(MAX(ordinal), -1) FROM document_sections WHERE doc_id = ?",
            Integer.class,
            docId);
    int next = (maxOrd == null ? -1 : maxOrd) + 1;
    String t = (title == null || title.isBlank()) ? ("Section " + (next + 1)) : title.trim();
    List<UUID> ids =
        jdbc.query(
            """
            INSERT INTO document_sections (doc_id, ordinal, title)
            VALUES (?, ?, ?)
            RETURNING id
            """,
            (rs, rowNum) -> rs.getObject("id", UUID.class),
            docId,
            next,
            t);
    return ids.stream().findFirst();
  }

  public Optional<DocumentRow> update(
      UUID ownerId, UUID docId, String normalizedTitle, UUID parentId, boolean updateParent) {
    return jdbc
        .query(
            """
            UPDATE documents
            SET
              title = COALESCE(NULLIF(?, ''), title),
              parent_id = CASE WHEN ? THEN ? ELSE parent_id END,
              updated_at = now()
            WHERE id = ? AND owner_id = ? AND deleted_at IS NULL
            RETURNING id, title, created_at, updated_at
            """,
            DOCUMENT_ROW_MAPPER,
            normalizedTitle,
            updateParent,
            parentId,
            docId,
            ownerId)
        .stream()
        .findFirst();
  }

  public boolean softDelete(UUID ownerId, UUID docId) {
    int updated =
        jdbc.update(
            """
            UPDATE documents
            SET deleted_at = now(), updated_at = now()
            WHERE id = ? AND owner_id = ? AND deleted_at IS NULL
            """,
            docId,
            ownerId);
    return updated > 0;
  }

  public Optional<UUID> findOwnerId(UUID docId) {
    UUID ownerId =
        jdbc.queryForObject(
            "SELECT owner_id FROM documents WHERE id = ? AND deleted_at IS NULL", UUID.class, docId);
    return Optional.ofNullable(ownerId);
  }

  public Optional<String> findMemberRole(UUID docId, UUID userId) {
    return jdbc
        .query(
            "SELECT role::text FROM document_members WHERE doc_id = ? AND user_id = ?",
            (rs, rowNum) -> rs.getString("role"),
            docId,
            userId)
        .stream()
        .findFirst();
  }

  public int countOwners(UUID docId) {
    Integer ownerCount =
        jdbc.queryForObject(
            "SELECT COUNT(*)::int FROM document_members WHERE doc_id = ? AND role = 'owner'",
            Integer.class,
            docId);
    return ownerCount == null ? 0 : ownerCount;
  }

  public boolean removeMember(UUID docId, UUID userId) {
    int deleted =
        jdbc.update("DELETE FROM document_members WHERE doc_id = ? AND user_id = ?", docId, userId);
    return deleted > 0;
  }

  public Optional<ShareTokenLookup> findByShareToken(UUID docId, String tokenHash) {
    return jdbc
        .query(
            """
            SELECT d.id, d.title, d.created_at, d.updated_at, dsl.role::text AS share_role, dsl.allowed_email
            FROM document_share_links dsl
            JOIN documents d ON d.id = dsl.doc_id
            WHERE dsl.doc_id = ?
              AND dsl.token_hash = ?
              AND (dsl.expires_at IS NULL OR dsl.expires_at > now())
              AND d.deleted_at IS NULL
            LIMIT 1
            """,
            (rs, rowNum) -> {
              DocumentRow row =
                  new DocumentRow(
                      rs.getObject("id", UUID.class),
                      rs.getString("title"),
                      rs.getObject("created_at", OffsetDateTime.class),
                      rs.getObject("updated_at", OffsetDateTime.class));
              return new ShareTokenLookup(
                  row, rs.getString("share_role"), rs.getString("allowed_email"));
            },
            docId,
            tokenHash)
        .stream()
        .findFirst();
  }

  public Optional<ShareLinkResponse> insertShareLink(
      UUID docId,
      String tokenHash,
      String normalizedRole,
      OffsetDateTime expiresAt,
      UUID createdBy,
      String allowedEmail) {
    return jdbc
        .query(
            """
            INSERT INTO document_share_links (doc_id, token_hash, role, expires_at, created_by, allowed_email)
            VALUES (?, ?, CAST(? AS doc_role), ?, ?, ?)
            RETURNING id, role::text AS role, expires_at, allowed_email
            """,
            (rs, rowNum) -> {
              UUID id = rs.getObject("id", UUID.class);
              String role = rs.getString("role");
              OffsetDateTime expires = rs.getObject("expires_at", OffsetDateTime.class);
              String restrictedEmail = rs.getString("allowed_email");
              return new ShareLinkResponse(
                  id.toString(),
                  role,
                  expires != null ? expires.toString() : null,
                  restrictedEmail);
            },
            docId,
            tokenHash,
            normalizedRole,
            expiresAt,
            createdBy,
            allowedEmail)
        .stream()
        .findFirst();
  }

  public record YjsContentVersionRow(long id, OffsetDateTime createdAt) {}

  public long maxYjsUpdateIdOrZero(UUID docId) {
    Long n =
        jdbc.queryForObject(
            """
            SELECT COALESCE(MAX(u.id), 0)::bigint
            FROM yjs_section_updates u
            JOIN document_sections s ON s.id = u.section_id
            WHERE s.doc_id = ?
            """,
            Long.class,
            docId);
    return n == null ? 0L : n;
  }

  public List<YjsContentVersionRow> listYjsContentVersions(UUID docId, int limit, long offset) {
    return jdbc.query(
        """
        SELECT u.id, u.created_at
        FROM yjs_section_updates u
        JOIN document_sections s ON s.id = u.section_id
        WHERE s.doc_id = ?
        ORDER BY u.id DESC
        LIMIT ? OFFSET ?
        """,
        (rs, rowNum) ->
            new YjsContentVersionRow(rs.getLong("id"), rs.getObject("created_at", OffsetDateTime.class)),
        docId,
        limit,
        offset);
  }
}
