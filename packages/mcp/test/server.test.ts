import path from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const dirname = path.dirname(fileURLToPath(import.meta.url));
const client = new Client({ name: "server-test", version: "1.0.0" });

interface ToolReply {
  isError: boolean;
  text: string;
}

async function call(
  name: string,
  args: Record<string, unknown> = {},
): Promise<ToolReply> {
  const result = await client.callTool({ name, arguments: args });
  const content = result.content as Array<{ text: string }>;
  return { isError: Boolean(result.isError), text: content[0].text };
}

const json = async (name: string, args?: Record<string, unknown>) =>
  JSON.parse((await call(name, args)).text);

beforeAll(async () => {
  await client.connect(
    new StdioClientTransport({
      command: "node",
      args: [path.join(dirname, "../build/index.js")],
    }),
  );
});

afterAll(async () => {
  await client.close();
});

describe("design system MCP server", () => {
  it("모든 도구와 인자에 설명이 있다", async () => {
    const { tools } = await client.listTools();
    expect(tools).toHaveLength(5);
    for (const tool of tools) {
      expect(tool.description, tool.name).toBeTruthy();
      for (const property of Object.values(tool.inputSchema.properties ?? {})) {
        expect(property, tool.name).toHaveProperty("description");
      }
    }
  });

  it("sprinkle prop 의 허용값과 shorthand 를 알려 준다", async () => {
    const data = await json("get_theme_tokens");
    const group = data.groups.find((g: { props: string[] }) =>
      g.props.includes("padding"),
    );
    expect(group.values).toContain(4);
    expect(group.values).not.toContain("4");
    expect(data.shorthands.px).toEqual(["paddingLeft", "paddingRight"]);
  });

  it("spread 로 합친 색상 토큰도 포함한다", async () => {
    const colors = await json("get_theme_tokens", { category: "color" });
    expect(colors).toHaveProperty("purple500");
    expect(colors).toHaveProperty("device");
  });

  it("스토리 인자가 아니라 소스의 타입과 기본값을 알려 준다", async () => {
    const text = await json("get_component_detail", { name: "Text" });
    expect(text.props.variant.defaultValue).toBe("default");
    expect(text.props.variant.type).toContain('"bodyStrong"');
    expect(text.props.as.defaultValue).toBe("p");
    const box = await json("get_component_detail", { name: "Box" });
    expect(box.props.display).toBeUndefined();
    expect(box.sprinkles).toBe(true);
    const surface = await json("get_component_detail", { name: "Surface" });
    expect(surface.excludedSprinkles).toContain("backgroundColor");
    const button = await json("get_component_detail", { name: "Button" });
    expect(button.sprinkles).toBe(false);
  });

  it("복합 컴포넌트는 묶음 이름으로도 조회한다", async () => {
    const tooltip = await json("get_component_detail", { name: "Tooltip" });
    expect(tooltip.members.map((m: { name: string }) => m.name)).toContain(
      "Tooltip.Trigger",
    );
  });

  it.each([
    "NoSuchComponent",
    "constructor",
    "__proto__",
    "",
  ])("없는 이름 %j 은 오류 응답을 준다", async (name) => {
    const reply = await call("get_component_detail", { name });
    expect(reply.isError).toBe(true);
    expect(reply.text).toContain("not found");
  });

  it("이름이 일치하는 검색 결과를 먼저 둔다", async () => {
    const results = await json("search_components", { query: "button" });
    expect(results[0].name).toBe("Button");
  });

  it("CSS 값을 타입에 맞는 sprinkle 키로 바꾼다", async () => {
    const result = await json("suggest_sprinkles_match", {
      style: {
        padding: "12px",
        marginTop: "auto",
        fontSize: "13.37px",
        cursor: "pointer",
      },
    });
    expect(result.suggestions).toEqual({ p: 3, marginTop: "auto" });
    expect(result.unmatched).toEqual({
      fontSize: "13.37px",
      cursor: "pointer",
    });
  });

  it("다른 값을 shorthand 로 합치며 잃지 않는다", async () => {
    const result = await json("suggest_sprinkles_match", {
      style: { py: "4px", paddingLeft: "0px", paddingRight: "8px" },
    });
    expect(result.suggestions).toEqual({
      py: 1,
      paddingLeft: 0,
      paddingRight: 2,
    });
  });
});
