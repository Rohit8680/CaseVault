package com.casevault.docengine.http;

import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.Callable;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Future;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;

public final class RequestTimeoutRunner implements AutoCloseable {
    private final ExecutorService executor;

    public RequestTimeoutRunner(int workerThreads, int queueCapacity) {
        this.executor = new ThreadPoolExecutor(
                Math.max(1, workerThreads / 2),
                workerThreads,
                60L,
                TimeUnit.SECONDS,
                new ArrayBlockingQueue<>(queueCapacity),
                runnable -> {
                    Thread t = new Thread(runnable, "pdf-worker");
                    t.setDaemon(true);
                    return t;
                },
                new ThreadPoolExecutor.AbortPolicy()
        );
    }

    public <T> T run(Callable<T> task, long timeoutMs) throws Exception {
        Future<T> future;
        try {
            future = executor.submit(task);
        } catch (RejectedExecutionException e) {
            throw new EngineException(
                    503, "ENGINE_BUSY",
                    "Document engine is at capacity. Please retry shortly.");
        }

        try {
            return future.get(timeoutMs, TimeUnit.MILLISECONDS);
        } catch (TimeoutException e) {
            future.cancel(true);
            throw new EngineException(
                    504, "PROCESSING_TIMEOUT",
                    "PDF processing exceeded the allowed time limit.");
        } catch (ExecutionException e) {
            Throwable cause = e.getCause();
            if (cause instanceof EngineException ee) {
                throw ee;
            }
            if (cause instanceof Exception ex) {
                throw ex;
            }
            throw new EngineException(500, "INTERNAL_ERROR", "PDF worker failed.", cause);
        }
    }

    @Override
    public void close() {
        executor.shutdownNow();
    }
}
