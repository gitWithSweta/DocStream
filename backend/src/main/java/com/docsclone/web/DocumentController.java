package com.docsclone.web;

import com.docsclone.security.DevUserFilter;
import com.docsclone.service.DocumentService;
import com.docsclone.web.dto.CreateDocumentRequest;
import com.docsclone.web.dto.CreateSectionRequest;
import com.docsclone.web.dto.CreateShareLinkRequest;
import com.docsclone.web.dto.UpdateDocumentRequest;
import com.docsclone.web.dto.response.ContentVersionsResponse;
import com.docsclone.web.dto.response.DocumentEnvelopeResponse;
import com.docsclone.web.dto.response.DocumentResponse;
import com.docsclone.web.dto.response.DocumentsListResponse;
import com.docsclone.web.dto.response.SectionCreatedResponse;
import com.docsclone.web.dto.response.SectionsListResponse;
import com.docsclone.web.dto.response.ShareLinkCreatedResponse;
import jakarta.validation.Valid;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestAttribute;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/v1")
public class DocumentController {

  private final DocumentService documents;

  public DocumentController(DocumentService documents) {
    this.documents = documents;
  }

  @GetMapping("/documents")
  public DocumentsListResponse list(@RequestAttribute(DevUserFilter.USER_ID_ATTR) UUID userId) {
    var rows = documents.listForOwner(userId);
    return new DocumentsListResponse(rows.stream().map(DocumentResponse::from).toList());
  }

  @PostMapping("/documents")
  public ResponseEntity<DocumentEnvelopeResponse> create(
      @RequestAttribute(DevUserFilter.USER_ID_ATTR) UUID userId,
      @RequestBody @Valid CreateDocumentRequest body) {
    var row = documents.createOrThrow(userId, body.title());
    return ResponseEntity.status(HttpStatus.CREATED)
        .body(new DocumentEnvelopeResponse(DocumentResponse.from(row)));
  }

  @GetMapping("/documents/{id}")
  public ResponseEntity<DocumentEnvelopeResponse> getById(
      @RequestAttribute(DevUserFilter.USER_ID_ATTR) UUID userId, @PathVariable("id") UUID docId) {
    var row = documents.getByIdForOwnerOrThrow(userId, docId);
    return ResponseEntity.ok(new DocumentEnvelopeResponse(DocumentResponse.from(row)));
  }

  @GetMapping("/documents/{id}/sections")
  public ResponseEntity<SectionsListResponse> listSections(
      @RequestAttribute(DevUserFilter.USER_ID_ATTR) UUID userId, @PathVariable("id") UUID docId) {
    return ResponseEntity.ok(documents.listSectionsForOwnerOrThrow(userId, docId));
  }

  @PostMapping("/documents/{id}/sections")
  public ResponseEntity<SectionCreatedResponse> createSection(
      @RequestAttribute(DevUserFilter.USER_ID_ATTR) UUID userId,
      @PathVariable("id") UUID docId,
      @RequestBody(required = false) CreateSectionRequest body) {
    String title = body != null ? body.title() : null;
    UUID sectionId = documents.createSectionOrThrow(userId, docId, title);
    return ResponseEntity.status(HttpStatus.CREATED).body(new SectionCreatedResponse(sectionId));
  }

  @GetMapping("/documents/{id}/content-versions")
  public ResponseEntity<ContentVersionsResponse> listContentVersions(
      @RequestAttribute(DevUserFilter.USER_ID_ATTR) UUID userId,
      @PathVariable("id") UUID docId,
      @RequestParam(name = "limit", defaultValue = "50") int limit,
      @RequestParam(name = "offset", defaultValue = "0") long offset) {
    var payload = documents.listContentVersionsOrThrow(userId, docId, limit, offset);
    return ResponseEntity.ok(payload);
  }

  @PatchMapping("/documents/{id}")
  public ResponseEntity<DocumentEnvelopeResponse> update(
      @RequestAttribute(DevUserFilter.USER_ID_ATTR) UUID userId,
      @PathVariable("id") UUID docId,
      @RequestBody @Valid UpdateDocumentRequest body) {
    String title = body.title();
    boolean updateParent = body.parent_id() != null;
    UUID parentId = null;
    if (updateParent) {
      parentId = UUID.fromString(body.parent_id().trim());
    }
    var row = documents.updateOrThrow(userId, docId, title, parentId, updateParent);
    return ResponseEntity.ok(new DocumentEnvelopeResponse(DocumentResponse.from(row)));
  }

  @DeleteMapping("/documents/{id}")
  public ResponseEntity<Void> delete(
      @RequestAttribute(DevUserFilter.USER_ID_ATTR) UUID userId, @PathVariable("id") UUID docId) {
    documents.deleteOrThrow(userId, docId);
    return ResponseEntity.noContent().build();
  }

  @DeleteMapping("/documents/{id}/members/{userId}")
  public ResponseEntity<Void> removeMember(
      @RequestAttribute(DevUserFilter.USER_ID_ATTR) UUID actingUserId,
      @PathVariable("id") UUID docId,
      @PathVariable("userId") UUID memberUserId) {
    documents.removeMemberOrThrow(actingUserId, docId, memberUserId);
    return ResponseEntity.noContent().build();
  }

  @PostMapping("/documents/{id}/share-links")
  public ResponseEntity<ShareLinkCreatedResponse> createShareLink(
      @RequestAttribute(DevUserFilter.USER_ID_ATTR) UUID actingUserId,
      @PathVariable("id") UUID docId,
      @RequestBody @Valid CreateShareLinkRequest body) {
    var payload =
        documents.createShareLinkOrThrow(
            actingUserId, docId, body.role(), body.expires_at(), body.access(), body.invited_email());
    return ResponseEntity.status(HttpStatus.CREATED).body(payload);
  }
}
