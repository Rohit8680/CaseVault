package com.casevault.docengine;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.casevault.docengine.config.EngineConfig;
import com.casevault.docengine.crypto.HashService;
import com.casevault.docengine.dto.BriefPackManifest;
import com.casevault.docengine.dto.CauseListRequest;
import com.casevault.docengine.dto.FeeReceiptRequest;
import com.casevault.docengine.pdf.BriefPackMerger;
import com.casevault.docengine.pdf.CauseListGenerator;
import com.casevault.docengine.pdf.FeeReceiptGenerator;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.sun.net.httpserver.HttpServer;
import java.io.ByteArrayOutputStream;
import java.io.DataOutputStream;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.util.List;
import org.apache.pdfbox.Loader;
import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.text.PDFTextStripper;
import org.junit.jupiter.api.Test;

class DocEngineIntegrationTest {
    private static final String TEST_TOKEN = "test-internal-secret-token-32chars!";
    private static final ObjectMapper MAPPER = new ObjectMapper();

    @Test
    void mergesBriefPackWithCoverTocAndExactPageCount() throws Exception {
        byte[] doc1 = PdfValidatorTest.createSamplePdf("Writ Petition", 2);
        byte[] doc2 = PdfValidatorTest.createSamplePdf("Annexure Bundle", 3);

        BriefPackManifest manifest = new BriefPackManifest(
                "Mehta & Associates",
                "WP(C) 1423/2026",
                "ABC Corp vs State",
                "Delhi High Court",
                "Hon'ble Justice Rao",
                "2026-12-25T12:00:00Z",
                "Asia/Kolkata",
                "CONFIDENTIAL - CASEVAULT",
                List.of(
                        new BriefPackManifest.Item(1, "Writ Petition", "PLEADING", "v2"),
                        new BriefPackManifest.Item(2, "Annexure Bundle", "EVIDENCE", "v1")
                )
        );

        BriefPackMerger merger = new BriefPackMerger(100, 500);
        BriefPackMerger.MergedPdfResult result = merger.merge(manifest, List.of(doc1, doc2));

        // Cover (1) + TOC (1) + 2 + 3 = 7 pages
        assertEquals(7, result.pageCount());
        assertEquals(HashService.sha256Hex(result.pdfBytes()), result.sha256Hex());

        try (PDDocument merged = Loader.loadPDF(result.pdfBytes())) {
            assertEquals(7, merged.getNumberOfPages());
            PDFTextStripper stripper = new PDFTextStripper();
            stripper.setStartPage(2);
            stripper.setEndPage(2);
            String tocText = stripper.getText(merged);
            assertTrue(tocText.contains("Writ Petition"));
            assertTrue(tocText.contains("3 (2p)")); // starts on page 3
            assertTrue(tocText.contains("5 (3p)")); // starts on page 5
        }
    }

    @Test
    void generatesCauseListAndFeeReceiptPdfs() throws Exception {
        CauseListRequest causeList = new CauseListRequest(
                "Mehta & Associates",
                "25 Dec 2026",
                "Asia/Kolkata",
                "2026-12-25T03:00:00Z",
                List.of(new CauseListRequest.HearingEntry(
                        "10:30 - 11:30",
                        "WP(C) 1423/2026",
                        "ABC Corp vs State",
                        "Delhi High Court",
                        "Courtroom 4",
                        "Adv. Rohan Mehta",
                        "Arguments",
                        true
                ))
        );
        CauseListGenerator.GeneratedPdf causePdf = new CauseListGenerator().generate(causeList);
        assertEquals(1, causePdf.pageCount());
        try (PDDocument doc = Loader.loadPDF(causePdf.pdfBytes())) {
            String text = new PDFTextStripper().getText(doc);
            assertTrue(text.contains("DAILY CAUSE LIST"));
            assertTrue(text.contains("[CLASH]"));
        }

        FeeReceiptRequest receipt = new FeeReceiptRequest(
                "Mehta & Associates",
                "12 Barakhamba Road, New Delhi",
                "CV-2026-0001",
                "25 Dec 2026, 05:30 PM",
                "Asia/Kolkata",
                "WP(C) 1423/2026",
                "ABC Corp vs State",
                "ABC Corp Pvt Ltd",
                "Drafting & Filing Fee",
                1500050L,
                "INR",
                "order_test_123",
                "pay_test_456"
        );
        FeeReceiptGenerator.GeneratedPdf receiptPdf = new FeeReceiptGenerator().generate(receipt);
        assertEquals(1, receiptPdf.pageCount());
        try (PDDocument doc = Loader.loadPDF(receiptPdf.pdfBytes())) {
            String text = new PDFTextStripper().getText(doc);
            assertTrue(text.contains("INR 15,000.50"));
            assertTrue(text.contains("pay_test_456"));
            assertTrue(text.contains("WEBHOOK VERIFIED"));
        }
    }

    @Test
    void enforcesInternalTokenAndHandlesBinaryPackOverHttp() throws Exception {
        EngineConfig config = new EngineConfig(
                0, TEST_TOKEN, 5 * 1024 * 1024, 10 * 1024 * 1024, 50, 10,
                1024 * 1024, 5000, 10000, 4, 2, 8);
        HttpServer server = Main.createServer(config);
        server.start();
        int port = server.getAddress().getPort();
        HttpClient client = HttpClient.newHttpClient();

        try {
            // 1. Health endpoint works without token
            HttpResponse<String> health = client.send(
                    HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + "/internal/v1/health"))
                            .GET().build(),
                    HttpResponse.BodyHandlers.ofString());
            assertEquals(200, health.statusCode());
            assertTrue(health.body().contains("ok"));

            byte[] samplePdf = PdfValidatorTest.createSamplePdf("HTTP Test", 1);

            // 2. Missing X-Internal-Token -> 401
            HttpResponse<String> unauth = client.send(
                    HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + "/internal/v1/pdf/validate-and-hash"))
                            .header("Content-Type", "application/pdf")
                            .POST(HttpRequest.BodyPublishers.ofByteArray(samplePdf))
                            .build(),
                    HttpResponse.BodyHandlers.ofString());
            assertEquals(401, unauth.statusCode());

            // 3. Valid X-Internal-Token -> 200 with exact SHA-256
            HttpResponse<String> valid = client.send(
                    HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + "/internal/v1/pdf/validate-and-hash"))
                            .header("X-Internal-Token", TEST_TOKEN)
                            .header("X-Request-Id", "req_http_1")
                            .header("Content-Type", "application/pdf")
                            .POST(HttpRequest.BodyPublishers.ofByteArray(samplePdf))
                            .build(),
                    HttpResponse.BodyHandlers.ofString());
            assertEquals(200, valid.statusCode());
            assertTrue(valid.body().contains(HashService.sha256Hex(samplePdf)));

            // 4. Length-prefixed binary merge pack over HTTP
            BriefPackManifest manifest = new BriefPackManifest(
                    "Test Firm", "CS 10/2026", "A vs B", "District Court",
                    "Judge X", "2026-12-25T12:00:00Z", "Asia/Kolkata", "CONFIDENTIAL",
                    List.of(new BriefPackManifest.Item(1, "Plaint", "PLEADING", "v1"))
            );
            byte[] manifestBytes = MAPPER.writeValueAsBytes(manifest);
            ByteArrayOutputStream packOut = new ByteArrayOutputStream();
            DataOutputStream dos = new DataOutputStream(packOut);
            dos.writeInt(manifestBytes.length);
            dos.write(manifestBytes);
            dos.writeInt(samplePdf.length);
            dos.write(samplePdf);
            dos.flush();

            HttpResponse<byte[]> merged = client.send(
                    HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + "/internal/v1/pdf/merge-brief-pack"))
                            .header("X-Internal-Token", TEST_TOKEN)
                            .header("Content-Type", "application/octet-stream")
                            .POST(HttpRequest.BodyPublishers.ofByteArray(packOut.toByteArray()))
                            .build(),
                    HttpResponse.BodyHandlers.ofByteArray());
            assertEquals(200, merged.statusCode());
            assertEquals("3", merged.headers().firstValue("X-Page-Count").orElse(""));
            assertEquals(HashService.sha256Hex(merged.body()),
                    merged.headers().firstValue("X-SHA256-Hex").orElse(""));

            // 5. Malicious oversized frame length header -> 400 (no OOM)
            ByteArrayOutputStream badPack = new ByteArrayOutputStream();
            new DataOutputStream(badPack).writeInt(Integer.MAX_VALUE);
            HttpResponse<String> badResp = client.send(
                    HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + "/internal/v1/pdf/merge-brief-pack"))
                            .header("X-Internal-Token", TEST_TOKEN)
                            .header("Content-Type", "application/octet-stream")
                            .POST(HttpRequest.BodyPublishers.ofByteArray(badPack.toByteArray()))
                            .build(),
                    HttpResponse.BodyHandlers.ofString());
            assertEquals(400, badResp.statusCode());
            assertTrue(badResp.body().contains("INVALID_MANIFEST"));
        } finally {
            server.stop(0);
        }
    }
}
