package com.docsclone.web.dto;

import com.fasterxml.jackson.annotation.JsonProperty;

public record CreateSectionRequest(
    @JsonProperty("title") String title) {}
