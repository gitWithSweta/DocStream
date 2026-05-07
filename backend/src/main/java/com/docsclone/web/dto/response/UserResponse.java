package com.docsclone.web.dto.response;

import com.fasterxml.jackson.annotation.JsonProperty;

public record UserResponse(
    String id, String email, @JsonProperty("display_name") String displayName) {}
