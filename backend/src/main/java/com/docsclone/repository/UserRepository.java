package com.docsclone.repository;

import com.docsclone.web.dto.response.UserResponse;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

@Repository
public class UserRepository {

  public record UserAuthRecord(UUID id, String passwordHash, String displayName) {}

  private final JdbcTemplate jdbc;

  public UserRepository(JdbcTemplate jdbc) {
    this.jdbc = jdbc;
  }

  public boolean existsById(UUID id) {
    Integer count = jdbc.queryForObject("SELECT COUNT(*)::int FROM users WHERE id = ?", Integer.class, id);
    return count != null && count > 0;
  }

  public boolean existsByEmail(String normalizedEmail) {
    Integer count =
        jdbc.queryForObject(
            "SELECT COUNT(*)::int FROM users WHERE email = ?", Integer.class, normalizedEmail);
    return count != null && count > 0;
  }

  public Optional<UserResponse> findResponseById(UUID id) {
    return jdbc
        .query(
            "SELECT id, email, display_name FROM users WHERE id = ?",
            (rs, rowNum) ->
                new UserResponse(
                    rs.getObject("id", UUID.class).toString(),
                    rs.getString("email"),
                    rs.getString("display_name")),
            id)
        .stream()
        .findFirst();
  }

  public Optional<UserAuthRecord> findAuthByEmail(String normalizedEmail) {
    return jdbc
        .query(
            "SELECT id, password_hash, display_name FROM users WHERE email = ? LIMIT 1",
            (rs, rowNum) ->
                new UserAuthRecord(
                    rs.getObject("id", UUID.class),
                    rs.getString("password_hash"),
                    rs.getString("display_name")),
            normalizedEmail)
        .stream()
        .findFirst();
  }

  public Optional<UUID> insertUser(String normalizedEmail, String displayName, String passwordHash) {
    UUID id =
        jdbc.queryForObject(
            """
            INSERT INTO users (email, display_name, password_hash)
            VALUES (?, ?, ?)
            RETURNING id
            """,
            UUID.class,
            normalizedEmail,
            displayName,
            passwordHash);
    return Optional.ofNullable(id);
  }
}
