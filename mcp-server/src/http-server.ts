#!/usr/bin/env node
/**
 * 自動販売機 MCP HTTPサーバー
 *
 * Streamable HTTP Transport を使用したMCPサーバー
 */

import express, { Request, Response } from "express";
import { randomUUID } from "crypto";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { createServer, VENDING_SERVER_URL, TOOL_PREFIX } from "./server.js";

const PORT = parseInt(process.env.MCP_HTTP_PORT || "8080", 10);

const app = express();
app.use(express.json());

// セッション管理
const transports: Map<string, StreamableHTTPServerTransport> = new Map();

/**
 * POST /mcp - MCPリクエストを処理
 */
app.post("/mcp", async (req: Request, res: Response) => {
  const sessionIdHeader = req.headers["mcp-session-id"] as string;
  const method = req.body?.method || "unknown";
  console.log(
    `[HTTP] POST /mcp 受信: sessionId=${sessionIdHeader || "なし"}, method=${method}, activeSessions=${transports.size}`
  );

  const providedSessionId = req.headers["mcp-session-id"] as string;
  const sessionId = providedSessionId || randomUUID();

  let transport = transports.get(sessionId);

  if (!transport) {
    if (providedSessionId && method !== "initialize") {
      console.log(`[HTTP] 無効なセッションID: ${providedSessionId}, method=${method}`);
      res.status(400).json({
        jsonrpc: "2.0",
        error: {
          code: -32002,
          message: "Session not found. Please reinitialize the connection.",
        },
        id: req.body?.id ?? null,
      });
      return;
    }

    transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: () => sessionId,
    });
    transports.set(sessionId, transport);

    const server = createServer();
    await server.connect(transport);

    console.log(`[HTTP] 新規セッション開始: ${sessionId}`);
  }

  try {
    await transport.handleRequest(req, res, req.body);
  } catch (error) {
    console.error(`[HTTP] リクエスト処理エラー:`, error);
    const errorMessage =
      error instanceof Error ? error.message : "Internal error";

    if (
      errorMessage.includes("not initialized") ||
      errorMessage.includes("Server not initialized")
    ) {
      transports.delete(sessionId);
      console.log(`[HTTP] 無効なセッションを削除: ${sessionId}`);
    }

    if (!res.headersSent) {
      res.status(400).json({
        jsonrpc: "2.0",
        error: { code: -32002, message: errorMessage },
        id: req.body?.id ?? null,
      });
    }
  }
});

/**
 * GET /mcp - SSEストリーム用
 */
app.get("/mcp", async (req: Request, res: Response) => {
  const sessionId = req.headers["mcp-session-id"] as string;

  if (!sessionId) {
    res.status(400).json({
      jsonrpc: "2.0",
      error: {
        code: -32600,
        message: "mcp-session-id header is required for GET requests",
      },
      id: null,
    });
    return;
  }

  const transport = transports.get(sessionId);
  if (!transport) {
    res.status(404).json({
      jsonrpc: "2.0",
      error: { code: -32600, message: "Session not found" },
      id: null,
    });
    return;
  }

  try {
    await transport.handleRequest(req, res);
  } catch (error) {
    console.error(`[HTTP] SSEストリームエラー:`, error);
    if (!res.headersSent) {
      res.status(500).json({
        jsonrpc: "2.0",
        error: {
          code: -32603,
          message: error instanceof Error ? error.message : "Internal error",
        },
        id: null,
      });
    }
  }
});

/**
 * DELETE /mcp - セッション終了
 */
app.delete("/mcp", async (req: Request, res: Response) => {
  const sessionId = req.headers["mcp-session-id"] as string;

  if (!sessionId) {
    res.status(400).json({
      jsonrpc: "2.0",
      error: { code: -32600, message: "mcp-session-id header is required" },
      id: null,
    });
    return;
  }

  const transport = transports.get(sessionId);
  if (transport) {
    try {
      await transport.close();
    } catch (error) {
      console.error(`[HTTP] セッション終了エラー:`, error);
    }
    transports.delete(sessionId);
    console.log(`[HTTP] セッション終了: ${sessionId}`);
  }

  res.status(204).send();
});

/**
 * GET /health - ヘルスチェック
 */
app.get("/health", (_req: Request, res: Response) => {
  res.json({
    status: "healthy",
    server: "vending-machine-mcp",
    version: "1.0.0",
    transport: "streamable-http",
    vendingServerUrl: VENDING_SERVER_URL,
    toolPrefix: TOOL_PREFIX || null,
    activeSessions: transports.size,
  });
});

// サーバー起動
const server = app.listen(PORT, () => {
  console.log(`[HTTP] vending-machine-mcp Streamable HTTP サーバー起動`);
  console.log(`[HTTP] ポート: ${PORT}`);
  console.log(`[HTTP] 自動販売機サーバー: ${VENDING_SERVER_URL}`);
  console.log(`[HTTP] ツールプレフィックス: ${TOOL_PREFIX || "なし"}`);
  console.log(`[HTTP] MCPエンドポイント: http://localhost:${PORT}/mcp`);
  console.log(`[HTTP] ヘルスチェック: http://localhost:${PORT}/health`);
});

// グレースフルシャットダウン
process.on("SIGINT", async () => {
  console.log("\n[HTTP] シャットダウン中...");

  for (const [sessionId, transport] of transports) {
    try {
      await transport.close();
      console.log(`[HTTP] セッション終了: ${sessionId}`);
    } catch (error) {
      console.error(`[HTTP] セッション終了エラー: ${sessionId}`, error);
    }
  }
  transports.clear();

  server.close(() => {
    console.log("[HTTP] サーバー停止完了");
    process.exit(0);
  });
});

process.on("SIGTERM", () => {
  process.emit("SIGINT");
});
