package com.docsclone.web.dto.response;

import com.fasterxml.jackson.annotation.JsonProperty;

public record SharedDocumentResponse(
    DocumentResponse document, @JsonProperty("share_role") String shareRole) {}
