package com.casevault.docengine.config;

public final class EngineConfig {
    private final int port;
    private final String internalToken;
    private final int maxPdfBytes;
    private final int maxPackBytes;
    private final int maxPdfPages;
    private final int maxPackItems;
    private final int maxJsonBytes;
    private final long processingTimeoutMs;
    private final long mergeTimeoutMs;
    private final int httpThreads;
    private final int workerThreads;
    private final int workerQueueCapacity;

    public EngineConfig(
            int port,
            String internalToken,
            int maxPdfBytes,
            int maxPackBytes,
            int maxPdfPages,
            int maxPackItems,
            int maxJsonBytes,
            long processingTimeoutMs,
            long mergeTimeoutMs,
            int httpThreads,
            int workerThreads,
            int workerQueueCapacity) {
        if (internalToken == null || internalToken.isBlank() || internalToken.length() < 16) {
            throw new IllegalArgumentException(
                    "INTERNAL_SERVICE_TOKEN must be configured and at least 16 characters long.");
        }
        this.port = port;
        this.internalToken = internalToken;
        this.maxPdfBytes = maxPdfBytes;
        this.maxPackBytes = maxPackBytes;
        this.maxPdfPages = maxPdfPages;
        this.maxPackItems = maxPackItems;
        this.maxJsonBytes = maxJsonBytes;
        this.processingTimeoutMs = processingTimeoutMs;
        this.mergeTimeoutMs = mergeTimeoutMs;
        this.httpThreads = httpThreads;
        this.workerThreads = workerThreads;
        this.workerQueueCapacity = workerQueueCapacity;
    }

    public static EngineConfig fromEnv() {
        return new EngineConfig(
                getIntEnv("JAVA_DOC_ENGINE_PORT", 8081),
                System.getenv("INTERNAL_SERVICE_TOKEN"),
                getIntEnv("JAVA_MAX_PDF_BYTES", 20 * 1024 * 1024),
                getIntEnv("JAVA_MAX_PACK_BYTES", 60 * 1024 * 1024),
                getIntEnv("JAVA_MAX_PDF_PAGES", 500),
                getIntEnv("JAVA_MAX_PACK_ITEMS", 25),
                getIntEnv("JAVA_MAX_JSON_BYTES", 2 * 1024 * 1024),
                getLongEnv("JAVA_PROCESSING_TIMEOUT_MS", 10_000L),
                getLongEnv("JAVA_MERGE_TIMEOUT_MS", 35_000L),
                getIntEnv("JAVA_HTTP_THREADS", 8),
                getIntEnv("JAVA_WORKER_THREADS", 4),
                getIntEnv("JAVA_WORKER_QUEUE_CAPACITY", 16)
        );
    }

    private static int getIntEnv(String key, int defaultValue) {
        String raw = System.getenv(key);
        if (raw == null || raw.isBlank()) {
            return defaultValue;
        }
        return Integer.parseInt(raw.trim());
    }

    private static long getLongEnv(String key, long defaultValue) {
        String raw = System.getenv(key);
        if (raw == null || raw.isBlank()) {
            return defaultValue;
        }
        return Long.parseLong(raw.trim());
    }

    public int getPort() { return port; }
    public String getInternalToken() { return internalToken; }
    public int getMaxPdfBytes() { return maxPdfBytes; }
    public int getMaxPackBytes() { return maxPackBytes; }
    public int getMaxPdfPages() { return maxPdfPages; }
    public int getMaxPackItems() { return maxPackItems; }
    public int getMaxJsonBytes() { return maxJsonBytes; }
    public long getProcessingTimeoutMs() { return processingTimeoutMs; }
    public long getMergeTimeoutMs() { return mergeTimeoutMs; }
    public int getHttpThreads() { return httpThreads; }
    public int getWorkerThreads() { return workerThreads; }
    public int getWorkerQueueCapacity() { return workerQueueCapacity; }
}
