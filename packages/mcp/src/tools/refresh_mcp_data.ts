import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { designSystemRoot, loadComponents, loadTokens } from "../data.js";
import { errorResult, jsonResult } from "../response.js";

const run = promisify(execFile);
const BUILD_TIMEOUT_MS = 120_000;

export function registerRefreshMcpData(server: McpServer): void {
  server.registerTool(
    "refresh_mcp_data",
    {
      description:
        "Rebuild the metadata after design system source changes. Writes files in packages/design-system/dist.",
      annotations: { readOnlyHint: false },
    },
    async () => {
      try {
        console.error(`Running build:mcp in ${designSystemRoot}...`);
        await run("pnpm", ["build:mcp"], {
          cwd: designSystemRoot,
          timeout: BUILD_TIMEOUT_MS,
        });
        loadTokens();
        return jsonResult({
          refreshed: true,
          components: Object.keys(loadComponents()).length,
        });
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        return errorResult(`Failed to refresh MCP metadata: ${reason}`);
      }
    },
  );
}
