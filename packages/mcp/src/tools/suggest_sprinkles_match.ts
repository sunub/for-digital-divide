import { auditStyles } from "@internal/design-system-linter";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { loadTokens } from "../data.js";
import { jsonResult } from "../response.js";

export function registerSuggestSprinklesMatch(server: McpServer): void {
  server.registerTool(
    "suggest_sprinkles_match",
    {
      description:
        "Convert raw CSS declarations to sprinkle props. 'suggestions' are valid props; 'unmatched' have no token and need custom CSS.",
      inputSchema: {
        style: z
          .record(z.string(), z.union([z.string(), z.number()]))
          .describe('CSS in camelCase, e.g. {"padding":"12px"}'),
      },
      annotations: { readOnlyHint: true },
    },
    async ({ style }) => jsonResult(auditStyles(style, loadTokens().sprinkles)),
  );
}
