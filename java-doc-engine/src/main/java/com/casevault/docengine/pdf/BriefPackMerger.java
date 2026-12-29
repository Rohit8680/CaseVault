package com.casevault.docengine.pdf;

import com.casevault.docengine.crypto.HashService;
import com.casevault.docengine.dto.BriefPackManifest;
import com.casevault.docengine.http.EngineException;
import java.awt.Color;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.util.ArrayList;
import java.util.List;
import org.apache.pdfbox.Loader;
import org.apache.pdfbox.multipdf.PDFMergerUtility;
import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.pdmodel.PDPage;
import org.apache.pdfbox.pdmodel.PDPageContentStream;
import org.apache.pdfbox.pdmodel.common.PDRectangle;
import org.apache.pdfbox.pdmodel.encryption.InvalidPasswordException;
import org.apache.pdfbox.pdmodel.font.PDType1Font;
import org.apache.pdfbox.pdmodel.font.Standard14Fonts;
import org.apache.pdfbox.pdmodel.graphics.state.PDExtendedGraphicsState;
import org.apache.pdfbox.util.Matrix;

public final class BriefPackMerger {
    private static final int TOC_ROWS_PER_PAGE = 22;
    private static final Color NAVY = new Color(15, 23, 42);
    private static final Color ACCENT = new Color(37, 99, 235);
    private static final Color MUTED = new Color(100, 116, 139);
    private static final Color BORDER = new Color(226, 232, 240);
    private static final Color LIGHT_BG = new Color(248, 250, 252);

    private final int maxPdfPages;
    private final int maxTotalPages;

    public record MergedPdfResult(byte[] pdfBytes, String sha256Hex, int pageCount) {}

    private record TocEntry(int index, String title, String docType, String versionLabel, int startPage, int pages) {}

    public BriefPackMerger(int maxPdfPages, int maxTotalPages) {
        this.maxPdfPages = maxPdfPages;
        this.maxTotalPages = maxTotalPages;
    }

    public MergedPdfResult merge(BriefPackManifest manifest, List<byte[]> pdfItems) throws IOException {
        if (manifest == null || manifest.items() == null || manifest.items().isEmpty()) {
            throw new EngineException(400, "INVALID_MANIFEST", "Brief pack manifest must contain at least one item.");
        }
        if (manifest.items().size() != pdfItems.size()) {
            throw new EngineException(
                    400, "INVALID_MANIFEST",
                    "Manifest item count (" + manifest.items().size()
                            + ") does not match uploaded PDF count (" + pdfItems.size() + ").");
        }

        List<PDDocument> sourceDocs = new ArrayList<>();
        try (PDDocument finalDoc = new PDDocument()) {
            int tocPageCount = (int) Math.ceil((double) manifest.items().size() / TOC_ROWS_PER_PAGE);
            int runningStartPage = 1 + tocPageCount + 1; // Cover (1) + TOC pages + 1-based start
            int totalContentPages = 0;
            List<TocEntry> tocEntries = new ArrayList<>();

            // Step 1: Validate and open every source PDF first so we know exact page counts for TOC.
            for (int i = 0; i < pdfItems.size(); i++) {
                byte[] bytes = pdfItems.get(i);
                PdfValidator.checkMagicBytes(bytes);
                PDDocument src;
                try {
                    src = Loader.loadPDF(bytes);
                } catch (InvalidPasswordException e) {
                    throw new EngineException(
                            400, "PDF_ENCRYPTED",
                            "PDF item #" + (i + 1) + " is encrypted or password-protected.", e);
                } catch (IOException e) {
                    throw new EngineException(
                            400, "PDF_CORRUPTED",
                            "PDF item #" + (i + 1) + " could not be parsed.", e);
                }
                sourceDocs.add(src);

                if (src.isEncrypted()) {
                    throw new EngineException(
                            400, "PDF_ENCRYPTED",
                            "PDF item #" + (i + 1) + " is encrypted or password-protected.");
                }
                int pages = src.getNumberOfPages();
                if (pages < 1 || pages > maxPdfPages) {
                    throw new EngineException(
                            400, "PAGE_LIMIT_EXCEEDED",
                            "PDF item #" + (i + 1) + " page count (" + pages + ") is invalid or exceeds limit.");
                }
                totalContentPages += pages;
                if (1 + tocPageCount + totalContentPages > maxTotalPages) {
                    throw new EngineException(
                            400, "PAGE_LIMIT_EXCEEDED",
                            "Merged brief pack exceeds maximum total pages (" + maxTotalPages + ").");
                }

                BriefPackManifest.Item item = manifest.items().get(i);
                tocEntries.add(new TocEntry(
                        item.index() > 0 ? item.index() : (i + 1),
                        item.title(),
                        item.docType(),
                        item.versionLabel(),
                        runningStartPage,
                        pages
                ));
                runningStartPage += pages;
            }

            PDType1Font fontRegular = new PDType1Font(Standard14Fonts.FontName.HELVETICA);
            PDType1Font fontBold = new PDType1Font(Standard14Fonts.FontName.HELVETICA_BOLD);

            // Step 2: Render Cover Page & Table of Contents.
            int totalPages = 1 + tocPageCount + totalContentPages;
            drawCoverPage(finalDoc, manifest, tocEntries.size(), totalPages, fontRegular, fontBold);
            drawTocPages(finalDoc, manifest, tocEntries, tocPageCount, fontRegular, fontBold);

            // Step 3: Append all source PDFs in exact requested order.
            PDFMergerUtility merger = new PDFMergerUtility();
            for (PDDocument src : sourceDocs) {
                merger.appendDocument(finalDoc, src);
            }

            // Step 4: Stamp watermark on content pages and "Page X of Y" footer on every page.
            String watermark = (manifest.watermarkText() == null || manifest.watermarkText().isBlank())
                    ? "CONFIDENTIAL - CASEVAULT"
                    : PdfTextUtil.sanitize(manifest.watermarkText(), 80);
            int contentStartIndex = 1 + tocPageCount;
            stampFooterAndWatermark(finalDoc, contentStartIndex, watermark, manifest.caseNumber(), fontRegular, fontBold);

            ByteArrayOutputStream out = new ByteArrayOutputStream();
            finalDoc.save(out);
            byte[] mergedBytes = out.toByteArray();
            return new MergedPdfResult(mergedBytes, HashService.sha256Hex(mergedBytes), finalDoc.getNumberOfPages());
        } finally {
            for (PDDocument src : sourceDocs) {
                try {
                    src.close();
                } catch (IOException ignored) {
                    // Best-effort close on source PDFs
                }
            }
        }
    }

    private void drawCoverPage(
            PDDocument doc,
            BriefPackManifest manifest,
            int docCount,
            int totalPages,
            PDType1Font regular,
            PDType1Font bold) throws IOException {
        PDPage page = new PDPage(PDRectangle.A4);
        doc.addPage(page);
        float w = page.getMediaBox().getWidth();
        float h = page.getMediaBox().getHeight();

        try (PDPageContentStream cs = new PDPageContentStream(doc, page)) {
            // Top Navy Banner
            cs.setNonStrokingColor(NAVY);
            cs.addRect(0, h - 180, w, 180);
            cs.fill();

            cs.setNonStrokingColor(ACCENT);
            cs.addRect(0, h - 186, w, 6);
            cs.fill();

            // Firm Name
            cs.setNonStrokingColor(new Color(148, 163, 184));
            drawText(cs, bold, 11, 50, h - 62,
                    PdfTextUtil.sanitize(manifest.firmName(), 100).toUpperCase());

            // Title
            cs.setNonStrokingColor(Color.WHITE);
            drawText(cs, bold, 28, 50, h - 108, "COURTROOM BRIEF PACK");

            cs.setNonStrokingColor(new Color(203, 213, 225));
            drawText(cs, regular, 12, 50, h - 138,
                    "Compiled & Integrity-Hashed via CaseVault Document Engine");

            // Case Summary Box
            float boxY = h - 430;
            cs.setNonStrokingColor(LIGHT_BG);
            cs.addRect(50, boxY, w - 100, 190);
            cs.fill();
            cs.setStrokingColor(BORDER);
            cs.setLineWidth(1f);
            cs.addRect(50, boxY, w - 100, 190);
            cs.stroke();

            float rowY = boxY + 152;
            drawMetaRow(cs, bold, regular, 72, rowY, "CASE NUMBER", manifest.caseNumber(), w - 240);
            rowY -= 32;
            drawMetaRow(cs, bold, regular, 72, rowY, "CASE TITLE", manifest.caseTitle(), w - 240);
            rowY -= 32;
            drawMetaRow(cs, bold, regular, 72, rowY, "COURT", manifest.courtName(), w - 240);
            rowY -= 32;
            drawMetaRow(cs, bold, regular, 72, rowY, "PREPARED FOR", manifest.preparedFor(), w - 240);
            rowY -= 32;
            drawMetaRow(cs, bold, regular, 72, rowY, "DOCUMENTS", docCount + " PDF(s)  |  " + totalPages + " total page(s)", w - 240);

            // Generated timestamp footer note
            cs.setNonStrokingColor(MUTED);
            String tz = PdfTextUtil.sanitize(manifest.displayTimezone(), 40);
            String ts = PdfTextUtil.sanitize(manifest.generatedAtUtc(), 40);
            drawText(cs, regular, 10, 50, 110, "Generated (UTC): " + ts + (tz.isBlank() ? "" : "  |  Display TZ: " + tz));
            drawText(cs, regular, 9, 50, 92,
                    "Notice: SHA-256 hash verifies byte-level integrity against uploaded CaseVault versions. "
                            + "It is not a statutory digital signature.");
        }
    }

    private void drawTocPages(
            PDDocument doc,
            BriefPackManifest manifest,
            List<TocEntry> entries,
            int tocPageCount,
            PDType1Font regular,
            PDType1Font bold) throws IOException {
        for (int p = 0; p < tocPageCount; p++) {
            PDPage page = new PDPage(PDRectangle.A4);
            doc.addPage(page);
            float w = page.getMediaBox().getWidth();
            float h = page.getMediaBox().getHeight();

            try (PDPageContentStream cs = new PDPageContentStream(doc, page)) {
                cs.setNonStrokingColor(NAVY);
                drawText(cs, bold, 18, 50, h - 65, "TABLE OF CONTENTS");

                cs.setNonStrokingColor(MUTED);
                drawText(cs, regular, 10, 50, h - 85,
                        PdfTextUtil.sanitize(manifest.caseNumber(), 80) + "  -  "
                                + PdfTextUtil.sanitize(manifest.caseTitle(), 90));

                // Table header bar
                float headerY = h - 125;
                cs.setNonStrokingColor(NAVY);
                cs.addRect(50, headerY, w - 100, 24);
                cs.fill();
                cs.setNonStrokingColor(Color.WHITE);
                drawText(cs, bold, 9.5f, 58, headerY + 8, "#");
                drawText(cs, bold, 9.5f, 88, headerY + 8, "DOCUMENT TITLE");
                drawText(cs, bold, 9.5f, 345, headerY + 8, "TYPE");
                drawText(cs, bold, 9.5f, 430, headerY + 8, "VER");
                drawText(cs, bold, 9.5f, 485, headerY + 8, "PAGE");

                int start = p * TOC_ROWS_PER_PAGE;
                int end = Math.min(entries.size(), start + TOC_ROWS_PER_PAGE);
                float y = headerY - 26;
                for (int i = start; i < end; i++) {
                    TocEntry entry = entries.get(i);
                    if (i % 2 == 1) {
                        cs.setNonStrokingColor(LIGHT_BG);
                        cs.addRect(50, y - 6, w - 100, 24);
                        cs.fill();
                    }
                    cs.setStrokingColor(BORDER);
                    cs.setLineWidth(0.5f);
                    cs.moveTo(50, y - 6);
                    cs.lineTo(w - 50, y - 6);
                    cs.stroke();

                    cs.setNonStrokingColor(NAVY);
                    drawText(cs, regular, 9.5f, 58, y + 2, String.valueOf(entry.index()));
                    drawText(cs, bold, 9.5f, 88, y + 2,
                            PdfTextUtil.truncateToWidth(entry.title(), bold, 9.5f, 245));
                    cs.setNonStrokingColor(MUTED);
                    drawText(cs, regular, 9f, 345, y + 2,
                            PdfTextUtil.truncateToWidth(entry.docType(), regular, 9f, 75));
                    drawText(cs, regular, 9f, 430, y + 2,
                            PdfTextUtil.truncateToWidth(entry.versionLabel(), regular, 9f, 45));
                    cs.setNonStrokingColor(NAVY);
                    String pageLabel = entry.startPage() + " (" + entry.pages() + "p)";
                    drawText(cs, bold, 9.5f, 485, y + 2, pageLabel);

                    y -= 26;
                }
            }
        }
    }

    private void stampFooterAndWatermark(
            PDDocument doc,
            int contentStartIndex,
            String watermarkText,
            String caseNumber,
            PDType1Font regular,
            PDType1Font bold) throws IOException {
        int totalPages = doc.getNumberOfPages();
        String safeCase = PdfTextUtil.sanitize(caseNumber, 60);

        PDExtendedGraphicsState watermarkState = new PDExtendedGraphicsState();
        watermarkState.setNonStrokingAlphaConstant(0.10f);

        for (int i = 0; i < totalPages; i++) {
            PDPage page = doc.getPage(i);
            PDRectangle box = page.getCropBox() != null ? page.getCropBox() : page.getMediaBox();
            float x0 = box.getLowerLeftX();
            float y0 = box.getLowerLeftY();
            float w = box.getWidth();
            float h = box.getHeight();

            try (PDPageContentStream cs = new PDPageContentStream(
                    doc, page, PDPageContentStream.AppendMode.APPEND, true, true)) {
                // Subtle diagonal watermark on appended content pages
                if (i >= contentStartIndex) {
                    cs.saveGraphicsState();
                    cs.setGraphicsStateParameters(watermarkState);
                    cs.setNonStrokingColor(new Color(100, 116, 139));
                    float fontSize = Math.max(20f, Math.min(36f, w / 16f));
                    float textWidth = PdfTextUtil.measure(watermarkText, bold, fontSize);
                    cs.beginText();
                    cs.setFont(bold, fontSize);
                    Matrix matrix = Matrix.getTranslateInstance(x0 + w / 2f, y0 + h / 2f);
                    matrix.rotate(Math.toRadians(35));
                    matrix.translate(-textWidth / 2f, 0);
                    cs.setTextMatrix(matrix);
                    cs.showText(watermarkText);
                    cs.endText();
                    cs.restoreGraphicsState();
                }

                // Footer line + Page X of Y
                cs.saveGraphicsState();
                cs.setNonStrokingColor(new Color(71, 85, 105));
                String leftFooter = safeCase.isBlank() ? "CaseVault Confidential" : "CaseVault  |  " + safeCase;
                String rightFooter = "Page " + (i + 1) + " of " + totalPages;
                drawText(cs, regular, 8f, x0 + 30, y0 + 18, leftFooter);
                float rw = PdfTextUtil.measure(rightFooter, regular, 8f);
                drawText(cs, regular, 8f, x0 + w - 30 - rw, y0 + 18, rightFooter);
                cs.restoreGraphicsState();
            }
        }
    }

    private void drawMetaRow(
            PDPageContentStream cs,
            PDType1Font bold,
            PDType1Font regular,
            float x,
            float y,
            String label,
            String value,
            float maxValueWidth) throws IOException {
        cs.setNonStrokingColor(MUTED);
        drawText(cs, bold, 9f, x, y, label);
        cs.setNonStrokingColor(NAVY);
        drawText(cs, regular, 10.5f, x + 115, y, PdfTextUtil.truncateToWidth(value, regular, 10.5f, maxValueWidth));
    }

    private void drawText(
            PDPageContentStream cs, PDType1Font font, float size, float x, float y, String text)
            throws IOException {
        cs.beginText();
        cs.setFont(font, size);
        cs.newLineAtOffset(x, y);
        cs.showText(PdfTextUtil.sanitize(text, 300));
        cs.endText();
    }
}
