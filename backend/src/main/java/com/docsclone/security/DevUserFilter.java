package com.docsclone.security;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

@Component
@Order(Ordered.HIGHEST_PRECEDENCE)
public class DevUserFilter extends OncePerRequestFilter {

  private static final Logger log = LoggerFactory.getLogger(DevUserFilter.class);
  public static final String USER_ID_ATTR = "com.docsclone.userId";
  private static final String BEARER_PREFIX = "Bearer ";
  private final JwtService jwt;

  public DevUserFilter(JwtService jwt) {
    this.jwt = jwt;
  }

  @Override
  protected void doFilterInternal(
      HttpServletRequest request, HttpServletResponse response, FilterChain filterChain)
      throws ServletException, IOException {
    String path = request.getRequestURI();
    String method = request.getMethod();
    String remoteAddr = request.getRemoteAddr();
    log.debug("Auth filter hit: method={}, path={}, remoteAddr={}", method, path, remoteAddr);

    if (path.equals("/health") || path.startsWith("/health/")) {
      log.trace("Skipping auth for health endpoint: {}", path);
      filterChain.doFilter(request, response);
      return;
    }
    if (path.equals("/v1/auth/login") || path.equals("/v1/auth/register")) {
      log.trace("Skipping auth for public auth endpoint: {}", path);
      filterChain.doFilter(request, response);
      return;
    }
    if (path.startsWith("/v1/shared/")) {
      log.trace("Skipping auth for shared endpoint: {}", path);
      filterChain.doFilter(request, response);
      return;
    }

    String auth = request.getHeader("Authorization");
    if (auth == null || !auth.startsWith(BEARER_PREFIX)) {
      log.warn("Unauthorized request: missing/invalid bearer header, method={}, path={}", method, path);
      response.setStatus(HttpServletResponse.SC_UNAUTHORIZED);
      response.setContentType("application/json");
      response.getWriter().write("{\"error\":\"Missing bearer token\"}");
      return;
    }

    String token = auth.substring(BEARER_PREFIX.length()).trim();
    log.debug("Bearer token received for method={}, path={} (token length={})", method, path, token.length());
    var userId = jwt.parseUserId(token);
    if (userId.isEmpty()) {
      log.warn("Unauthorized request: invalid/expired token, method={}, path={}", method, path);
      response.setStatus(HttpServletResponse.SC_UNAUTHORIZED);
      response.setContentType("application/json");
      response.getWriter().write("{\"error\":\"Invalid or expired token\"}");
      return;
    }

    log.info("Authenticated request: method={}, path={}, userId={}", method, path, userId.get());
    request.setAttribute(USER_ID_ATTR, userId.get());
    filterChain.doFilter(request, response);
  }
}
