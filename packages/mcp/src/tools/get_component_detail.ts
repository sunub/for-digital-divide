import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { loadComponents } from "../data.js";
import { errorResult, jsonResult } from "../response.js";

export function registerGetComponentDetail(server: McpServer): void {
  server.registerTool(
    "get_component_detail",
    {
      description:
        "Get a component's props (types, defaults, required), import path and usage examples. When sprinkles=true it also accepts the style props from get_theme_tokens.",
      inputSchema: {
        name: z
          .string()
          .describe("Exported name, e.g. 'Button' or 'Tooltip.Trigger'"),
      },
      annotations: { readOnlyHint: true },
    },
    async ({ name }) => {
      const components = loadComponents();
      if (Object.hasOwn(components, name)) {
        return jsonResult(components[name]);
      }
      const members = Object.keys(components).filter((key) =>
        key.startsWith(`${name}.`),
      );
      if (members.length > 0) {
        return jsonResult({ name, members: members.map((m) => components[m]) });
      }
      return errorResult(
        `Component "${name}" not found. Available: ${Object.keys(components).join(", ")}`,
      );
    },
  );
}
