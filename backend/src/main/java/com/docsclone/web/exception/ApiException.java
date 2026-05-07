package com.docsclone.web.exception;

import org.springframework.http.HttpStatus;

/** Application error with HTTP status and optional hint for clients. */
public final class ApiException extends RuntimeException {

  private final HttpStatus status;
  private final String hint;

  public ApiException(HttpStatus status, String message, String hint) {
    super(message);
    this.status = status;
    this.hint = hint;
  }

  public HttpStatus getStatus() {
    return status;
  }

  /** Optional extra context; omitted from JSON when null. */
  public String getHint() {
    return hint;
  }

  public static ApiException badRequest(String message) {
    return new ApiException(HttpStatus.BAD_REQUEST, message, null);
  }

  public static ApiException unauthorized(String message) {
    return new ApiException(HttpStatus.UNAUTHORIZED, message, null);
  }

  public static ApiException forbidden(String message) {
    return new ApiException(HttpStatus.FORBIDDEN, message, null);
  }

  public static ApiException forbidden(String message, String hint) {
    return new ApiException(HttpStatus.FORBIDDEN, message, hint);
  }

  public static ApiException notFound(String message) {
    return new ApiException(HttpStatus.NOT_FOUND, message, null);
  }

  public static ApiException conflict(String message) {
    return new ApiException(HttpStatus.CONFLICT, message, null);
  }
}
