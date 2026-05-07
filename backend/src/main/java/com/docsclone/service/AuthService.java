package com.docsclone.service;

import com.docsclone.repository.UserRepository;
import com.docsclone.web.dto.response.AuthUserBody;
import com.docsclone.web.dto.response.UserResponse;
import com.docsclone.web.exception.ApiException;
import java.util.Optional;
import java.util.UUID;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class AuthService {

  private final UserRepository users;
  private final BCryptPasswordEncoder bcrypt = new BCryptPasswordEncoder();

  public AuthService(UserRepository users) {
    this.users = users;
  }

  /** Returns user payload when the user exists. */
  public Optional<AuthUserBody> findUserBody(UUID id) {
    return users.findResponseById(id).map(AuthUserBody::new);
  }

  public AuthUserBody findUserBodyOrThrow(UUID id) {
    return findUserBody(id).orElseThrow(() -> ApiException.unauthorized("Not signed in"));
  }

  public boolean emailExists(String email) {
    if (email == null || email.isBlank()) {
      return false;
    }
    String normalized = email.trim().toLowerCase();
    return users.existsByEmail(normalized);
  }

  @Transactional
  public Optional<AuthUserBody> register(String email, String password, String displayName) {
    if (email == null || email.isBlank()) {
      return Optional.empty();
    }
    if (password == null || password.length() < 8) {
      return Optional.empty();
    }
    String normalized = email.trim().toLowerCase();
    String hash = bcrypt.encode(password);
    String name =
        (displayName != null && !displayName.isBlank())
            ? displayName.trim()
            : localPart(normalized);
    try {
      return users
          .insertUser(normalized, name, hash)
          .map(id -> new AuthUserBody(new UserResponse(id.toString(), normalized, name)));
    } catch (DuplicateKeyException e) {
      return Optional.empty();
    }
  }

  @Transactional
  public AuthUserBody registerOrThrow(String email, String password, String displayName) {
    if (emailExists(email)) {
      throw ApiException.conflict("Email already registered");
    }
    return register(email, password, displayName)
        .orElseThrow(() -> ApiException.badRequest("Could not create account"));
  }

  public Optional<AuthUserBody> login(String email, String password) {
    if (email == null || email.isBlank() || password == null) {
      return Optional.empty();
    }
    String normalized = email.trim().toLowerCase();
    var auth = users.findAuthByEmail(normalized);
    if (auth.isEmpty()) {
      return Optional.empty();
    }
    UUID id = auth.get().id();
    String storedHash = auth.get().passwordHash();
    String display = auth.get().displayName();
    if (storedHash == null || !bcrypt.matches(password, storedHash)) {
      return Optional.empty();
    }
    return Optional.of(new AuthUserBody(new UserResponse(id.toString(), normalized, display)));
  }

  public AuthUserBody loginOrThrow(String email, String password) {
    return login(email, password)
        .orElseThrow(() -> ApiException.unauthorized("Invalid email or password"));
  }

  private static String localPart(String email) {
    int at = email.indexOf('@');
    if (at > 0) {
      return email.substring(0, Math.min(at, 120));
    }
    return email.length() > 120 ? email.substring(0, 120) : email;
  }
}
