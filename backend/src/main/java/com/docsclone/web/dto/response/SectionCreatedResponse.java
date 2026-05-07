package com.docsclone.web.dto.response;

import com.fasterxml.jackson.annotation.JsonProperty;
import java.util.UUID;

public record SectionCreatedResponse(@JsonProperty("section_id") UUID section_id) {}
