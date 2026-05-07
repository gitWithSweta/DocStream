package com.docsclone.web.dto.response;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.fasterxml.jackson.annotation.JsonInclude.Include;

/** Login / register success — {@code { "user": ..., "token": ... }}; token omitted when null. */
@JsonInclude(Include.NON_NULL)
public record AuthSessionResponse(UserResponse user, String token) {}
