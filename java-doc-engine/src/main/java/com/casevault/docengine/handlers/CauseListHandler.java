package com.casevault.docengine.handlers;

import com.casevault.docengine.config.EngineConfig;
import com.casevault.docengine.dto.CauseListRequest;
import com.casevault.docengine.http.BinaryStreamReader;
import com.casevault.docengine.http.EngineException;
import com.casevault.docengine.http.HttpResponseWriter;
import com.casevault.docengine.http.InternalAuthFilter;
import com.casevault.docengine.http.RequestTimeoutRunner;
import com.casevault.docengine.pdf.CauseListGenerator;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.sun.net.httpserver.HttpExchange;

public final class CauseListHandler implements InternalAuthFilter.RequestHandler {
    private final EngineConfig config;
    private final CauseListGenerator generator;
    private final RequestTimeoutRunner timeoutRunner;

    public CauseListHandler(
            EngineConfig config, CauseListGenerator generator, RequestTimeoutRunner timeoutRunner) {
        this.config = config;
        this.generator = generator;
        this.timeoutRunner = timeoutRunner;
    }

    @Override
    public void handle(HttpExchange exchange, String requestId) throws Exception {
        byte[] jsonBytes = BinaryStreamReader.readBoundedBody(exchange, config.getMaxJsonBytes());
        CauseListRequest request;
        try {
            request = HttpResponseWriter.mapper().readValue(jsonBytes, CauseListRequest.class);
        } catch (JsonProcessingException e) {
            throw new EngineException(400, "INVALID_REQUEST", "Cause list JSON is malformed.", e);
        }

        CauseListGenerator.GeneratedPdf pdf = timeoutRunner.run(
                () -> generator.generate(request),
                config.getProcessingTimeoutMs()
        );
        HttpResponseWriter.writePdf(exchange, pdf.pdfBytes(), pdf.sha256Hex(), pdf.pageCount(), requestId);
    }
}
