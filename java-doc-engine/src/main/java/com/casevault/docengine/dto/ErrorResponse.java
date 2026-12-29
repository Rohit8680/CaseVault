package com.casevault.docengine.dto;

public record ErrorResponse(ErrorDetail error) {
    public record ErrorDetail(String code, String message, String requestId) {}

    public static ErrorResponse of(String code, String message, String requestId) {
        return new ErrorResponse(new ErrorDetail(code, message, requestId));
    }
}
