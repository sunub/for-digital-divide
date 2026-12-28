/**
 * 디자인 시스템 MCP 서버의 오프라인 벤치마크 (모델 호출 없음, 비용 없음).
 * 서버를 실제로 띄워 도구 응답만 평가하며, 정답은 TypeScript 컴파일러와 스타일 소스다.
 *
 *   1. 정확성   서버가 "이 prop 에 이 값을 쓸 수 있다"고 말한 항목이 타입 검사를 통과하는 비율
 *   2. 충족률   frontend 의 모든 화면이 실제로 쓰는 컴포넌트·prop·값 중 응답에서 알 수 있는 비율
 *   3. 비용     화면 하나에 필요한 도구 응답의 토큰 수 (도구 정의 포함)
 *   4. 제안     suggest_sprinkles_match 가 CSS 값을 올바른 sprinkle 키로 바꾸는 비율과 잘못된 제안 수
 *   5. 오류     없는 이름을 물었을 때 isError 로 알려 주는지
 *
 * 사용법: node scripts/eval/mcp-benchmark.mjs [--server <build/index.js>] [--tokenizer <js-tiktoken 경로>] [--json <출력 파일>]
 */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { parseArgs } from "node:util";
import { loadSprinkleTruth } from "./lib/ground-truth.mjs";
import { connectMcp } from "./lib/mcp-client.mjs";
import { root, ts, typecheck } from "./lib/typecheck.mjs";

const { values: args } = parseArgs({
  options: {
    server: {
      type: "string",
      default: path.join(root, "packages/mcp/build/index.js"),
    },
    tokenizer: { type: "string" },
    json: { type: "string" },
  },
});

let countTokens = (text) => Math.ceil(text.length / 4);
const tokenizerName = args.tokenizer ? "cl100k_base" : "문자 수 / 4 (근사)";
if (args.tokenizer) {
  const encoder = createRequire(import.meta.url)(args.tokenizer).getEncoding(
    "cl100k_base",
  );
  countTokens = (text) => encoder.encode(text).length;
}

const DS_MODULE = /^@internal\/design-system\/(components|primitives)$/;
const NON_DESIGN_PROP =
  /^(on[A-Z]|aria-|data-)|^(key|ref|children|className|style|id|htmlFor|name|value|defaultValue|placeholder|href|src|alt|type|tabIndex|role|autoFocus|autoComplete|inputMode|maxLength|minLength|pattern|required|readOnly|checked|disabled|form|title)$/;
// 서버가 sprinkle 허용값을 직접 알려주지 않을 때, 에이전트가 토큰 범주를 추론한다고 가정하는 대응표
const SPACE = ["space"];
const SIZE = ["space", "layout", "size", "fontSize"];
const CATEGORY_OF = {
  ...Object.fromEntries(
    [
      "padding",
      "paddingTop",
      "paddingBottom",
      "paddingLeft",
      "paddingRight",
      "p",
      "px",
      "py",
      "margin",
      "marginTop",
      "marginBottom",
      "marginLeft",
      "marginRight",
      "m",
      "mx",
      "my",
      "gap",
      "top",
      "left",
      "right",
      "bottom",
    ].map((p) => [p, SPACE]),
  ),
  ...Object.fromEntries(
    [
      "width",
      "height",
      "maxWidth",
      "maxHeight",
      "minWidth",
      "minHeight",
      "size",
    ].map((p) => [p, SIZE]),
  ),
  color: ["color"],
  backgroundColor: ["color"],
  bg: ["color"],
  fontSize: ["fontSize"],
  fontWeight: ["fontWeight"],
  borderRadius: ["borderRadius"],
  zIndex: ["zIndex"],
};

function walk(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory()
      ? walk(path.join(dir, entry.name))
      : path.join(dir, entry.name),
  );
}

/** 화면 파일에서 디자인 시스템 사용 항목(컴포넌트, prop, 리터럴 값)을 뽑는다. */
function demandOf(file) {
  const source = ts.createSourceFile(
    file,
    readFileSync(file, "utf-8"),
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  const names = new Set();
  for (const s of source.statements) {
    if (ts.isImportDeclaration(s) && DS_MODULE.test(s.moduleSpecifier.text)) {
      const named = s.importClause?.namedBindings;
      if (named && ts.isNamedImports(named))
        for (const el of named.elements)
          if (!el.isTypeOnly) names.add(el.name.text);
    }
  }
  const items = new Map();
  const add = (item) => items.set(JSON.stringify(item), item);
  const visit = (node) => {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const component = node.tagName.getText(source);
      if (names.has(component.split(".")[0])) {
        add({ kind: "component", component });
        for (const attr of node.attributes.properties) {
          if (!ts.isJsxAttribute(attr)) continue;
          const prop = attr.name.getText(source);
          if (NON_DESIGN_PROP.test(prop)) continue;
          add({ kind: "prop", component, prop });
          const init = attr.initializer;
          const expr =
            init && ts.isJsxExpression(init) ? init.expression : init;
          if (expr && (ts.isStringLiteral(expr) || ts.isNumericLiteral(expr))) {
            add({ kind: "value", component, prop, value: expr.text });
          }
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return [...items.values()];
}

/** "a" | "b" | 3 형태의 타입 문자열에서 리터럴을 뽑는다. */
function literalsIn(type = "") {
  return type
    .split("|")
    .map((part) => part.trim())
    .filter((part) => /^("[^"]*"|-?\d+(\.\d+)?)$/.test(part));
}

const parseJson = (text) => {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
};

const mcp = await connectMcp(args.server);
try {
  // ---------- 서버 응답 수집 ----------
  const tokenTool = mcp.tools.find((t) => t.name === "get_theme_tokens");
  const hasSprinkleCategory =
    tokenTool?.inputSchema.properties?.category?.enum?.includes("sprinkles");
  const tokenResponse = await mcp.call(
    "get_theme_tokens",
    hasSprinkleCategory ? { category: "sprinkles" } : {},
  );
  const tokenData = parseJson(tokenResponse.text) ?? {};
  // prop 별 허용값을 묶음으로 알려 주는 응답은 prop → 값 목록으로 편다
  if (tokenData.groups) {
    tokenData.values = Object.fromEntries(
      tokenData.groups.flatMap((g) => g.props.map((p) => [p, g.values])),
    );
  }

  const screens = walk(path.join(root, "frontend/src"))
    .filter((f) => f.endsWith(".tsx") && !/\.(test|stories)\./.test(f))
    .map((file) => ({ file, items: demandOf(file) }))
    .filter((s) => s.items.length > 0);

  const wanted = new Set(
    screens.flatMap((s) => s.items.map((i) => i.component)),
  );
  const searchAll = parseJson((await mcp.call("search_components", {})).text);
  const listed = Array.isArray(searchAll)
    ? searchAll
    : (searchAll?.components ?? []);
  for (const entry of listed) wanted.add(entry.name);

  const details = new Map();
  for (const name of wanted) {
    const response = await mcp.call("get_component_detail", { name });
    if (!response.isError)
      details.set(name, {
        data: parseJson(response.text),
        text: response.text,
      });
  }

  if (details.size === 0) {
    throw new Error(
      "서버가 아는 컴포넌트가 없습니다. 디자인 시스템의 build:mcp 를 먼저 실행하세요.",
    );
  }

  const acceptsSprinkle = (detail, prop) =>
    detail?.sprinkles !== false && !detail?.excludedSprinkles?.includes(prop);
  /** 응답만 보고 알 수 있는 prop 의 허용값 */
  function knownValues(detail, prop) {
    const values = new Set(
      literalsIn(detail?.props?.[prop]?.type).map((l) => l.replaceAll('"', "")),
    );
    const takesSprinkles = acceptsSprinkle(detail, prop);
    if (takesSprinkles && tokenData.values) {
      const targets = tokenData.shorthands?.[prop] ?? [prop];
      for (const target of targets)
        for (const v of tokenData.values[target] ?? []) values.add(String(v));
    } else if (takesSprinkles) {
      for (const category of CATEGORY_OF[prop] ?? [])
        for (const key in tokenData[category] ?? {}) values.add(key);
    }
    return values;
  }
  const sprinkleNames = new Set(
    tokenData.values
      ? [
          ...Object.keys(tokenData.values),
          ...Object.keys(tokenData.shorthands ?? {}),
        ]
      : [
          ...(tokenData.sprinkles?.properties ?? []),
          ...(tokenData.sprinkles?.shorthands ?? []),
        ],
  );
  function covered(item) {
    const detail = details.get(item.component)?.data;
    if (!detail) return false;
    if (item.kind === "component") return true;
    if (item.kind === "prop") {
      return (
        Boolean(detail.props?.[item.prop]) ||
        (acceptsSprinkle(detail, item.prop) && sprinkleNames.has(item.prop))
      );
    }
    return knownValues(detail, item.prop).has(item.value);
  }

  // ---------- 2, 3. 충족률과 비용 ----------
  const fixedCost =
    countTokens(JSON.stringify(mcp.tools)) + countTokens(tokenResponse.text);
  const kinds = Object.fromEntries(
    ["component", "prop", "value"].map((k) => [k, { need: 0, got: 0 }]),
  );
  const missed = new Map();
  let tokenSum = 0;
  for (const screen of screens) {
    for (const item of screen.items) {
      kinds[item.kind].need += 1;
      if (covered(item)) kinds[item.kind].got += 1;
      else {
        const key = [item.component, item.prop, item.value]
          .filter(Boolean)
          .join(" ");
        missed.set(key, (missed.get(key) ?? 0) + 1);
      }
    }
    const used = new Set(screen.items.map((i) => i.component));
    tokenSum +=
      fixedCost +
      [...used].reduce(
        (sum, n) => sum + countTokens(details.get(n)?.text ?? ""),
        0,
      );
  }

  // ---------- 1. 정확성 ----------
  const exported = (name) => `${details.get(name).data.importPath}`;
  const claims = [];
  for (const [name, { data }] of details) {
    for (const [prop, info] of Object.entries(data?.props ?? {})) {
      claims.push({ name, prop, value: "undefined as never" });
      for (const literal of literalsIn(info.type))
        claims.push({ name, prop, value: literal });
    }
  }
  for (const [name, { data }] of details) {
    if (data?.sprinkles !== true) continue;
    for (const [prop, values] of Object.entries(tokenData.values ?? {})) {
      if (!acceptsSprinkle(data, prop) || data.props?.[prop]) continue;
      // 응답에 적힌 JSON 타입 그대로 검사한다: 숫자 키를 문자열로 알려 주면 오답이다
      for (const value of values)
        claims.push({ name, prop, value: JSON.stringify(value) });
    }
  }
  const probeLines = ['import type { ComponentProps } from "react";'];
  const imported = new Set();
  for (const name of details.keys()) {
    const base = name.split(".")[0];
    if (!imported.has(base))
      probeLines.push(`import { ${base} } from "${exported(name)}";`);
    imported.add(base);
  }
  const firstClaimLine = probeLines.length;
  claims.forEach((c, i) => {
    probeLines.push(
      `export const c${i}: Partial<ComponentProps<typeof ${c.name}>> = { ${JSON.stringify(c.prop)}: ${c.value} };`,
    );
  });
  const diagnostics = typecheck({ "claims.tsx": probeLines.join("\n") })[
    "claims.tsx"
  ];
  const badLines = new Set(diagnostics.map((d) => d.line));
  const brokenImports = diagnostics
    .filter((d) => d.line < firstClaimLine)
    .map((d) => probeLines[d.line]);
  const wrong = claims.filter((_, i) => badLines.has(firstClaimLine + i));

  // ---------- 4. 제안 ----------
  const truth = loadSprinkleTruth();
  const cases = [];
  for (const [prop, table] of Object.entries(truth.properties)) {
    const seen = new Set();
    for (const raw of Object.values(table)) {
      const css = String(raw);
      if (seen.has(css) || css.includes("var(")) continue;
      seen.add(css);
      cases.push({ input: { [prop]: raw }, expect: { prop, css } });
      if (seen.size === 4) break;
    }
  }
  for (const prop of [
    "padding",
    "color",
    "width",
    "borderRadius",
    "fontSize",
  ]) {
    cases.push({ input: { [prop]: "13.37px" }, expect: null });
  }
  const suggestions = [];
  for (const testCase of cases) {
    const response = await mcp.call("suggest_sprinkles_match", {
      style: testCase.input,
    });
    suggestions.push({
      ...testCase,
      result: parseJson(response.text)?.suggestions ?? {},
    });
  }
  const suggestProbe = [
    'import { baseStyles } from "@internal/design-system/style/sprinkles.css";',
  ];
  suggestions.forEach((s, i) => {
    suggestProbe.push(
      `export const s${i} = () => baseStyles(${JSON.stringify(s.result)});`,
    );
  });
  const invalidLines = new Set(
    typecheck({ "suggest.ts": suggestProbe.join("\n") })["suggest.ts"].map(
      (d) => d.line,
    ),
  );
  let resolved = 0;
  let invalid = 0;
  suggestions.forEach((s, i) => {
    const isInvalid = invalidLines.has(i + 1);
    if (isInvalid) invalid += 1;
    if (!s.expect || isInvalid) return;
    const hit = Object.entries(s.result).some(([key, value]) => {
      const targets = truth.shorthands[key] ?? [key];
      return (
        targets.includes(s.expect.prop) &&
        String(truth.properties[s.expect.prop][value]) === s.expect.css
      );
    });
    if (hit) resolved += 1;
  });

  // ---------- 5. 오류 처리 ----------
  const errorCases = ["NoSuchComponent", "constructor", "__proto__", ""];
  let handled = 0;
  for (const name of errorCases) {
    const response = await mcp.call("get_component_detail", { name });
    if (response.isError && !response.protocolError) handled += 1;
  }

  const total = Object.values(kinds).reduce(
    (a, k) => ({ need: a.need + k.need, got: a.got + k.got }),
    { need: 0, got: 0 },
  );
  const resolvable = cases.filter((c) => c.expect).length;
  const report = {
    server: path.relative(root, args.server),
    tokenizer: tokenizerName,
    accuracy: {
      claims: claims.length,
      valid: claims.length - wrong.length,
      wrong: wrong.map((w) => `${w.name}.${w.prop} = ${w.value}`),
      brokenImports,
    },
    coverage: {
      screens: screens.length,
      ...kinds,
      total,
      topMissed: [...missed].sort((a, b) => b[1] - a[1]).slice(0, 15),
    },
    cost: {
      toolDefinitionsAndTokens: fixedCost,
      averagePerScreen: Math.round(tokenSum / screens.length),
    },
    suggest: { cases: cases.length, resolvable, resolved, invalid },
    errors: { cases: errorCases.length, handled },
  };

  const rate = (a, b) =>
    `${a}/${b} (${b ? ((a / b) * 100).toFixed(1) : "0.0"}%)`;
  console.log(`서버: ${report.server} | 토큰: ${tokenizerName}`);
  console.log(
    `1. 정확성   유효한 주장 ${rate(report.accuracy.valid, claims.length)}, 깨진 import ${brokenImports.length}`,
  );
  console.log(
    `2. 충족률   화면 ${screens.length}개 | 전체 ${rate(total.got, total.need)}`,
  );
  for (const [k, v] of Object.entries(kinds))
    console.log(`            ${k.padEnd(9)} ${rate(v.got, v.need)}`);
  console.log(
    `3. 비용     화면당 평균 ${report.cost.averagePerScreen} 토큰 (공통 ${fixedCost})`,
  );
  console.log(
    `4. 제안     올바른 변환 ${rate(resolved, resolvable)}, 타입 검사에 실패하는 제안 ${invalid}/${cases.length}`,
  );
  console.log(`5. 오류     올바른 isError ${handled}/${errorCases.length}`);
  if (args.json)
    writeFileSync(args.json, `${JSON.stringify(report, null, 2)}\n`);
} finally {
  mcp.close();
}
