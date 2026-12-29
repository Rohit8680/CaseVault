package com.casevault.docengine.dto;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;

@JsonIgnoreProperties(ignoreUnknown = true)
public record FeeReceiptRequest(
        String firmName,
        String firmAddress,
        String receiptNumber,
        String paidAtDisplay,
        String timezone,
        String caseNumber,
        String caseTitle,
        String clientName,
        String milestoneTitle,
        long amountPaise,
        String currency,
        String razorpayOrderId,
        String razorpayPaymentId
) {}
