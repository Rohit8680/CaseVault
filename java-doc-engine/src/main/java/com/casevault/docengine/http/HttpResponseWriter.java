package com.casevault.docengine.http;

import com.casevault.docengine.dto.ErrorResponse;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.sun.net.httpserver.Headers;
import com.sun.net.httpserver.HttpExchange;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;

public final class HttpResponseWriter {
    private static final ObjectMapper MAPPER = new ObjectMapper();

    private HttpResponseWriter() {}

    public static void writeJson(HttpExchange exchange, int status, Object payload, String requestId)
            throws IOException {
        byte[] body = MAPPER.writeValueAsBytes(payload);
        Headers headers = exchange.getResponseHeaders();
        setSecurityHeaders(headers, requestId);
        headers.set("Content-Type", "application/json; charset=utf-8");
        exchange.sendResponseHeaders(status, body.length);
        try (OutputStream os = exchange.getResponseBody()) {
            os.write(body);
        }
    }

    public static void writeError(
            HttpExchange exchange, int status, String code, String message, String requestId)
            throws IOException {
        writeJson(exchange, status, ErrorResponse.of(code, message, requestId), requestId);
    }

    public static void writePdf(
            HttpExchange exchange,
            byte[] pdfBytes,
            String sha256Hex,
            int pageCount,
            String requestId)
            throws IOException {
        Headers headers = exchange.getResponseHeaders();
        setSecurityHeaders(headers, requestId);
        headers.set("Content-Type", "application/pdf");
        headers.set("X-SHA256-Hex", sha256Hex);
        headers.set("X-Page-Count", String.valueOf(pageCount));
        exchange.sendResponseHeaders(200, pdfBytes.length);
        try (OutputStream os = exchange.getResponseBody()) {
            os.write(pdfBytes);
        }
    }

    private static void setSecurityHeaders(Headers headers, String requestId) {
        headers.set("X-Content-Type-Options", "nosniff");
        headers.set("Cache-Control", "no-store");
        if (requestId != null && !requestId.isBlank()) {
            headers.set("X-Request-Id", requestId);
        }
    }

    public static ObjectMapper mapper() {
        return MAPPER;
    }

    public static String readUtf8(byte[] bytes) {
        return new String(bytes, StandardCharsets.UTF_8);
    }
}
