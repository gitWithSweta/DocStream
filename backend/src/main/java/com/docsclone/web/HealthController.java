package com.docsclone.web;

import com.docsclone.web.dto.response.HealthResponse;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class HealthController {

  private final JdbcTemplate jdbc;

  public HealthController(JdbcTemplate jdbc) {
    this.jdbc = jdbc;
  }

  @GetMapping("/health")
  public HealthResponse health() {
    try {
      jdbc.queryForObject("SELECT 1", Integer.class);
      return new HealthResponse(true, true);
    } catch (Exception e) {
      return new HealthResponse(false, false);
    }
  }
}
