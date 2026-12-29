package com.casevault.docengine.pdf;

import com.casevault.docengine.crypto.HashService;
import com.casevault.docengine.dto.ValidationResult;
import com.casevault.docengine.http.EngineException;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import org.apache.pdfbox.Loader;
import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.pdmodel.encryption.InvalidPasswordException;

public final class PdfValidator {
    private static final byte[] PDF_MAGIC = "%PDF-".getBytes(StandardCharsets.US_ASCII);

    private final int maxPdfBytes;
    private final int maxPdfPages;

    public PdfValidator(int maxPdfBytes, int maxPdfPages) {
        this.maxPdfBytes = maxPdfBytes;
        this.maxPdfPages = maxPdfPages;
    }

    public ValidationResult validateAndHash(byte[] pdfBytes, String requestId) {
        if (pdfBytes == null || pdfBytes.length == 0) {
            throw new EngineException(400, "INVALID_REQUEST", "PDF payload is empty.");
        }
        if (pdfBytes.length > maxPdfBytes) {
            throw new EngineException(
                    413, "PAYLOAD_TOO_LARGE",
                    "PDF exceeds maximum size of " + maxPdfBytes + " bytes.");
        }

        checkMagicBytes(pdfBytes);
        String pdfVersion = extractHeaderVersion(pdfBytes);
        String sha256Hex = HashService.sha256Hex(pdfBytes);

        int pageCount;
        try (PDDocument document = Loader.loadPDF(pdfBytes)) {
            if (document.isEncrypted()) {
                throw new EngineException(
                        400, "PDF_ENCRYPTED",
                        "Encrypted or password-protected PDFs are not accepted.");
            }
            pageCount = document.getNumberOfPages();
            if (pageCount < 1) {
                throw new EngineException(400, "PDF_CORRUPTED", "PDF contains zero pages.");
            }
            if (pageCount > maxPdfPages) {
                throw new EngineException(
                        400, "PAGE_LIMIT_EXCEEDED",
                        "PDF page count (" + pageCount + ") exceeds limit (" + maxPdfPages + ").");
            }
        } catch (EngineException e) {
            throw e;
        } catch (InvalidPasswordException e) {
            throw new EngineException(
                    400, "PDF_ENCRYPTED",
                    "Encrypted or password-protected PDFs are not accepted.", e);
        } catch (IOException e) {
            throw new EngineException(
                    400, "PDF_CORRUPTED",
                    "File could not be parsed as a valid PDF document.", e);
        }

        return new ValidationResult(true, sha256Hex, pdfBytes.length, pageCount, pdfVersion, requestId);
    }

    public static void checkMagicBytes(byte[] pdfBytes) {
        if (pdfBytes.length < PDF_MAGIC.length) {
            throw new EngineException(
                    400, "INVALID_PDF_SIGNATURE",
                    "File is too short to be a valid PDF document.");
        }
        for (int i = 0; i < PDF_MAGIC.length; i++) {
            if (pdfBytes[i] != PDF_MAGIC[i]) {
                throw new EngineException(
                        400, "INVALID_PDF_SIGNATURE",
                        "Uploaded file does not start with a valid %PDF- header.");
            }
        }
    }

    private static String extractHeaderVersion(byte[] pdfBytes) {
        int end = Math.min(pdfBytes.length, 10);
        String header = new String(pdfBytes, 0, end, StandardCharsets.US_ASCII);
        int dash = header.indexOf('-');
        if (dash >= 0 && dash + 4 <= header.length()) {
            String candidate = header.substring(dash + 1, dash + 4);
            if (candidate.matches("^[12]\\.[0-9]$")) {
                return candidate;
            }
        }
        return "unknown";
    }
}
