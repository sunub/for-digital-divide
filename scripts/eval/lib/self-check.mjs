/** 판정기가 틀린 코드를 실제로 거르는지 확인한다. any 로 풀리면 모든 값이 통과해 벤치마크가 무의미해진다. */
import assert from "node:assert/strict";
import { typecheck } from "./typecheck.mjs";

const probe = [
  'import type { ComponentProps } from "react";',
  'import { Flex } from "@internal/design-system/primitives";',
  'import { Text } from "@internal/design-system/components";',
  'import { baseStyles } from "@internal/design-system/style/sprinkles.css";',
  'export const ok: Partial<ComponentProps<typeof Flex>> = { direction: "column", gap: 4 };',
  'export const badValue: Partial<ComponentProps<typeof Flex>> = { direction: "diagonal" };',
  "export const badProp: Partial<ComponentProps<typeof Flex>> = { nope: undefined as never };",
  'export const badVariant: Partial<ComponentProps<typeof Text>> = { variant: "nope" };',
  "export const okStyle = () => baseStyles({ p: 2 });",
  'export const badStyle = () => baseStyles({ p: "2" });',
].join("\n");

const lines = typecheck({ "self.tsx": probe })["self.tsx"].map((d) => d.line);
assert.deepEqual(
  [...new Set(lines)].sort(),
  [5, 6, 7, 9],
  "판정기가 기대한 줄만 거부해야 한다",
);
console.log("판정기 자체 검사 통과");
