import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { SprinkleDefinition } from "@internal/design-system-linter";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const designSystemRoot = path.resolve(__dirname, "../../design-system");
const tokensPath = path.join(designSystemRoot, "dist/mcp-tokens.json");
const componentsPath = path.join(designSystemRoot, "dist/mcp-components.json");

export interface TokensData {
  sprinkles: SprinkleDefinition;
  [category: string]: unknown;
}

export interface ComponentPropInfo {
  type: string;
  description: string;
  required?: boolean;
  defaultValue?: string | number | boolean;
}

export interface ComponentInfo {
  name: string;
  description: string;
  importPath: string;
  props: Record<string, ComponentPropInfo>;
  sprinkles: boolean;
  excludedSprinkles?: string[];
  nativeProps: boolean;
  examples: Array<{ scenario: string; code: string }>;
}

export type ComponentsData = Record<string, ComponentInfo>;

function readMetadata<T>(filePath: string): T {
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf-8")) as T;
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(
      `Cannot read design system metadata at ${filePath}. Run refresh_mcp_data or "pnpm build:mcp" in packages/design-system. (${reason})`,
    );
  }
}

/** 매 호출마다 다시 읽어 최신 메타데이터를 쓴다. 파일이 없으면 던지고, SDK 가 isError 응답으로 바꾼다. */
export function loadTokens(): TokensData {
  return readMetadata<TokensData>(tokensPath);
}

export function loadComponents(): ComponentsData {
  return readMetadata<ComponentsData>(componentsPath);
}

export { designSystemRoot };
