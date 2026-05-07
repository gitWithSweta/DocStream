package com.docsclone.web.dto;

import java.time.OffsetDateTime;
import java.util.UUID;

public record DocumentRow(UUID id, String title, OffsetDateTime createdAt, OffsetDateTime updatedAt) {}
