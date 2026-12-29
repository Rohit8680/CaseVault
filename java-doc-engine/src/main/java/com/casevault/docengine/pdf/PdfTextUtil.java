package com.casevault.docengine.pdf;

import java.io.IOException;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import org.apache.pdfbox.pdmodel.font.PDFont;

public final class PdfTextUtil {
    private PdfTextUtil() {}

    /**
     * Standard Type1 PDF fonts (Helvetica) support WinAnsiEncoding only.
     * Strip/replace unsupported characters (e.g., emojis, Indic glyphs, control chars)
     * so untrusted input never throws IllegalArgumentException during PDF rendering.
     */
    public static String sanitize(String input, int maxLen) {
        if (input == null) {
            return "";
        }
        StringBuilder sb = new StringBuilder(Math.min(input.length(), maxLen));
        for (int i = 0; i < input.length() && sb.length() < maxLen; i++) {
            char c = input.charAt(i);
            if (c == '\r' || c == '\n' || c == '\t') {
                sb.append(' ');
            } else if (c == '\u20B9') {
                sb.append("INR ");
            } else if (c == '\u2014' || c == '\u2013') {
                sb.append('-');
            } else if (c == '\u2018' || c == '\u2019') {
                sb.append('\'');
            } else if (c == '\u201C' || c == '\u201D') {
                sb.append('"');
            } else if (c >= 0x20 && c <= 0x7E) {
                sb.append(c);
            } else {
                sb.append('?');
            }
        }
        return sb.toString().trim();
    }

    public static String truncateToWidth(String text, PDFont font, float fontSize, float maxWidth)
            throws IOException {
        String safe = sanitize(text, 300);
        if (measure(safe, font, fontSize) <= maxWidth) {
            return safe;
        }
        String ellipsis = "...";
        int end = safe.length();
        while (end > 0) {
            String candidate = safe.substring(0, end) + ellipsis;
            if (measure(candidate, font, fontSize) <= maxWidth) {
                return candidate;
            }
            end--;
        }
        return ellipsis;
    }

    public static List<String> wrapLines(String text, PDFont font, float fontSize, float maxWidth)
            throws IOException {
        String safe = sanitize(text, 1000);
        List<String> lines = new ArrayList<>();
        if (safe.isEmpty()) {
            lines.add("");
            return lines;
        }
        String[] words = safe.split("\\s+");
        StringBuilder current = new StringBuilder();
        for (String word : words) {
            String candidate = current.isEmpty() ? word : current + " " + word;
            if (measure(candidate, font, fontSize) <= maxWidth) {
                current.setLength(0);
                current.append(candidate);
            } else {
                if (!current.isEmpty()) {
                    lines.add(current.toString());
                    current.setLength(0);
                }
                current.append(truncateToWidth(word, font, fontSize, maxWidth));
            }
        }
        if (!current.isEmpty()) {
            lines.add(current.toString());
        }
        return lines;
    }

    public static float measure(String text, PDFont font, float fontSize) throws IOException {
        return (font.getStringWidth(text) / 1000f) * fontSize;
    }

    public static String formatAmountFromPaise(long amountPaise, String currency) {
        String code = (currency == null || currency.isBlank()) ? "INR" : sanitize(currency, 8).toUpperCase(Locale.ROOT);
        BigDecimal major = BigDecimal.valueOf(amountPaise).divide(BigDecimal.valueOf(100), 2, RoundingMode.HALF_UP);
        return code + " " + String.format(Locale.US, "%,.2f", major);
    }
}
