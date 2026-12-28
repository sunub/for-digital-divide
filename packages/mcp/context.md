# Design System MCP Context

## 1. Role and Purpose
- This package implements a Model Context Protocol (MCP) server for the `design-system` package. It provides AI agents with read access, search utilities, and styling suggestions based on the compiled tokens and React components.
- The MCP server uses `@modelcontextprotocol/sdk` and dynamically loads metadata (`mcp-tokens.json`, `mcp-components.json`) from the design system's `dist/` directory.

## 2. Core Sub-domains
- [src/tools](file:///Users/sunub/workspace/for-digital-divide/packages/mcp/src/tools): One file per tool. Each exports a `register*(server)` function.
  - `get_theme_tokens`: Without a category, returns sprinkle shorthands and the values each style prop accepts (numbers stay numbers). Other categories return CSS values.
  - `search_components`: Finds components and primitives, name matches first.
  - `get_component_detail`: Props with types, defaults and required flags, import path, examples. `sprinkles` / `excludedSprinkles` say which style props apply. A compound name such as `Tooltip` returns its members.
  - `suggest_sprinkles_match`: Converts CSS declarations to valid sprinkle props; the rest is returned as `unmatched`.
  - `refresh_mcp_data`: Rebuilds the metadata (`pnpm build:mcp`).

## 3. Shared Assets & Helpers
- `src/data.ts`: `loadTokens()`, `loadComponents()` read the JSON on every call and throw when it is missing, which the SDK turns into an `isError` response. Types: `TokensData`, `ComponentInfo`, `ComponentPropInfo`, `ComponentsData`.
- `src/response.ts`: `jsonResult(value)` (compact JSON), `errorResult(message)`.
- `@internal/design-system-linter`: `auditStyles(style, sprinkles)` returns `{ suggestions, unmatched, explanations }`.

## 4. Verification
- `pnpm test` (here): builds and runs `test/server.test.ts` against the real server.
- `node scripts/eval/mcp-benchmark.mjs` (repo root): accuracy, coverage, token cost; no model calls.
- `node scripts/eval/mcp-agent-eval.mjs`: compares agent output across conditions; calls a model.

## 5. Directory Structure (Max Depth 3)
```
packages/mcp/
├── package.json
├── tsconfig.json
├── test/
│   └── server.test.ts
└── src/
    ├── data.ts
    ├── index.ts
    ├── response.ts
    ├── server.ts
    └── tools/
        ├── get_component_detail.ts
        ├── get_theme_tokens.ts
        ├── refresh_mcp_data.ts
        ├── search_components.ts
        └── suggest_sprinkles_match.ts
```
