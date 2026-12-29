package com.casevault.docengine.http;

import com.sun.net.httpserver.HttpExchange;
import java.io.ByteArrayInputStream;
import java.io.DataInputStream;
import java.io.EOFException;
import java.io.IOException;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.List;

public final class BinaryStreamReader {
    private BinaryStreamReader() {}

    public static byte[] readBoundedBody(HttpExchange exchange, int maxBytes) throws IOException {
        String rawLen = exchange.getRequestHeaders().getFirst("Content-Length");
        if (rawLen == null || rawLen.isBlank()) {
            throw new EngineException(
                    411, "CONTENT_LENGTH_REQUIRED",
                    "Content-Length header is required for binary and bounded uploads.");
        }

        long contentLength;
        try {
            contentLength = Long.parseLong(rawLen.trim());
        } catch (NumberFormatException e) {
            throw new EngineException(400, "INVALID_REQUEST", "Invalid Content-Length header.");
        }

        if (contentLength <= 0) {
            throw new EngineException(400, "INVALID_REQUEST", "Request body cannot be empty.");
        }
        if (contentLength > maxBytes) {
            throw new EngineException(
                    413, "PAYLOAD_TOO_LARGE",
                    "Payload exceeds maximum allowed size of " + maxBytes + " bytes.");
        }

        int expected = (int) contentLength;
        byte[] buffer = new byte[expected];
        int offset = 0;
        try (InputStream is = exchange.getRequestBody()) {
            while (offset < expected) {
                int read = is.read(buffer, offset, expected - offset);
                if (read == -1) {
                    throw new EngineException(
                            400, "INVALID_REQUEST",
                            "Request body ended prematurely before Content-Length bytes.");
                }
                offset += read;
            }
        }
        return buffer;
    }

    public record LengthPrefixedPack(byte[] manifestJsonBytes, List<byte[]> pdfItems) {}

    /**
     * Parses format:
     *   [uint32 BE manifestLen][manifest UTF-8 JSON]
     *   [uint32 BE pdf1Len][pdf1 bytes]
     *   ...
     * Every length is strictly validated against remaining bytes and max bounds.
     */
    public static LengthPrefixedPack parseLengthPrefixedPack(
            byte[] packBytes, int maxManifestBytes, int maxSinglePdfBytes, int maxItems)
            throws IOException {
        DataInputStream in = new DataInputStream(new ByteArrayInputStream(packBytes));
        int remaining = packBytes.length;

        if (remaining < 4) {
            throw new EngineException(400, "INVALID_MANIFEST", "Binary pack header is truncated.");
        }

        int manifestLen = in.readInt();
        remaining -= 4;
        if (manifestLen <= 0 || manifestLen > maxManifestBytes || manifestLen > remaining) {
            throw new EngineException(400, "INVALID_MANIFEST", "Invalid manifest length in binary pack.");
        }

        byte[] manifestBytes = readExact(in, manifestLen, "manifest");
        remaining -= manifestLen;

        List<byte[]> pdfs = new ArrayList<>();
        while (remaining > 0) {
            if (pdfs.size() >= maxItems) {
                throw new EngineException(
                        400, "INVALID_MANIFEST",
                        "Brief pack exceeds maximum allowed item count (" + maxItems + ").");
            }
            if (remaining < 4) {
                throw new EngineException(400, "INVALID_REQUEST", "Truncated PDF frame length.");
            }
            int pdfLen = in.readInt();
            remaining -= 4;
            if (pdfLen <= 0 || pdfLen > maxSinglePdfBytes || pdfLen > remaining) {
                throw new EngineException(
                        400, "INVALID_REQUEST",
                        "Invalid PDF frame length at item " + (pdfs.size() + 1) + ".");
            }
            pdfs.add(readExact(in, pdfLen, "pdf item"));
            remaining -= pdfLen;
        }

        return new LengthPrefixedPack(manifestBytes, pdfs);
    }

    private static byte[] readExact(DataInputStream in, int length, String label) throws IOException {
        byte[] data = new byte[length];
        try {
            in.readFully(data);
        } catch (EOFException e) {
            throw new EngineException(400, "INVALID_REQUEST", "Unexpected EOF reading " + label + ".");
        }
        return data;
    }
}
