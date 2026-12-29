package com.casevault.docengine.handlers;

import com.casevault.docengine.config.EngineConfig;
import com.casevault.docengine.dto.BriefPackManifest;
import com.casevault.docengine.http.BinaryStreamReader;
import com.casevault.docengine.http.EngineException;
import com.casevault.docengine.http.HttpResponseWriter;
import com.casevault.docengine.http.InternalAuthFilter;
import com.casevault.docengine.http.RequestTimeoutRunner;
import com.casevault.docengine.pdf.BriefPackMerger;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.sun.net.httpserver.HttpExchange;

public final class MergeBriefPackHandler implements InternalAuthFilter.RequestHandler {
    private static final int MAX_MANIFEST_BYTES = 256 * 1024;

    private final EngineConfig config;
    private final BriefPackMerger merger;
    private final RequestTimeoutRunner timeoutRunner;

    public MergeBriefPackHandler(
            EngineConfig config, BriefPackMerger merger, RequestTimeoutRunner timeoutRunner) {
        this.config = config;
        this.merger = merger;
        this.timeoutRunner = timeoutRunner;
    }

    @Override
    public void handle(HttpExchange exchange, String requestId) throws Exception {
        byte[] packBytes = BinaryStreamReader.readBoundedBody(exchange, config.getMaxPackBytes());
        BinaryStreamReader.LengthPrefixedPack pack = BinaryStreamReader.parseLengthPrefixedPack(
                packBytes, MAX_MANIFEST_BYTES, config.getMaxPdfBytes(), config.getMaxPackItems());

        BriefPackManifest manifest;
        try {
            manifest = HttpResponseWriter.mapper().readValue(pack.manifestJsonBytes(), BriefPackManifest.class);
        } catch (JsonProcessingException e) {
            throw new EngineException(400, "INVALID_MANIFEST", "Manifest JSON is malformed.", e);
        }

        BriefPackMerger.MergedPdfResult merged = timeoutRunner.run(
                () -> merger.merge(manifest, pack.pdfItems()),
                config.getMergeTimeoutMs()
        );
        HttpResponseWriter.writePdf(
                exchange, merged.pdfBytes(), merged.sha256Hex(), merged.pageCount(), requestId);
    }
}
