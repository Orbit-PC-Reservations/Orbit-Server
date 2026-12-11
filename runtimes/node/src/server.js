"use strict";

const http = require("node:http");

const HOST = process.env.ORBIT_HOST || "127.0.0.1";
const PORT = Number.parseInt(process.env.ORBIT_PORT || "3000", 10);
const VERSION = "0.1.0";

if (!Number.isInteger(PORT) || PORT < 1 || PORT > 65535) {
  throw new Error("ORBIT_PORT must be an integer between 1 and 65535.");
}

const server = http.createServer((request, response) => {
  if (request.method === "GET" && request.url === "/health") {
    const body = JSON.stringify({
      status: "ok",
      application: "ORBIT Server",
      runtime: "node",
      version: VERSION
    });

    response.writeHead(200, {
      "content-type": "application/json; charset=utf-8",
      "content-length": Buffer.byteLength(body),
      "cache-control": "no-store"
    });
    response.end(body);
    return;
  }

  const body = JSON.stringify({
    error: "not_found",
    message: "The requested endpoint does not exist."
  });
  response.writeHead(404, {
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(body),
    "cache-control": "no-store"
  });
  response.end(body);
});

server.listen(PORT, HOST, () => {
  console.log(`ORBIT Server (Node.js) listening at http://${HOST}:${PORT}`);
});

function shutdown(signal) {
  console.log(`Received ${signal}; shutting down.`);
  server.close((error) => {
    if (error) {
      console.error(error);
      process.exitCode = 1;
    }
  });
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
