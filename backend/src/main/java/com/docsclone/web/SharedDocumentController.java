package com.docsclone.web;

import com.docsclone.repository.UserRepository;
import com.docsclone.security.JwtService;
import com.docsclone.service.DocumentService;
import com.docsclone.web.dto.response.SectionsListResponse;
import com.docsclone.web.dto.response.SharedDocumentResponse;
import com.docsclone.web.exception.ApiException;
import java.util.UUID;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/v1/shared")
public class SharedDocumentController {

  private final DocumentService documents;
  private final JwtService jwt;
  private final UserRepository users;

  public SharedDocumentController(DocumentService documents, JwtService jwt, UserRepository users) {
    this.documents = documents;
    this.jwt = jwt;
    this.users = users;
  }

  /**
   * Opens a document using a raw share token (from invite link). No JWT required.
   */
  @GetMapping("/documents/{docId}/sections")
  public ResponseEntity<SectionsListResponse> listSectionsByShareToken(
      @PathVariable("docId") UUID docId,
      @RequestParam("token") String token,
      @org.springframework.web.bind.annotation.RequestHeader(
              name = "Authorization",
              required = false)
          String authorization) {
    String requesterEmail = resolveRequesterEmail(authorization);
    return ResponseEntity.ok(documents.listSectionsForShareOrThrow(docId, token, requesterEmail));
  }

  @GetMapping("/documents/{docId}")
  public ResponseEntity<SharedDocumentResponse> getByShareToken(
      @PathVariable("docId") UUID docId,
      @RequestParam("token") String token,
      @org.springframework.web.bind.annotation.RequestHeader(
              name = "Authorization",
              required = false)
          String authorization) {
    String requesterEmail = resolveRequesterEmail(authorization);
    DocumentService.ShareAccessResult result =
        documents.findDocumentByShareToken(docId, token, requesterEmail);
    return switch (result.status()) {
      case OK -> ResponseEntity.ok(result.payload());
      case INVALID_OR_EXPIRED -> throw ApiException.notFound("Invalid or expired invite link");
      case LOGIN_REQUIRED ->
          throw ApiException.forbidden("Ask for access", "Please sign in with the invited email.");
      case ASK_FOR_ACCESS ->
          throw ApiException.forbidden(
              "Ask for access", "This invite is restricted to a different email.");
    };
  }

  private String resolveRequesterEmail(String authorization) {
    if (authorization == null || !authorization.startsWith("Bearer ")) {
      return null;
    }
    String token = authorization.substring("Bearer ".length()).trim();
    return jwt.parseUserId(token)
        .flatMap(users::findResponseById)
        .map(u -> u.email() != null ? u.email().trim().toLowerCase() : null)
        .orElse(null);
  }
}
