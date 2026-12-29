package com.casevault.docengine.http;

import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpHandler;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.UUID;

public final class InternalAuthFilter implements HttpHandler {
    private static final String HEADER_TOKEN = "X-Internal-Token";
    private static final String HEADER_REQUEST_ID = "X-Request-Id";

    private final byte[] expectedTokenBytes;
    private final String expectedMethod;
    private final RequestHandler delegate;

    @FunctionalInterface
    public interface RequestHandler {
        void handle(HttpExchange exchange, String requestId) throws Exception;
    }

    public InternalAuthFilter(String expectedToken, String expectedMethod, RequestHandler delegate) {
        this.expectedTokenBytes = expectedToken.getBytes(StandardCharsets.UTF_8);
        this.expectedMethod = expectedMethod;
        this.delegate = delegate;
    }

    @Override
    public void handle(HttpExchange exchange) throws IOException {
        String requestId = resolveRequestId(exchange);
        try {
            if (!expectedMethod.equalsIgnoreCase(exchange.getRequestMethod())) {
                HttpResponseWriter.writeError(
                        exchange, 405, "METHOD_NOT_ALLOWED",
                        "Expected HTTP " + expectedMethod, requestId);
                return;
            }

            String provided = exchange.getRequestHeaders().getFirst(HEADER_TOKEN);
            if (provided == null || !constantTimeEquals(provided.getBytes(StandardCharsets.UTF_8))) {
                HttpResponseWriter.writeError(
                        exchange, 401, "UNAUTHORIZED",
                        "Missing or invalid internal service token.", requestId);
                return;
            }

            delegate.handle(exchange, requestId);
        } catch (EngineException e) {
            HttpResponseWriter.writeError(
                    exchange, e.getHttpStatus(), e.getErrorCode(), e.getMessage(), requestId);
        } catch (Exception e) {
            System.err.printf("[doc-engine] requestId=%s unhandled error: %s%n",
                    requestId, e.getClass().getSimpleName() + ": " + e.getMessage());
            HttpResponseWriter.writeError(
                    exchange, 500, "INTERNAL_ERROR",
                    "Document engine failed to process request.", requestId);
        } finally {
            exchange.close();
        }
    }

    private boolean constantTimeEquals(byte[] actual) {
        return MessageDigest.isEqual(expectedTokenBytes, actual);
    }

    private static String resolveRequestId(HttpExchange exchange) {
        String raw = exchange.getRequestHeaders().getFirst(HEADER_REQUEST_ID);
        if (raw != null && raw.matches("^[A-Za-z0-9._-]{1,64}$")) {
            return raw;
        }
        return "req_" + UUID.randomUUID().toString().replace("-", "").substring(0, 16);
    }
}
