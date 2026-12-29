import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { registerGetComponentDetail } from "./tools/get_component_detail.js";
import { registerGetThemeTokens } from "./tools/get_theme_tokens.js";
import { registerRefreshMcpData } from "./tools/refresh_mcp_data.js";
import { registerSearchComponents } from "./tools/search_components.js";
import { registerSuggestSprinklesMatch } from "./tools/suggest_sprinkles_match.js";

export default function createMcpServer(): McpServer {
  const server = new McpServer(
    { name: "my-design-system", version: "1.1.0" },
    {
      instructions:
        "Design system specs for UI code. Before writing a screen: call get_theme_tokens (sprinkles) once, then get_component_detail for each component you will use. Use search_components if you do not know the name.",
    },
  );

  registerGetThemeTokens(server);
  registerSearchComponents(server);
  registerGetComponentDetail(server);
  registerSuggestSprinklesMatch(server);
  registerRefreshMcpData(server);

  return server;
}
