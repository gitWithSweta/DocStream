package com.docsclone.web.dto.response;

import com.docsclone.web.dto.DocumentRow;
import com.fasterxml.jackson.annotation.JsonProperty;

public record DocumentResponse(
    String id,
    String title,
    @JsonProperty("created_at") String createdAt,
    @JsonProperty("updated_at") String updatedAt) {

  public static DocumentResponse from(DocumentRow row) {
    return new DocumentResponse(
        row.id().toString(),
        row.title(),
        row.createdAt().toString(),
        row.updatedAt().toString());
  }
}
