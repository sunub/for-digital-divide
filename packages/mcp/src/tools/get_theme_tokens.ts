import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { loadTokens, type TokensData } from "../data.js";
import { errorResult, jsonResult } from "../response.js";

const CATEGORIES = [
  "sprinkles",
  "color",
  "space",
  "layout",
  "size",
  "fontSize",
  "fontWeight",
  "borderRadius",
  "zIndex",
  "button",
  "buttonPrimitive",
  "surface",
] as const;

interface ValueGroup {
  props: string[];
  values: Array<string | number>;
}

/** "4" 같은 숫자 키는 prop 에 숫자로 넘겨야 타입 검사를 통과한다. */
const toPropValue = (key: string): string | number =>
  /^-?\d+(\.\d+)?$/.test(key) ? Number(key) : key;

/** 같은 허용값을 쓰는 prop 끼리 묶어, 값 목록이 반복되지 않게 한다. */
function summarizeSprinkles(tokens: TokensData): {
  usage: string;
  shorthands: Record<string, string[]>;
  groups: ValueGroup[];
} {
  const groups = new Map<string, ValueGroup>();
  for (const [prop, table] of Object.entries(tokens.sprinkles.values)) {
    const values = Object.keys(table).map(toPropValue);
    const signature = values.join("|");
    const group = groups.get(signature) ?? { props: [], values };
    group.props.push(prop);
    groups.set(signature, group);
  }
  return {
    usage:
      'Pass these values as props to components with sprinkles=true, keeping the JSON type: numbers as gap={4}, strings as width="full".',
    shorthands: tokens.sprinkles.shorthands,
    groups: [...groups.values()],
  };
}

export function registerGetThemeTokens(server: McpServer): void {
  server.registerTool(
    "get_theme_tokens",
    {
      description:
        "Get design token values. Start with category 'sprinkles' to learn which values every style prop accepts; use another category to see its CSS values.",
      inputSchema: {
        category: z
          .enum(CATEGORIES)
          .describe("Token category. Defaults to 'sprinkles'.")
          .optional(),
      },
      annotations: { readOnlyHint: true },
    },
    async ({ category = "sprinkles" }) => {
      const tokens = loadTokens();
      if (category === "sprinkles") {
        return jsonResult(summarizeSprinkles(tokens));
      }
      const values = tokens[category];
      return values
        ? jsonResult(values)
        : errorResult(`Token category "${category}" is not in the metadata.`);
    },
  );
}
