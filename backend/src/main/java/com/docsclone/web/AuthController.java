package com.docsclone.web;

import com.docsclone.security.DevUserFilter;
import com.docsclone.security.JwtService;
import com.docsclone.service.AuthService;
import com.docsclone.web.dto.LoginRequest;
import com.docsclone.web.dto.RegisterRequest;
import com.docsclone.web.dto.response.AuthSessionResponse;
import com.docsclone.web.dto.response.AuthUserBody;
import jakarta.validation.Valid;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestAttribute;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/v1/auth")
public class AuthController {

  private final AuthService auth;
  private final JwtService jwt;

  public AuthController(AuthService auth, JwtService jwt) {
    this.auth = auth;
    this.jwt = jwt;
  }

  @GetMapping("/me")
  public ResponseEntity<AuthUserBody> me(
      @RequestAttribute(DevUserFilter.USER_ID_ATTR) UUID userId) {
    return ResponseEntity.ok(auth.findUserBodyOrThrow(userId));
  }

  @PostMapping("/register")
  public ResponseEntity<AuthSessionResponse> register(
      @RequestBody @Valid RegisterRequest body) {
    AuthUserBody created = auth.registerOrThrow(body.email(), body.password(), body.displayName());
    return ResponseEntity.status(HttpStatus.CREATED).body(withToken(created));
  }

  @PostMapping("/login")
  public ResponseEntity<AuthSessionResponse> login(@RequestBody @Valid LoginRequest body) {
    AuthUserBody session = auth.loginOrThrow(body.email(), body.password());
    return ResponseEntity.ok(withToken(session));
  }

  private AuthSessionResponse withToken(AuthUserBody body) {
    try {
      String token = jwt.issueToken(UUID.fromString(body.user().id()));
      return new AuthSessionResponse(body.user(), token);
    } catch (IllegalArgumentException ignored) {
      return new AuthSessionResponse(body.user(), null);
    }
  }
}
