package com.casevault.docengine.handlers;

import com.casevault.docengine.http.HttpResponseWriter;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpHandler;
import java.io.IOException;
import java.util.Map;

public final class HealthHandler implements HttpHandler {
    @Override
    public void handle(HttpExchange exchange) throws IOException {
        try {
            if (!"GET".equalsIgnoreCase(exchange.getRequestMethod())) {
                HttpResponseWriter.writeError(exchange, 405, "METHOD_NOT_ALLOWED", "Expected GET.", null);
                return;
            }
            HttpResponseWriter.writeJson(exchange, 200, Map.of("status", "ok"), null);
        } finally {
            exchange.close();
        }
    }
}
