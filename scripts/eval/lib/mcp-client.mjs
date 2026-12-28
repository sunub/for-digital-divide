/** stdio 로 MCP 서버를 띄우고 JSON-RPC 로 호출하는 최소 클라이언트. */
import { spawn } from "node:child_process";

const TIMEOUT_MS = 30_000;

export async function connectMcp(serverEntry) {
  const child = spawn("node", [serverEntry], {
    stdio: ["pipe", "pipe", "pipe"],
  });
  const pending = new Map();
  let buffer = "";
  let log = "";
  let nextId = 1;

  child.stdout.on("data", (chunk) => {
    buffer += chunk.toString();
    let newline = buffer.indexOf("\n");
    while (newline >= 0) {
      const message = JSON.parse(buffer.slice(0, newline));
      buffer = buffer.slice(newline + 1);
      pending.get(message.id)?.resolve(message);
      pending.delete(message.id);
      newline = buffer.indexOf("\n");
    }
  });
  child.stderr.on("data", (chunk) => {
    log += chunk.toString();
  });
  // 준비 명령을 빠뜨리면 서버가 바로 꺼진다. 시간 초과를 기다리지 않고 서버가 남긴 오류를 보여 준다
  child.on("close", () => {
    for (const { reject } of pending.values()) {
      reject(
        new Error(
          `MCP 서버가 꺼졌습니다. scripts/eval/README.md 의 준비 명령을 먼저 실행하세요.\n${log.trim()}`,
        ),
      );
    }
  });

  const request = (method, params) =>
    new Promise((resolve, reject) => {
      const id = nextId++;
      const timer = setTimeout(
        () => reject(new Error(`MCP timeout: ${method}`)),
        TIMEOUT_MS,
      );
      const settle = (done) => (value) => {
        clearTimeout(timer);
        done(value);
      };
      pending.set(id, { resolve: settle(resolve), reject: settle(reject) });
      child.stdin.write(
        `${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`,
      );
    });

  await request("initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "mcp-benchmark", version: "1.0.0" },
  });
  child.stdin.write(
    `${JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" })}\n`,
  );
  const { result } = await request("tools/list", {});

  return {
    tools: result.tools,
    /** 도구를 호출해 { isError, text } 를 돌려준다. 프로토콜 오류는 protocolError 로 구분한다. */
    async call(name, args = {}) {
      const message = await request("tools/call", { name, arguments: args });
      if (message.error)
        return {
          isError: true,
          protocolError: true,
          text: message.error.message,
        };
      return {
        isError: Boolean(message.result.isError),
        protocolError: false,
        text: message.result.content.map((c) => c.text ?? "").join("\n"),
      };
    },
    close: () => child.kill(),
  };
}
