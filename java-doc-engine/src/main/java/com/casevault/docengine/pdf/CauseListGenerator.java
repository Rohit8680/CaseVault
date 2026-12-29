package com.casevault.docengine.pdf;

import com.casevault.docengine.crypto.HashService;
import com.casevault.docengine.dto.CauseListRequest;
import com.casevault.docengine.http.EngineException;
import java.awt.Color;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.util.List;
import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.pdmodel.PDPage;
import org.apache.pdfbox.pdmodel.PDPageContentStream;
import org.apache.pdfbox.pdmodel.common.PDRectangle;
import org.apache.pdfbox.pdmodel.font.PDType1Font;
import org.apache.pdfbox.pdmodel.font.Standard14Fonts;

public final class CauseListGenerator {
    private static final Color NAVY = new Color(15, 23, 42);
    private static final Color MUTED = new Color(100, 116, 139);
    private static final Color BORDER = new Color(226, 232, 240);
    private static final Color LIGHT_BG = new Color(248, 250, 252);
    private static final Color CLASH_BG = new Color(254, 242, 242);
    private static final Color CLASH_RED = new Color(185, 28, 28);

    public record GeneratedPdf(byte[] pdfBytes, String sha256Hex, int pageCount) {}

    public GeneratedPdf generate(CauseListRequest req) throws IOException {
        if (req == null) {
            throw new EngineException(400, "INVALID_REQUEST", "Cause list request body is required.");
        }
        List<CauseListRequest.HearingEntry> hearings =
                req.hearings() == null ? List.of() : req.hearings();

        PDType1Font regular = new PDType1Font(Standard14Fonts.FontName.HELVETICA);
        PDType1Font bold = new PDType1Font(Standard14Fonts.FontName.HELVETICA_BOLD);

        try (PDDocument doc = new PDDocument()) {
            PDRectangle landscape = new PDRectangle(PDRectangle.A4.getHeight(), PDRectangle.A4.getWidth());
            float w = landscape.getWidth();
            float h = landscape.getHeight();
            int rowsPerPage = 13;
            int totalPages = Math.max(1, (int) Math.ceil((double) hearings.size() / rowsPerPage));

            for (int p = 0; p < totalPages; p++) {
                PDPage page = new PDPage(landscape);
                doc.addPage(page);

                try (PDPageContentStream cs = new PDPageContentStream(doc, page)) {
                    // Header bar
                    cs.setNonStrokingColor(NAVY);
                    cs.addRect(0, h - 72, w, 72);
                    cs.fill();

                    cs.setNonStrokingColor(Color.WHITE);
                    drawText(cs, bold, 16, 36, h - 34, "DAILY CAUSE LIST  -  "
                            + PdfTextUtil.sanitize(req.dateLabel(), 40));
                    cs.setNonStrokingColor(new Color(203, 213, 225));
                    drawText(cs, regular, 9.5f, 36, h - 54,
                            PdfTextUtil.sanitize(req.firmName(), 80)
                                    + "  |  Timezone: " + PdfTextUtil.sanitize(req.timezone(), 32)
                                    + "  |  Total Hearings: " + hearings.size());

                    // Table header
                    float hy = h - 106;
                    cs.setNonStrokingColor(new Color(30, 41, 59));
                    cs.addRect(36, hy, w - 72, 24);
                    cs.fill();

                    cs.setNonStrokingColor(Color.WHITE);
                    drawText(cs, bold, 8.5f, 44, hy + 8, "TIME");
                    drawText(cs, bold, 8.5f, 128, hy + 8, "CASE NO.");
                    drawText(cs, bold, 8.5f, 232, hy + 8, "TITLE");
                    drawText(cs, bold, 8.5f, 410, hy + 8, "COURT / ROOM");
                    drawText(cs, bold, 8.5f, 548, hy + 8, "ADVOCATE");
                    drawText(cs, bold, 8.5f, 658, hy + 8, "PURPOSE");

                    if (hearings.isEmpty()) {
                        cs.setNonStrokingColor(MUTED);
                        drawText(cs, regular, 11, 36, hy - 42, "No hearings scheduled for this date.");
                    } else {
                        int start = p * rowsPerPage;
                        int end = Math.min(hearings.size(), start + rowsPerPage);
                        float y = hy - 28;
                        for (int i = start; i < end; i++) {
                            CauseListRequest.HearingEntry entry = hearings.get(i);
                            if (entry.hasClash()) {
                                cs.setNonStrokingColor(CLASH_BG);
                                cs.addRect(36, y - 8, w - 72, 28);
                                cs.fill();
                            } else if (i % 2 == 1) {
                                cs.setNonStrokingColor(LIGHT_BG);
                                cs.addRect(36, y - 8, w - 72, 28);
                                cs.fill();
                            }
                            cs.setStrokingColor(BORDER);
                            cs.setLineWidth(0.5f);
                            cs.moveTo(36, y - 8);
                            cs.lineTo(w - 36, y - 8);
                            cs.stroke();

                            cs.setNonStrokingColor(entry.hasClash() ? CLASH_RED : NAVY);
                            String timeText = entry.hasClash()
                                    ? "[CLASH] " + PdfTextUtil.sanitize(entry.timeLabel(), 24)
                                    : PdfTextUtil.sanitize(entry.timeLabel(), 24);
                            drawText(cs, entry.hasClash() ? bold : regular, 8f, 44, y + 3,
                                    PdfTextUtil.truncateToWidth(timeText, bold, 8f, 78));

                            cs.setNonStrokingColor(NAVY);
                            drawText(cs, bold, 8.2f, 128, y + 3,
                                    PdfTextUtil.truncateToWidth(entry.caseNumber(), bold, 8.2f, 96));
                            drawText(cs, regular, 8.2f, 232, y + 3,
                                    PdfTextUtil.truncateToWidth(entry.title(), regular, 8.2f, 168));

                            String court = PdfTextUtil.sanitize(entry.courtName(), 60)
                                    + (entry.courtroom() == null || entry.courtroom().isBlank()
                                            ? ""
                                            : " (" + PdfTextUtil.sanitize(entry.courtroom(), 20) + ")");
                            drawText(cs, regular, 8f, 410, y + 3,
                                    PdfTextUtil.truncateToWidth(court, regular, 8f, 130));
                            drawText(cs, regular, 8f, 548, y + 3,
                                    PdfTextUtil.truncateToWidth(entry.advocateName(), regular, 8f, 102));
                            drawText(cs, regular, 8f, 658, y + 3,
                                    PdfTextUtil.truncateToWidth(entry.purpose(), regular, 8f, 135));

                            y -= 30;
                        }
                    }

                    // Footer
                    cs.setNonStrokingColor(MUTED);
                    drawText(cs, regular, 8f, 36, 20,
                            "Generated (UTC): " + PdfTextUtil.sanitize(req.generatedAtUtc(), 40)
                                    + "  |  CaseVault Confidential Cause List");
                    String pageLabel = "Page " + (p + 1) + " of " + totalPages;
                    float rw = PdfTextUtil.measure(pageLabel, regular, 8f);
                    drawText(cs, regular, 8f, w - 36 - rw, 20, pageLabel);
                }
            }

            ByteArrayOutputStream out = new ByteArrayOutputStream();
            doc.save(out);
            byte[] bytes = out.toByteArray();
            return new GeneratedPdf(bytes, HashService.sha256Hex(bytes), doc.getNumberOfPages());
        }
    }

    private void drawText(
            PDPageContentStream cs, PDType1Font font, float size, float x, float y, String text)
            throws IOException {
        cs.beginText();
        cs.setFont(font, size);
        cs.newLineAtOffset(x, y);
        cs.showText(PdfTextUtil.sanitize(text, 240));
        cs.endText();
    }
}
