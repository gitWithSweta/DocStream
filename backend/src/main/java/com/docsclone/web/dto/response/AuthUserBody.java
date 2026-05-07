package com.docsclone.web.dto.response;

/** {@code GET /v1/auth/me} — body shape {@code { "user": ... }}. */
public record AuthUserBody(UserResponse user) {}
