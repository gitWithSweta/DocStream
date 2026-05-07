package com.docsclone.web.dto.response;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.fasterxml.jackson.annotation.JsonInclude.Include;
import com.fasterxml.jackson.annotation.JsonProperty;

@JsonInclude(Include.NON_NULL)
public record ShareLinkResponse(
    String id,
    String role,
    @JsonProperty("expires_at") String expiresAt,
    @JsonProperty("allowed_email") String allowedEmail) {}
