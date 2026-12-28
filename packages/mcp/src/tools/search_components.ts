import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { type ComponentInfo, loadComponents } from "../data.js";
import { jsonResult } from "../response.js";

interface SearchResult {
  name: string;
  importPath: string;
  summary: string;
}

const firstSentence = (text: string): string =>
  text.split(/(?<=[.다]\.?)\s/)[0] ?? "";

/** 이름이 일치할수록 앞에 둔다. 0 이면 결과에서 제외한다. */
function score(component: ComponentInfo, query: string): number {
  const name = component.name.toLowerCase();
  if (!query || name === query) return 3;
  if (name.includes(query)) return 2;
  return component.description.toLowerCase().includes(query) ? 1 : 0;
}

export function registerSearchComponents(server: McpServer): void {
  server.registerTool(
    "search_components",
    {
      description:
        "Find design system components and primitives, best match first. Omit query to list all. Then call get_component_detail.",
      inputSchema: {
        query: z
          .string()
          .describe("Part of a component name or description")
          .optional(),
      },
      annotations: { readOnlyHint: true },
    },
    async ({ query = "" }) => {
      const needle = query.trim().toLowerCase();
      const results: SearchResult[] = Object.values(loadComponents())
        .map((component) => ({ component, rank: score(component, needle) }))
        .filter(({ rank }) => rank > 0)
        .sort((a, b) => b.rank - a.rank)
        .map(({ component }) => ({
          name: component.name,
          importPath: component.importPath,
          summary: firstSentence(component.description),
        }));
      return jsonResult(results);
    },
  );
}
