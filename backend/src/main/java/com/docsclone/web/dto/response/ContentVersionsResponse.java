package com.docsclone.web.dto.response;

import com.fasterxml.jackson.annotation.JsonProperty;
import java.util.List;

/**
 * Document “version head” points at latest persisted revision; {@code versions} lists recent
 * append-only entries (newest first).
 */
public record ContentVersionsResponse(
    @JsonProperty("latest_revision") Long latestRevision,
    List<ContentVersionEntry> versions) {}
