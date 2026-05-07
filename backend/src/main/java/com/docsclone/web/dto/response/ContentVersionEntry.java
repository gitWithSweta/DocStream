package com.docsclone.web.dto.response;

import com.fasterxml.jackson.annotation.JsonProperty;

/** One persisted Yjs update chunk (append-only revision). */
public record ContentVersionEntry(long id, @JsonProperty("created_at") String createdAt) {}
