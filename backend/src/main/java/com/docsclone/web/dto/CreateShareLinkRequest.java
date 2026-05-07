package com.docsclone.web.dto;

import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.Pattern;

public record CreateShareLinkRequest(
    @Pattern(
            regexp = "^(owner|editor|commenter|viewer)?$",
            message = "role must be owner/editor/commenter/viewer")
        String role,
    String expires_at,
    @Pattern(regexp = "^(anyone|email)?$", message = "access must be anyone/email")
        String access,
    @Email(message = "invited_email must be a valid email") String invited_email) {}
