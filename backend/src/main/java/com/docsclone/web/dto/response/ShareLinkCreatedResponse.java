package com.docsclone.web.dto.response;

import com.fasterxml.jackson.annotation.JsonProperty;

public record ShareLinkCreatedResponse(
    @JsonProperty("share_link") ShareLinkResponse shareLink, String token) {}
