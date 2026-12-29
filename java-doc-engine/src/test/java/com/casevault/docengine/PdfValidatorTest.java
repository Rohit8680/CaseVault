package com.casevault.docengine;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.casevault.docengine.crypto.HashService;
import com.casevault.docengine.dto.ValidationResult;
import com.casevault.docengine.http.EngineException;
import com.casevault.docengine.pdf.PdfValidator;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.pdmodel.PDPage;
import org.apache.pdfbox.pdmodel.PDPageContentStream;
import org.apache.pdfbox.pdmodel.common.PDRectangle;
import org.apache.pdfbox.pdmodel.encryption.AccessPermission;
import org.apache.pdfbox.pdmodel.encryption.StandardProtectionPolicy;
import org.apache.pdfbox.pdmodel.font.PDType1Font;
import org.apache.pdfbox.pdmodel.font.Standard14Fonts;
import org.junit.jupiter.api.Test;

class PdfValidatorTest {

    static byte[] createSamplePdf(String text, int pages) throws IOException {
        try (PDDocument doc = new PDDocument()) {
            PDType1Font font = new PDType1Font(Standard14Fonts.FontName.HELVETICA);
            for (int i = 0; i < pages; i++) {
                PDPage page = new PDPage(PDRectangle.A4);
                doc.addPage(page);
                try (PDPageContentStream cs = new PDPageContentStream(doc, page)) {
                    cs.beginText();
                    cs.setFont(font, 12);
                    cs.newLineAtOffset(50, 750);
                    cs.showText(text + " - Page " + (i + 1));
                    cs.endText();
                }
            }
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            doc.save(out);
            return out.toByteArray();
        }
    }

    static byte[] createEncryptedPdf() throws IOException {
        try (PDDocument doc = new PDDocument()) {
            doc.addPage(new PDPage(PDRectangle.A4));
            StandardProtectionPolicy spp = new StandardProtectionPolicy(
                    "owner-secret", "user-secret", new AccessPermission());
            spp.setEncryptionKeyLength(128);
            doc.protect(spp);
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            doc.save(out);
            return out.toByteArray();
        }
    }

    @Test
    void acceptsValidPdfAndComputesExactSha256() throws IOException {
        byte[] pdf = createSamplePdf("Valid Petition", 2);
        PdfValidator validator = new PdfValidator(5 * 1024 * 1024, 50);

        ValidationResult result = validator.validateAndHash(pdf, "req_test_1");

        assertTrue(result.valid());
        assertEquals(2, result.pageCount());
        assertEquals(pdf.length, result.sizeBytes());
        assertEquals(HashService.sha256Hex(pdf), result.sha256Hex());
        assertEquals(64, result.sha256Hex().length());
    }

    @Test
    void rejectsNonPdfSignature() {
        byte[] fake = "MZ-fake-executable-renamed-to.pdf".getBytes(StandardCharsets.UTF_8);
        PdfValidator validator = new PdfValidator(5 * 1024 * 1024, 50);

        EngineException ex = assertThrows(
                EngineException.class,
                () -> validator.validateAndHash(fake, "req_fake"));
        assertEquals(400, ex.getHttpStatus());
        assertEquals("INVALID_PDF_SIGNATURE", ex.getErrorCode());
    }

    @Test
    void rejectsEncryptedPdf() throws IOException {
        byte[] encrypted = createEncryptedPdf();
        PdfValidator validator = new PdfValidator(5 * 1024 * 1024, 50);

        EngineException ex = assertThrows(
                EngineException.class,
                () -> validator.validateAndHash(encrypted, "req_enc"));
        assertEquals(400, ex.getHttpStatus());
        assertEquals("PDF_ENCRYPTED", ex.getErrorCode());
    }

    @Test
    void rejectsCorruptedPdfWithValidHeader() {
        byte[] corrupt = "%PDF-1.7\nnot actually a pdf body".getBytes(StandardCharsets.US_ASCII);
        PdfValidator validator = new PdfValidator(5 * 1024 * 1024, 50);

        EngineException ex = assertThrows(
                EngineException.class,
                () -> validator.validateAndHash(corrupt, "req_corrupt"));
        assertEquals(400, ex.getHttpStatus());
        assertEquals("PDF_CORRUPTED", ex.getErrorCode());
    }

    @Test
    void rejectsPageLimitExceeded() throws IOException {
        byte[] pdf = createSamplePdf("Too long", 5);
        PdfValidator validator = new PdfValidator(5 * 1024 * 1024, 3);

        EngineException ex = assertThrows(
                EngineException.class,
                () -> validator.validateAndHash(pdf, "req_pages"));
        assertEquals(400, ex.getHttpStatus());
        assertEquals("PAGE_LIMIT_EXCEEDED", ex.getErrorCode());
    }
}
