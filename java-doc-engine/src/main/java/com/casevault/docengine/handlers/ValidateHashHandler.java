package com.casevault.docengine.handlers;

import com.casevault.docengine.config.EngineConfig;
import com.casevault.docengine.dto.ValidationResult;
import com.casevault.docengine.http.BinaryStreamReader;
import com.casevault.docengine.http.HttpResponseWriter;
import com.casevault.docengine.http.InternalAuthFilter;
import com.casevault.docengine.http.RequestTimeoutRunner;
import com.casevault.docengine.pdf.PdfValidator;
import com.sun.net.httpserver.HttpExchange;

public final class ValidateHashHandler implements InternalAuthFilter.RequestHandler {
    private final EngineConfig config;
    private final PdfValidator validator;
    private final RequestTimeoutRunner timeoutRunner;

    public ValidateHashHandler(
            EngineConfig config, PdfValidator validator, RequestTimeoutRunner timeoutRunner) {
        this.config = config;
        this.validator = validator;
        this.timeoutRunner = timeoutRunner;
    }

    @Override
    public void handle(HttpExchange exchange, String requestId) throws Exception {
        byte[] pdfBytes = BinaryStreamReader.readBoundedBody(exchange, config.getMaxPdfBytes());
        ValidationResult result = timeoutRunner.run(
                () -> validator.validateAndHash(pdfBytes, requestId),
                config.getProcessingTimeoutMs()
        );
        HttpResponseWriter.writeJson(exchange, 200, result, requestId);
    }
}
