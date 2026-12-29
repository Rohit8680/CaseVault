package com.casevault.docengine.dto;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import java.util.List;

@JsonIgnoreProperties(ignoreUnknown = true)
public record CauseListRequest(
        String firmName,
        String dateLabel,
        String timezone,
        String generatedAtUtc,
        List<HearingEntry> hearings
) {
    @JsonIgnoreProperties(ignoreUnknown = true)
    public record HearingEntry(
            String timeLabel,
            String caseNumber,
            String title,
            String courtName,
            String courtroom,
            String advocateName,
            String purpose,
            boolean hasClash
    ) {}
}
