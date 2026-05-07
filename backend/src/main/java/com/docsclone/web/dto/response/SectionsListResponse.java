package com.docsclone.web.dto.response;

import com.fasterxml.jackson.annotation.JsonProperty;
import java.util.List;

public record SectionsListResponse(
    @JsonProperty("sections") List<DocumentSectionSummaryResponse> sections) {}
