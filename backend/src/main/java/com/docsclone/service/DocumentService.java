package com.docsclone.service;

import com.docsclone.repository.DocumentRepository;
import com.docsclone.repository.UserRepository;
import com.docsclone.security.ShareTokenService;
import com.docsclone.web.dto.DocumentRow;
import com.docsclone.web.dto.response.ContentVersionEntry;
import com.docsclone.web.dto.response.ContentVersionsResponse;
import com.docsclone.web.dto.response.DocumentResponse;
import com.docsclone.web.dto.response.SectionsListResponse;
import com.docsclone.web.dto.response.ShareLinkCreatedResponse;
import com.docsclone.web.dto.response.ShareLinkResponse;
import com.docsclone.web.dto.response.SharedDocumentResponse;
import com.docsclone.web.exception.ApiException;
import java.time.OffsetDateTime;
import java.time.format.DateTimeParseException;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class DocumentService {
  public enum ShareAccessStatus {
    OK,
    INVALID_OR_EXPIRED,
    LOGIN_REQUIRED,
    ASK_FOR_ACCESS
  }

  public record ShareAccessResult(ShareAccessStatus status, SharedDocumentResponse payload) {}

  public enum RemoveMemberResult {
    NOT_FOUND,
    FORBIDDEN,
    MEMBER_NOT_FOUND,
    LAST_OWNER_PROTECTED,
    REMOVED
  }

  private final DocumentRepository documents;
  private final UserRepository users;
  private final ShareTokenService shareTokens;

  public DocumentService(
      DocumentRepository documents, UserRepository users, ShareTokenService shareTokens) {
    this.documents = documents;
    this.users = users;
    this.shareTokens = shareTokens;
  }

  public List<DocumentRow> listForOwner(UUID ownerId) {
    return documents.listForOwner(ownerId);
  }

  public SectionsListResponse listSectionsForOwnerOrThrow(UUID ownerId, UUID docId) {
    getByIdForOwnerOrThrow(ownerId, docId);
    return new SectionsListResponse(documents.listSectionSummaries(docId));
  }

  public SectionsListResponse listSectionsForShareOrThrow(
      UUID docId, String rawToken, String requesterEmail) {
    ShareAccessResult result = findDocumentByShareToken(docId, rawToken, requesterEmail);
    return switch (result.status()) {
      case OK -> new SectionsListResponse(documents.listSectionSummaries(docId));
      case INVALID_OR_EXPIRED -> throw ApiException.notFound("Invalid or expired invite link");
      case LOGIN_REQUIRED ->
          throw ApiException.forbidden("Ask for access", "Please sign in with the invited email.");
      case ASK_FOR_ACCESS ->
          throw ApiException.forbidden(
              "Ask for access", "This invite is restricted to a different email.");
    };
  }

  @Transactional
  public UUID createSectionOrThrow(UUID ownerId, UUID docId, String title) {
    getByIdForOwnerOrThrow(ownerId, docId);
    return documents
        .insertSectionAtEnd(docId, title)
        .orElseThrow(() -> ApiException.conflict("Could not add section"));
  }

  public DocumentRow getByIdForOwnerOrThrow(UUID ownerId, UUID docId) {
    return documents
        .findByIdForOwner(ownerId, docId)
        .orElseGet(
            () -> {
              if (documents.exists(docId)) {
                throw ApiException.forbidden("Not allowed to view this document");
              }
              throw ApiException.notFound("Document not found");
            });
  }

  /** Lists persisted Yjs update chunks (append-only) for audit / recovery; owner only. */
  public ContentVersionsResponse listContentVersionsOrThrow(UUID ownerId, UUID docId, int limit, long offset) {
    if (documents.findByIdForOwner(ownerId, docId).isEmpty()) {
      if (documents.exists(docId)) {
        throw ApiException.forbidden("Not allowed to view version history for this document");
      }
      throw ApiException.notFound("Document not found");
    }
    int safeLimit = Math.min(Math.max(limit, 1), 200);
    long safeOffset = Math.max(offset, 0);
    long head = documents.maxYjsUpdateIdOrZero(docId);
    var rows = documents.listYjsContentVersions(docId, safeLimit, safeOffset);
    var entries =
        rows.stream()
            .map(r -> new ContentVersionEntry(r.id(), r.createdAt().toString()))
            .toList();
    return new ContentVersionsResponse(head, entries);
  }

  public boolean documentExists(UUID docId) {
    return documents.exists(docId);
  }

  public boolean isOwner(UUID docId, UUID userId) {
    return documents.isOwner(docId, userId);
  }

  public boolean userExists(UUID userId) {
    return users.existsById(userId);
  }

  @Transactional
  public DocumentRow createOrThrow(UUID ownerId, String title) {
    if (!userExists(ownerId)) {
      throw ApiException.forbidden(
          "Unknown user",
          "JWT subject must match a user id in the database (register first).");
    }
    String t = (title == null || title.isBlank()) ? "Untitled" : title.trim();
    return documents
        .create(ownerId, t)
        .orElseThrow(() -> ApiException.conflict("Could not create document"));
  }

  @Transactional
  public DocumentRow updateOrThrow(
      UUID ownerId, UUID docId, String title, UUID parentId, boolean updateParent) {
    String normalizedTitle = title != null ? title.trim() : null;
    return documents
        .update(ownerId, docId, normalizedTitle, parentId, updateParent)
        .orElseGet(
            () -> {
              if (documents.exists(docId)) {
                throw ApiException.forbidden("Not allowed to update this document");
              }
              throw ApiException.notFound("Document not found");
            });
  }

  @Transactional
  public void deleteOrThrow(UUID ownerId, UUID docId) {
    boolean deleted = documents.softDelete(ownerId, docId);
    if (deleted) {
      return;
    }
    if (documents.exists(docId)) {
      throw ApiException.forbidden("Not allowed to delete this document");
    }
    throw ApiException.notFound("Document not found");
  }

  @Transactional
  public void removeMemberOrThrow(UUID actingUserId, UUID docId, UUID memberUserId) {
    if (!documentExists(docId)) {
      throw ApiException.notFound("Member or document not found");
    }
    if (!isOwner(docId, actingUserId)) {
      throw ApiException.forbidden("Not allowed to remove collaborators from this document");
    }
    Optional<UUID> ownerId = documents.findOwnerId(docId);
    if (ownerId.isPresent() && ownerId.get().equals(memberUserId)) {
      throw ApiException.conflict("Cannot remove sole owner");
    }
    String role = documents.findMemberRole(docId, memberUserId).orElse(null);
    if (role == null) {
      throw ApiException.notFound("Member or document not found");
    }
    if ("owner".equals(role)) {
      if (documents.countOwners(docId) <= 1) {
        throw ApiException.conflict("Cannot remove sole owner");
      }
    }
    if (!documents.removeMember(docId, memberUserId)) {
      throw ApiException.notFound("Member or document not found");
    }
  }

  @Transactional
  /**
   * Validates a raw invite token for a document. Used by public shared-doc API and (mirrored
   * logic) by the collab server for WebSocket access.
   */
  public ShareAccessResult findDocumentByShareToken(
      UUID docId, String rawToken, String requesterEmail) {
    if (rawToken == null || rawToken.isBlank()) {
      return new ShareAccessResult(ShareAccessStatus.INVALID_OR_EXPIRED, null);
    }
    String hash = shareTokens.sha256Hex(rawToken.trim());
    var lookup = documents.findByShareToken(docId, hash);
    if (lookup.isEmpty()) {
      return new ShareAccessResult(ShareAccessStatus.INVALID_OR_EXPIRED, null);
    }
    String allowedEmail = lookup.get().allowedEmail();
    if (allowedEmail != null && !allowedEmail.isBlank()) {
      String normalizedRequester =
          requesterEmail != null && !requesterEmail.isBlank()
              ? requesterEmail.trim().toLowerCase()
              : null;
      String normalizedAllowed = allowedEmail.trim().toLowerCase();
      if (normalizedRequester == null) {
        return new ShareAccessResult(ShareAccessStatus.LOGIN_REQUIRED, null);
      }
      if (!normalizedAllowed.equals(normalizedRequester)) {
        return new ShareAccessResult(ShareAccessStatus.ASK_FOR_ACCESS, null);
      }
    }
    SharedDocumentResponse payload =
        new SharedDocumentResponse(
            DocumentResponse.from(lookup.get().document()), lookup.get().shareRole());
    return new ShareAccessResult(ShareAccessStatus.OK, payload);
  }

  @Transactional
  public ShareLinkCreatedResponse createShareLinkOrThrow(
      UUID actingUserId,
      UUID docId,
      String role,
      String expiresAtRaw,
      String access,
      String invitedEmail) {
    if (!isOwner(docId, actingUserId)) {
      if (documentExists(docId)) {
        throw ApiException.forbidden("Not allowed to create share links for this document");
      }
      throw ApiException.notFound("Document not found");
    }
    String normalizedRole = normalizeRole(role);
    OffsetDateTime expiresAt = null;
    if (expiresAtRaw != null && !expiresAtRaw.isBlank()) {
      try {
        expiresAt = OffsetDateTime.parse(expiresAtRaw.trim());
      } catch (DateTimeParseException e) {
        throw new IllegalArgumentException("expires_at must be ISO-8601 datetime");
      }
    }
    String allowedEmail = normalizeAllowedEmail(access, invitedEmail);

    String token = shareTokens.generateToken();
    String tokenHash = shareTokens.sha256Hex(token);
    ShareLinkResponse link =
        documents
            .insertShareLink(docId, tokenHash, normalizedRole, expiresAt, actingUserId, allowedEmail)
            .orElse(null);
    if (link == null) {
      throw ApiException.conflict("Could not create share link");
    }
    return new ShareLinkCreatedResponse(link, token);
  }

  private static String normalizeRole(String role) {
    String normalized = (role == null || role.isBlank()) ? "viewer" : role.trim().toLowerCase();
    return switch (normalized) {
      case "owner", "editor", "commenter", "viewer" -> normalized;
      default -> throw new IllegalArgumentException("role must be owner/editor/commenter/viewer");
    };
  }

  private static String normalizeAllowedEmail(String access, String invitedEmail) {
    String mode = access == null || access.isBlank() ? "anyone" : access.trim().toLowerCase();
    return switch (mode) {
      case "anyone" -> null;
      case "email" -> {
        if (invitedEmail == null || invitedEmail.isBlank()) {
          throw new IllegalArgumentException("invited_email is required for email-only invite");
        }
        String normalized = invitedEmail.trim().toLowerCase();
        if (!normalized.contains("@")) {
          throw new IllegalArgumentException("invited_email must be a valid email");
        }
        yield normalized;
      }
      default -> throw new IllegalArgumentException("access must be anyone/email");
    };
  }

}
