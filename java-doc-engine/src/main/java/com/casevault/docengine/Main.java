package com.casevault.docengine;

import com.casevault.docengine.config.EngineConfig;
import com.casevault.docengine.handlers.CauseListHandler;
import com.casevault.docengine.handlers.FeeReceiptHandler;
import com.casevault.docengine.handlers.HealthHandler;
import com.casevault.docengine.handlers.MergeBriefPackHandler;
import com.casevault.docengine.handlers.ValidateHashHandler;
import com.casevault.docengine.http.InternalAuthFilter;
import com.casevault.docengine.http.RequestTimeoutRunner;
import com.casevault.docengine.pdf.BriefPackMerger;
import com.casevault.docengine.pdf.CauseListGenerator;
import com.casevault.docengine.pdf.FeeReceiptGenerator;
import com.casevault.docengine.pdf.PdfValidator;
import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.util.concurrent.Executors;

public final class Main {
    private Main() {}

    public static void main(String[] args) throws IOException {
        EngineConfig config = EngineConfig.fromEnv();
        HttpServer server = createServer(config);
        server.start();
        System.out.printf(
                "[doc-engine] CaseVault Core Java PDF Engine listening on port %d (maxPdf=%dB, maxPack=%dB, maxPages=%d)%n",
                config.getPort(), config.getMaxPdfBytes(), config.getMaxPackBytes(), config.getMaxPdfPages());
    }

    public static HttpServer createServer(EngineConfig config) throws IOException {
        PdfValidator validator = new PdfValidator(config.getMaxPdfBytes(), config.getMaxPdfPages());
        BriefPackMerger merger = new BriefPackMerger(config.getMaxPdfPages(), 1000);
        CauseListGenerator causeListGenerator = new CauseListGenerator();
        FeeReceiptGenerator feeReceiptGenerator = new FeeReceiptGenerator();
        RequestTimeoutRunner timeoutRunner =
                new RequestTimeoutRunner(config.getWorkerThreads(), config.getWorkerQueueCapacity());

        HttpServer server = HttpServer.create(new InetSocketAddress(config.getPort()), 32);
        server.setExecutor(Executors.newFixedThreadPool(config.getHttpThreads()));

        // Readiness endpoint (no secrets exposed)
        server.createContext("/internal/v1/health", new HealthHandler());

        // Internal authenticated endpoints
        String token = config.getInternalToken();
        server.createContext(
                "/internal/v1/pdf/validate-and-hash",
                new InternalAuthFilter(token, "POST", new ValidateHashHandler(config, validator, timeoutRunner)));
        server.createContext(
                "/internal/v1/pdf/merge-brief-pack",
                new InternalAuthFilter(token, "POST", new MergeBriefPackHandler(config, merger, timeoutRunner)));
        server.createContext(
                "/internal/v1/pdf/generate/cause-list",
                new InternalAuthFilter(token, "POST", new CauseListHandler(config, causeListGenerator, timeoutRunner)));
        server.createContext(
                "/internal/v1/pdf/generate/fee-receipt",
                new InternalAuthFilter(token, "POST", new FeeReceiptHandler(config, feeReceiptGenerator, timeoutRunner)));

        Runtime.getRuntime().addShutdownHook(new Thread(() -> {
            System.out.println("[doc-engine] Shutting down gracefully...");
            server.stop(2);
            timeoutRunner.close();
        }));

        return server;
    }
}
