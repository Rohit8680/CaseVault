package com.casevault.docengine.dto;

public record ValidationResult(
        boolean valid,
        String sha256Hex,
        long sizeBytes,
        int pageCount,
        String pdfVersion,
        String requestId
) {}
