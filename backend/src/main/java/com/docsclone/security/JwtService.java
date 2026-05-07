package com.docsclone.security;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Instant;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

@Component
public class JwtService {

  private static final Base64.Encoder URL_ENCODER = Base64.getUrlEncoder().withoutPadding();
  private static final Base64.Decoder URL_DECODER = Base64.getUrlDecoder();
  private static final ObjectMapper JSON = new ObjectMapper();
  private static final TypeReference<Map<String, Object>> MAP_TYPE = new TypeReference<>() {};

  private final byte[] secret;
  private final long expSeconds;

  public JwtService(
      @Value("${app.jwt-secret}") String secret, @Value("${app.jwt-exp-seconds}") long expSeconds) {
    this.secret = secret.getBytes(StandardCharsets.UTF_8);
    this.expSeconds = expSeconds;
  }

  public String issueToken(UUID userId) {
    long now = Instant.now().getEpochSecond();
    Map<String, Object> header = Map.of("alg", "HS256", "typ", "JWT");
    Map<String, Object> payload = new LinkedHashMap<>();
    payload.put("sub", userId.toString());
    payload.put("iat", now);
    payload.put("exp", now + expSeconds);
    String headerPart = encodeJson(header);
    String payloadPart = encodeJson(payload);
    String signingInput = headerPart + "." + payloadPart;
    String signature = sign(signingInput);
    return signingInput + "." + signature;
  }

  public Optional<UUID> parseUserId(String token) {
    try {
      String[] parts = token.split("\\.");
      if (parts.length != 3) {
        return Optional.empty();
      }
      String signingInput = parts[0] + "." + parts[1];
      String expectedSig = sign(signingInput);
      if (!MessageDigest.isEqual(parts[2].getBytes(StandardCharsets.UTF_8), expectedSig.getBytes(StandardCharsets.UTF_8))) {
        return Optional.empty();
      }
      Map<String, Object> claims = decodeJson(parts[1]);
      Object sub = claims.get("sub");
      Object exp = claims.get("exp");
      if (!(sub instanceof String) || exp == null) {
        return Optional.empty();
      }
      long expValue = ((Number) exp).longValue();
      if (Instant.now().getEpochSecond() >= expValue) {
        return Optional.empty();
      }
      return Optional.of(UUID.fromString((String) sub));
    } catch (Exception e) {
      return Optional.empty();
    }
  }

  private String sign(String signingInput) {
    try {
      Mac mac = Mac.getInstance("HmacSHA256");
      mac.init(new SecretKeySpec(secret, "HmacSHA256"));
      byte[] digest = mac.doFinal(signingInput.getBytes(StandardCharsets.UTF_8));
      return URL_ENCODER.encodeToString(digest);
    } catch (Exception e) {
      throw new IllegalStateException("Cannot sign JWT", e);
    }
  }

  private static String encodeJson(Map<String, Object> value) {
    try {
      byte[] json = JSON.writeValueAsBytes(value);
      return URL_ENCODER.encodeToString(json);
    } catch (Exception e) {
      throw new IllegalStateException("Cannot encode JWT section", e);
    }
  }

  private static Map<String, Object> decodeJson(String encoded) {
    try {
      byte[] json = URL_DECODER.decode(encoded);
      return JSON.readValue(json, MAP_TYPE);
    } catch (Exception e) {
      throw new IllegalStateException("Cannot decode JWT payload", e);
    }
  }
}
