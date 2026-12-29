package com.casevault.docengine.dto;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import java.util.List;

@JsonIgnoreProperties(ignoreUnknown = true)
public record BriefPackManifest(
        String firmName,
        String caseNumber,
        String caseTitle,
        String courtName,
        String preparedFor,
        String generatedAtUtc,
        String displayTimezone,
        String watermarkText,
        List<Item> items
) {
    @JsonIgnoreProperties(ignoreUnknown = true)
    public record Item(
            int index,
            String title,
            String docType,
            String versionLabel
    ) {}
}
