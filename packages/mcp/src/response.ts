import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";

/** 들여쓰기 없는 JSON 으로 응답해 에이전트가 읽는 토큰을 줄인다. */
export function jsonResult(value: unknown): CallToolResult {
  return { content: [{ type: "text", text: JSON.stringify(value) }] };
}

export function errorResult(message: string): CallToolResult {
  return { isError: true, content: [{ type: "text", text: message }] };
}
