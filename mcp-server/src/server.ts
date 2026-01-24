/**
 * 自動販売機 MCPサーバー
 *
 * 商品一覧、在庫管理、購入、サイネージ表示などの機能を提供
 */

import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
  Tool,
} from "@modelcontextprotocol/sdk/types.js";

// 環境変数
const VENDING_SERVER_URL =
  process.env.VENDING_SERVER_URL || "http://localhost:3000";
const TOOL_PREFIX = process.env.TOOL_PREFIX || "";

// タイムアウト設定（ミリ秒）
const FETCH_TIMEOUT = 10000; // 10秒

/**
 * ツール名にプレフィックスを付加
 */
function prefixToolName(name: string): string {
  return TOOL_PREFIX ? `${TOOL_PREFIX}-${name}` : name;
}

/**
 * ツール名からプレフィックスを除去
 */
function stripToolPrefix(name: string): string {
  if (!TOOL_PREFIX) return name;
  const prefix = `${TOOL_PREFIX}-`;
  return name.startsWith(prefix) ? name.slice(prefix.length) : name;
}

// ツール定義
const TOOLS: Tool[] = [
  {
    name: "list_products",
    description:
      "自動販売機の商品一覧を取得します。カテゴリでフィルタリング可能です。",
    inputSchema: {
      type: "object",
      properties: {
        category: {
          type: "string",
          description:
            "カテゴリでフィルタリング（soft_drink, water, coffee, tea, juice, energy）",
        },
      },
    },
  },
  {
    name: "get_product",
    description: "指定した商品の詳細情報を取得します。",
    inputSchema: {
      type: "object",
      properties: {
        productId: {
          type: "string",
          description: "商品ID（例: cola, water, coffee）",
        },
      },
      required: ["productId"],
    },
  },
  {
    name: "get_inventory",
    description:
      "全商品の在庫状況を取得します。在庫切れや低在庫の商品を確認できます。",
    inputSchema: {
      type: "object",
      properties: {},
    },
  },
  {
    name: "purchase_product",
    description: "商品を購入します。在庫がある場合のみ購入可能です。",
    inputSchema: {
      type: "object",
      properties: {
        productId: {
          type: "string",
          description: "購入する商品ID",
        },
        quantity: {
          type: "number",
          description: "購入数量（デフォルト: 1）",
        },
      },
      required: ["productId"],
    },
  },
  {
    name: "get_purchase_history",
    description: "購入履歴を取得します。",
    inputSchema: {
      type: "object",
      properties: {
        limit: {
          type: "number",
          description: "取得件数（デフォルト: 10）",
        },
      },
    },
  },
  {
    name: "push_signage_content",
    description:
      "自動販売機のサイネージにHTMLコンテンツを表示します。広告やお知らせの表示に使用します。",
    inputSchema: {
      type: "object",
      properties: {
        content: {
          type: "string",
          description: "表示するHTMLコンテンツ",
        },
      },
      required: ["content"],
    },
  },
  {
    name: "get_signage_status",
    description: "現在のサイネージ表示状態を取得します。",
    inputSchema: {
      type: "object",
      properties: {},
    },
  },
  {
    name: "restock_all",
    description:
      "全商品の在庫を満タンに補充します。在庫が減っている商品のみ補充されます。",
    inputSchema: {
      type: "object",
      properties: {},
    },
  },
];

/**
 * MCPサーバーを作成
 */
export function createServer(): Server {
  const server = new Server(
    {
      name: "vending-machine-mcp",
      version: "1.0.0",
    },
    {
      capabilities: {
        tools: {},
      },
    }
  );

  // ツール一覧
  server.setRequestHandler(ListToolsRequestSchema, async () => {
    const prefixedTools = TOOLS.map((tool) => ({
      ...tool,
      name: prefixToolName(tool.name),
    }));
    return { tools: prefixedTools };
  });

  // ツール実行
  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const { name: rawName, arguments: args } = request.params;
    const name = stripToolPrefix(rawName);

    try {
      switch (name) {
        case "list_products": {
          const { category } = args as { category?: string };
          const url = new URL(`${VENDING_SERVER_URL}/api/products`);
          if (category) url.searchParams.set("category", category);

          const response = await fetch(url.toString(), {
            signal: AbortSignal.timeout(FETCH_TIMEOUT),
          });
          const data = await response.json();

          return {
            content: [
              {
                type: "text",
                text: JSON.stringify(data, null, 2),
              },
            ],
          };
        }

        case "get_product": {
          const { productId } = args as { productId: string };
          const response = await fetch(
            `${VENDING_SERVER_URL}/api/products/${productId}`,
            { signal: AbortSignal.timeout(FETCH_TIMEOUT) }
          );

          if (!response.ok) {
            const error = await response.json();
            return {
              content: [{ type: "text", text: JSON.stringify(error) }],
              isError: true,
            };
          }

          const data = await response.json();
          return {
            content: [{ type: "text", text: JSON.stringify(data, null, 2) }],
          };
        }

        case "get_inventory": {
          const response = await fetch(`${VENDING_SERVER_URL}/api/inventory`, {
            signal: AbortSignal.timeout(FETCH_TIMEOUT),
          });
          const data = await response.json();

          return {
            content: [{ type: "text", text: JSON.stringify(data, null, 2) }],
          };
        }

        case "purchase_product": {
          const { productId, quantity } = args as {
            productId: string;
            quantity?: number;
          };

          const response = await fetch(`${VENDING_SERVER_URL}/api/purchase`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ productId, quantity: quantity || 1 }),
            signal: AbortSignal.timeout(FETCH_TIMEOUT),
          });

          const data = await response.json();

          if (!response.ok) {
            return {
              content: [{ type: "text", text: JSON.stringify(data) }],
              isError: true,
            };
          }

          return {
            content: [{ type: "text", text: JSON.stringify(data, null, 2) }],
          };
        }

        case "get_purchase_history": {
          const { limit } = args as { limit?: number };
          const url = new URL(`${VENDING_SERVER_URL}/api/purchases`);
          if (limit) url.searchParams.set("limit", limit.toString());

          const response = await fetch(url.toString(), {
            signal: AbortSignal.timeout(FETCH_TIMEOUT),
          });
          const data = await response.json();

          return {
            content: [{ type: "text", text: JSON.stringify(data, null, 2) }],
          };
        }

        case "push_signage_content": {
          const { content } = args as { content: string };

          const response = await fetch(
            `${VENDING_SERVER_URL}/api/signage/push`,
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ content }),
              signal: AbortSignal.timeout(FETCH_TIMEOUT),
            }
          );

          const data = await response.json();

          if (!response.ok) {
            return {
              content: [{ type: "text", text: JSON.stringify(data) }],
              isError: true,
            };
          }

          return {
            content: [{ type: "text", text: JSON.stringify(data, null, 2) }],
          };
        }

        case "get_signage_status": {
          const response = await fetch(`${VENDING_SERVER_URL}/api/signage`, {
            signal: AbortSignal.timeout(FETCH_TIMEOUT),
          });

          if (!response.ok) {
            if (response.status === 404) {
              return {
                content: [
                  {
                    type: "text",
                    text: JSON.stringify({
                      status: "no_content",
                      message: "サイネージコンテンツが設定されていません",
                    }),
                  },
                ],
              };
            }
            const error = await response.json();
            return {
              content: [{ type: "text", text: JSON.stringify(error) }],
              isError: true,
            };
          }

          const data = await response.json();
          return {
            content: [{ type: "text", text: JSON.stringify(data, null, 2) }],
          };
        }

        case "restock_all": {
          const response = await fetch(`${VENDING_SERVER_URL}/api/restock`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({}),
            signal: AbortSignal.timeout(FETCH_TIMEOUT),
          });

          const data = await response.json();

          if (!response.ok) {
            return {
              content: [{ type: "text", text: JSON.stringify(data) }],
              isError: true,
            };
          }

          return {
            content: [{ type: "text", text: JSON.stringify(data, null, 2) }],
          };
        }

        default:
          return {
            content: [
              { type: "text", text: `Unknown tool: ${name}` },
            ],
            isError: true,
          };
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error(`[MCP] ツール実行エラー (${name}):`, message);
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify({ error: "tool_execution_error", message }),
          },
        ],
        isError: true,
      };
    }
  });

  return server;
}

export { VENDING_SERVER_URL, TOOL_PREFIX };
