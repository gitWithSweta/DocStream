package com.docsclone.web.dto.response;

import com.fasterxml.jackson.annotation.JsonProperty;
import java.util.UUID;

public record DocumentSectionSummaryResponse(
    @JsonProperty("id") UUID id,
    @JsonProperty("ordinal") int ordinal,
    @JsonProperty("title") String title) {}
