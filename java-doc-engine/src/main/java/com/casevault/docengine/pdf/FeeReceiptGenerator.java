package com.casevault.docengine.pdf;

import com.casevault.docengine.crypto.HashService;
import com.casevault.docengine.dto.FeeReceiptRequest;
import com.casevault.docengine.http.EngineException;
import java.awt.Color;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.pdmodel.PDPage;
import org.apache.pdfbox.pdmodel.PDPageContentStream;
import org.apache.pdfbox.pdmodel.common.PDRectangle;
import org.apache.pdfbox.pdmodel.font.PDType1Font;
import org.apache.pdfbox.pdmodel.font.Standard14Fonts;

public final class FeeReceiptGenerator {
    private static final Color NAVY = new Color(15, 23, 42);
    private static final Color GREEN = new Color(21, 128, 61);
    private static final Color GREEN_BG = new Color(240, 253, 244);
    private static final Color MUTED = new Color(100, 116, 139);
    private static final Color BORDER = new Color(226, 232, 240);
    private static final Color LIGHT_BG = new Color(248, 250, 252);

    public record GeneratedPdf(byte[] pdfBytes, String sha256Hex, int pageCount) {}

    public GeneratedPdf generate(FeeReceiptRequest req) throws IOException {
        if (req == null || req.amountPaise() <= 0 || isBlank(req.receiptNumber()) || isBlank(req.razorpayPaymentId())) {
            throw new EngineException(
                    400, "INVALID_REQUEST",
                    "Receipt requires receiptNumber, positive amountPaise, and razorpayPaymentId.");
        }

        PDType1Font regular = new PDType1Font(Standard14Fonts.FontName.HELVETICA);
        PDType1Font bold = new PDType1Font(Standard14Fonts.FontName.HELVETICA_BOLD);

        try (PDDocument doc = new PDDocument()) {
            PDPage page = new PDPage(PDRectangle.A4);
            doc.addPage(page);
            float w = page.getMediaBox().getWidth();
            float h = page.getMediaBox().getHeight();

            try (PDPageContentStream cs = new PDPageContentStream(doc, page)) {
                // Header
                cs.setNonStrokingColor(NAVY);
                cs.addRect(0, h - 120, w, 120);
                cs.fill();

                cs.setNonStrokingColor(Color.WHITE);
                drawText(cs, bold, 20, 48, h - 54, PdfTextUtil.sanitize(req.firmName(), 80));
                cs.setNonStrokingColor(new Color(203, 213, 225));
                drawText(cs, regular, 9.5f, 48, h - 76, PdfTextUtil.sanitize(req.firmAddress(), 120));

                String receiptTag = "PAYMENT RECEIPT";
                float tw = PdfTextUtil.measure(receiptTag, bold, 13);
                cs.setNonStrokingColor(Color.WHITE);
                drawText(cs, bold, 13, w - 48 - tw, h - 54, receiptTag);
                String numTag = "#" + PdfTextUtil.sanitize(req.receiptNumber(), 40);
                float nw = PdfTextUtil.measure(numTag, regular, 10);
                cs.setNonStrokingColor(new Color(148, 163, 184));
                drawText(cs, regular, 10, w - 48 - nw, h - 74, numTag);

                // Paid badge box
                float amountY = h - 220;
                cs.setNonStrokingColor(GREEN_BG);
                cs.addRect(48, amountY, w - 96, 66);
                cs.fill();
                cs.setStrokingColor(new Color(187, 247, 208));
                cs.setLineWidth(1f);
                cs.addRect(48, amountY, w - 96, 66);
                cs.stroke();

                cs.setNonStrokingColor(GREEN);
                drawText(cs, bold, 10, 68, amountY + 42, "STATUS: PAID (RAZORPAY WEBHOOK VERIFIED)");
                String amountFormatted = PdfTextUtil.formatAmountFromPaise(req.amountPaise(), req.currency());
                drawText(cs, bold, 22, 68, amountY + 14, amountFormatted);

                // Receipt detail rows
                float y = amountY - 40;
                y = drawDetailRow(cs, bold, regular, w, y, "Received From", req.clientName());
                y = drawDetailRow(cs, bold, regular, w, y, "Case Number", req.caseNumber());
                y = drawDetailRow(cs, bold, regular, w, y, "Case Title", req.caseTitle());
                y = drawDetailRow(cs, bold, regular, w, y, "Fee Milestone", req.milestoneTitle());
                y = drawDetailRow(cs, bold, regular, w, y, "Payment Date",
                        PdfTextUtil.sanitize(req.paidAtDisplay(), 40) + " (" + PdfTextUtil.sanitize(req.timezone(), 30) + ")");
                y = drawDetailRow(cs, bold, regular, w, y, "Razorpay Order ID", req.razorpayOrderId());
                drawDetailRow(cs, bold, regular, w, y, "Razorpay Payment ID", req.razorpayPaymentId());

                // Footer note box
                cs.setNonStrokingColor(LIGHT_BG);
                cs.addRect(48, 86, w - 96, 56);
                cs.fill();
                cs.setStrokingColor(BORDER);
                cs.addRect(48, 86, w - 96, 56);
                cs.stroke();

                cs.setNonStrokingColor(MUTED);
                drawText(cs, bold, 8.5f, 62, 122, "System-Generated Receipt");
                drawText(cs, regular, 8.5f, 62, 106,
                        "This receipt was issued automatically after HMAC-SHA256 webhook verification from Razorpay.");
            }

            ByteArrayOutputStream out = new ByteArrayOutputStream();
            doc.save(out);
            byte[] bytes = out.toByteArray();
            return new GeneratedPdf(bytes, HashService.sha256Hex(bytes), 1);
        }
    }

    private float drawDetailRow(
            PDPageContentStream cs, PDType1Font bold, PDType1Font regular, float pageW, float y, String label, String val)
            throws IOException {
        cs.setStrokingColor(BORDER);
        cs.setLineWidth(0.6f);
        cs.moveTo(48, y - 10);
        cs.lineTo(pageW - 48, y - 10);
        cs.stroke();

        cs.setNonStrokingColor(MUTED);
        drawText(cs, bold, 9.5f, 52, y, label);
        cs.setNonStrokingColor(NAVY);
        drawText(cs, regular, 10f, 210, y, PdfTextUtil.truncateToWidth(val, regular, 10f, pageW - 265));
        return y - 34;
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

    private static boolean isBlank(String s) {
        return s == null || s.isBlank();
    }
}
