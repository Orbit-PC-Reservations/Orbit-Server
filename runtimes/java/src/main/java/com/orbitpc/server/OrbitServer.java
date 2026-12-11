package com.orbitpc.server;

import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;

import java.io.IOException;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;

public final class OrbitServer {
    private static final String VERSION = "0.1.0";

    private OrbitServer() {
    }

    public static void main(String[] args) throws IOException {
        String host = System.getenv().getOrDefault("ORBIT_HOST", "127.0.0.1");
        int port = parsePort(System.getenv().getOrDefault("ORBIT_PORT", "3000"));

        HttpServer server = HttpServer.create(new InetSocketAddress(host, port), 0);
        server.createContext("/health", OrbitServer::handleHealth);
        server.createContext("/", OrbitServer::handleNotFound);
        server.setExecutor(null);
        Runtime.getRuntime().addShutdownHook(new Thread(() -> server.stop(1)));
        server.start();

        System.out.printf("ORBIT Server (Java) listening at http://%s:%d%n", host, port);
    }

    private static int parsePort(String value) {
        try {
            int port = Integer.parseInt(value);
            if (port < 1 || port > 65535) {
                throw new IllegalArgumentException("ORBIT_PORT must be between 1 and 65535.");
            }
            return port;
        } catch (NumberFormatException exception) {
            throw new IllegalArgumentException("ORBIT_PORT must be a valid integer.", exception);
        }
    }

    private static void handleHealth(HttpExchange exchange) throws IOException {
        if (!"GET".equalsIgnoreCase(exchange.getRequestMethod())
                || !"/health".equals(exchange.getRequestURI().getPath())) {
            handleNotFound(exchange);
            return;
        }

        String body = """
                {"status":"ok","application":"ORBIT Server","runtime":"java","version":"%s"}
                """.formatted(VERSION).trim();
        sendJson(exchange, 200, body);
    }

    private static void handleNotFound(HttpExchange exchange) throws IOException {
        sendJson(exchange, 404,
                "{\"error\":\"not_found\",\"message\":\"The requested endpoint does not exist.\"}");
    }

    private static void sendJson(HttpExchange exchange, int status, String body) throws IOException {
        byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
        exchange.getResponseHeaders().set("Content-Type", "application/json; charset=utf-8");
        exchange.getResponseHeaders().set("Cache-Control", "no-store");
        exchange.sendResponseHeaders(status, bytes.length);
        try (var output = exchange.getResponseBody()) {
            output.write(bytes);
        }
    }
}
