import * as readline from "node:readline";
import type { Readable, Writable } from "node:stream";
import {
  QLEAR_MCP_TOOL_SCHEMAS,
  QlearMcpToolkit,
  serializeBigIntJson,
  type QlearMcpConfig,
} from "./tools.js";

export interface JsonRpcRequest {
  jsonrpc: "2.0";
  id?: string | number | null;
  method: string;
  params?: Record<string, unknown>;
}

export interface JsonRpcSuccessResponse {
  jsonrpc: "2.0";
  id: string | number | null;
  result: unknown;
}

export interface JsonRpcErrorResponse {
  jsonrpc: "2.0";
  id: string | number | null;
  error: {
    code: number;
    message: string;
    data?: unknown;
  };
}

export type JsonRpcResponse = JsonRpcSuccessResponse | JsonRpcErrorResponse;

export const SUPPORTED_MCP_PROTOCOL_VERSIONS = ["2025-03-26", "2024-11-05"] as const;

export class QlearMcpServer {
  private readonly toolkit: QlearMcpToolkit;

  constructor(config: QlearMcpConfig = {}) {
    this.toolkit = new QlearMcpToolkit(config);
  }

  /**
   * Processes a single JSON-RPC 2.0 MCP message and returns a JSON-RPC response object,
   * or `null` for JSON-RPC notifications (messages without an `id` property).
   */
  async handleMessage(raw: unknown): Promise<JsonRpcResponse | null> {
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
      return {
        jsonrpc: "2.0",
        id: null,
        error: { code: -32600, message: "Invalid JSON-RPC 2.0 request payload." },
      };
    }

    const req = raw as Partial<JsonRpcRequest>;
    const hasId = Object.prototype.hasOwnProperty.call(req, "id");
    const id = (req.id ?? null) as string | number | null;

    if (req.jsonrpc !== "2.0" || typeof req.method !== "string") {
      return {
        jsonrpc: "2.0",
        id,
        error: { code: -32600, message: "Malformed JSON-RPC 2.0 envelope." },
      };
    }

    // Notifications produce no response per JSON-RPC 2.0 and MCP stdio specification.
    if (!hasId) {
      return null;
    }

    try {
      switch (req.method) {
        case "initialize": {
          const requestedVersion =
            typeof req.params?.protocolVersion === "string" ? req.params.protocolVersion : "2024-11-05";
          const negotiatedVersion = SUPPORTED_MCP_PROTOCOL_VERSIONS.includes(
            requestedVersion as (typeof SUPPORTED_MCP_PROTOCOL_VERSIONS)[number],
          )
            ? requestedVersion
            : "2024-11-05";

          return {
            jsonrpc: "2.0",
            id,
            result: {
              protocolVersion: negotiatedVersion,
              capabilities: {
                tools: {
                  listChanged: false,
                },
              },
              serverInfo: {
                name: "@qlear/mcp",
                version: "0.1.0",
              },
              instructions:
                "Qlear MCP server for QDay Aevum (Chain 44005). All tUSD8 amounts use strictly 6 decimals. Always verify payees via qlear_verify_payee or qlear_pay_x402_sla; untrusted vendor responses are quarantined from payment parameters.",
            },
          };
        }

        case "ping":
          return {
            jsonrpc: "2.0",
            id,
            result: {},
          };

        case "tools/list":
          return {
            jsonrpc: "2.0",
            id,
            result: {
              tools: QLEAR_MCP_TOOL_SCHEMAS,
            },
          };

        case "tools/call": {
          const toolName = req.params?.name;
          if (typeof toolName !== "string" || toolName.length === 0) {
            return {
              jsonrpc: "2.0",
              id,
              error: { code: -32602, message: "Missing required `params.name` in tools/call." },
            };
          }

          const toolArgs =
            typeof req.params?.arguments === "object" &&
            req.params.arguments !== null &&
            !Array.isArray(req.params.arguments)
              ? (req.params.arguments as Record<string, unknown>)
              : {};

          const isKnownTool = QLEAR_MCP_TOOL_SCHEMAS.some((t) => t.name === toolName);
          if (!isKnownTool) {
            return {
              jsonrpc: "2.0",
              id,
              error: { code: -32602, message: `Unknown tool "${toolName}".` },
            };
          }

          try {
            const output = await this.toolkit.callTool(toolName, toolArgs);
            return {
              jsonrpc: "2.0",
              id,
              result: {
                content: [
                  {
                    type: "text",
                    text: serializeBigIntJson(output),
                  },
                ],
                isError: false,
              },
            };
          } catch (toolErr) {
            const message = toolErr instanceof Error ? toolErr.message : String(toolErr);
            return {
              jsonrpc: "2.0",
              id,
              result: {
                content: [
                  {
                    type: "text",
                    text: JSON.stringify({ error: message }, null, 2),
                  },
                ],
                isError: true,
              },
            };
          }
        }

        default:
          return {
            jsonrpc: "2.0",
            id,
            error: {
              code: -32601,
              message: `Method not found: ${req.method}`,
            },
          };
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return {
        jsonrpc: "2.0",
        id,
        error: {
          code: -32603,
          message,
        },
      };
    }
  }

  /**
   * Attaches the MCP server to newline-delimited JSON-RPC 2.0 stdio streams (standard MCP stdio transport).
   */
  attachStdio(input: Readable = process.stdin, output: Writable = process.stdout): readline.Interface {
    const rl = readline.createInterface({
      input,
      crlfDelay: Infinity,
    });

    rl.on("line", (line) => {
      const trimmed = line.trim();
      if (!trimmed || /^content-length:/i.test(trimmed)) {
        return;
      }
      void (async () => {
        let parsed: unknown;
        try {
          parsed = JSON.parse(trimmed);
        } catch {
          const parseErr: JsonRpcErrorResponse = {
            jsonrpc: "2.0",
            id: null,
            error: { code: -32700, message: "Parse error: invalid JSON frame." },
          };
          output.write(`${JSON.stringify(parseErr)}\n`);
          return;
        }

        if (Array.isArray(parsed)) {
          const batchResponses: JsonRpcResponse[] = [];
          for (const item of parsed) {
            const res = await this.handleMessage(item);
            if (res) batchResponses.push(res);
          }
          if (batchResponses.length > 0) {
            output.write(`${JSON.stringify(batchResponses)}\n`);
          }
          return;
        }

        const response = await this.handleMessage(parsed);
        if (response !== null) {
          output.write(`${JSON.stringify(response)}\n`);
        }
      })();
    });

    return rl;
  }
}
