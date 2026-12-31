package com.nemoai.app;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.List;

/**
 * Conversa do painel nativo com o servidor da NemoAI.
 * Usa o código de conexão gerado logado no site (?painel=1);
 * nenhuma chave secreta vai dentro do APK. Header x-nemoai-app
 * mantém o modo aplicativo (sem +18, sem compra).
 */
final class JarvisApi {
    static final String BASE = "https://nemoai-two.vercel.app";

    static class ApiException extends Exception {
        final int status;
        ApiException(int status, String message) {
            super(message);
            this.status = status;
        }
    }

    private JarvisApi() {}

    static boolean verifyToken(String token) {
        try {
            HttpURLConnection conn = open("/api/painel-token", token);
            conn.setRequestMethod("GET");
            int code = conn.getResponseCode();
            drain(conn);
            return code == 200;
        } catch (Exception e) {
            return false;
        }
    }

    /** history: pares {role, content} da conversa atual do painel. */
    static String chat(String token, String message, List<String[]> history)
            throws Exception {
        JSONObject body = new JSONObject();
        body.put("message", message);
        body.put("mode", "Padrão");
        body.put("responseLength", "Curta");
        JSONArray messages = new JSONArray();
        for (String[] item : history) {
            JSONObject m = new JSONObject();
            m.put("role", item[0]);
            m.put("content", item[1]);
            messages.put(m);
        }
        body.put("messages", messages);

        HttpURLConnection conn = open("/api/chat", token);
        conn.setRequestMethod("POST");
        conn.setDoOutput(true);
        conn.setRequestProperty("Content-Type", "application/json");
        try (OutputStream out = conn.getOutputStream()) {
            out.write(body.toString().getBytes(StandardCharsets.UTF_8));
        }
        int code = conn.getResponseCode();
        String text = readAll(code >= 200 && code < 300
                ? conn.getInputStream() : conn.getErrorStream());
        if (code == 401) throw new ApiException(401, "login");
        if (code < 200 || code >= 300) {
            throw new ApiException(code, "chat " + code);
        }
        JSONObject data = new JSONObject(text);
        String reply = data.optString("reply", "").trim();
        if (reply.isEmpty()) throw new ApiException(0, "resposta vazia");
        return reply;
    }

    /** Áudio MP3 da voz Jarvis (/api/tts). */
    static byte[] tts(String token, String text) throws Exception {
        // Uma nova tentativa só para falha temporária (429/502/503);
        // crédito acabado ou login recusado não adianta repetir.
        ApiException last = null;
        for (int attempt = 0; attempt < 2; attempt++) {
            try {
                return ttsOnce(token, text);
            } catch (ApiException e) {
                last = e;
                boolean temporary = e.status == 429 || e.status == 502
                        || e.status == 503;
                String reason = e.getMessage() == null ? "" : e.getMessage();
                if (!temporary || reason.contains("créditos")
                        || attempt == 1) {
                    throw e;
                }
                Thread.sleep(1200);
            }
        }
        throw last;
    }

    private static byte[] ttsOnce(String token, String text)
            throws Exception {
        JSONObject body = new JSONObject();
        body.put("text", text);
        HttpURLConnection conn = open("/api/tts", token);
        conn.setRequestMethod("POST");
        conn.setDoOutput(true);
        conn.setRequestProperty("Content-Type", "application/json");
        try (OutputStream out = conn.getOutputStream()) {
            out.write(body.toString().getBytes(StandardCharsets.UTF_8));
        }
        int code = conn.getResponseCode();
        if (code == 401) throw new ApiException(401, "login");
        if (code < 200 || code >= 300) {
            // O servidor manda o motivo em português ("reason"):
            // créditos acabaram, chave recusada etc. Não descartar,
            // senão o painel troca de voz em silêncio.
            String reason = "";
            try {
                JSONObject data = new JSONObject(
                        readAll(conn.getErrorStream()));
                reason = data.optString("reason", "").trim();
            } catch (Exception ignored) {
            }
            if (reason.isEmpty()) {
                reason = "o servidor de voz respondeu " + code;
            }
            throw new ApiException(code, reason);
        }
        String type = conn.getContentType();
        if (type == null || !type.toLowerCase().contains("audio")) {
            drain(conn);
            throw new ApiException(code,
                    "o servidor de voz não devolveu áudio");
        }
        try (InputStream in = conn.getInputStream()) {
            ByteArrayOutputStream buffer = new ByteArrayOutputStream();
            byte[] chunk = new byte[8192];
            int n;
            while ((n = in.read(chunk)) > 0) buffer.write(chunk, 0, n);
            byte[] mp3 = buffer.toByteArray();
            if (mp3.length < 1024) {
                throw new ApiException(code,
                        "o áudio da voz Jarvis veio vazio");
            }
            return mp3;
        }
    }

    private static HttpURLConnection open(String path, String token)
            throws Exception {
        HttpURLConnection conn =
                (HttpURLConnection) new URL(BASE + path).openConnection();
        conn.setConnectTimeout(15000);
        conn.setReadTimeout(60000);
        conn.setRequestProperty("Authorization", "Bearer " + token);
        conn.setRequestProperty("x-nemoai-app", "1");
        return conn;
    }

    private static String readAll(InputStream in) throws Exception {
        if (in == null) return "";
        try (InputStream stream = in) {
            ByteArrayOutputStream buffer = new ByteArrayOutputStream();
            byte[] chunk = new byte[8192];
            int n;
            while ((n = stream.read(chunk)) > 0) buffer.write(chunk, 0, n);
            return buffer.toString("UTF-8");
        }
    }

    private static void drain(HttpURLConnection conn) {
        try {
            readAll(conn.getErrorStream());
        } catch (Exception ignored) {
        }
    }
}
