/** sprinkles.css.ts 와 theme.css.ts 를 그대로 실행해 "prop → 키 → CSS 값" 정답표를 만든다. */
import { readFileSync } from "node:fs";
import path from "node:path";
import { root, ts } from "./typecheck.mjs";

const SRC = path.join(root, "packages/design-system/src");

function evaluate(file, imports) {
  const { outputText } = ts.transpileModule(
    readFileSync(path.join(SRC, file), "utf-8"),
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    },
  );
  const module = { exports: {} };
  new Function("require", "module", "exports", outputText)(
    (name) => imports[name] ?? {},
    module,
    module.exports,
  );
  return module.exports;
}

export function loadSprinkleTruth() {
  const vanilla = {
    createGlobalTheme: (_selector, tokens) => tokens,
    createGlobalThemeContract: (tokens) => tokens,
    createThemeContract: (tokens) => tokens,
    createTheme: (...args) => ["theme", args.at(-1)],
    assignVars: () => ({}),
    globalStyle: () => {},
    style: () => "class",
  };
  const theme = evaluate("tokens/theme.css.ts", {
    "@vanilla-extract/css": vanilla,
  });
  let definition;
  evaluate("styles/sprinkles.css.ts", {
    "@vanilla-extract/sprinkles": {
      defineProperties: (config) => {
        definition = config;
        return config;
      },
      createSprinkles: () => Object.assign(() => "", { properties: new Set() }),
    },
    "../tokens/theme.css": theme,
    "./layers.css": { utilitiesLayer: "utilities" },
  });
  const properties = Object.fromEntries(
    Object.entries(definition.properties).map(([prop, values]) => [
      prop,
      Array.isArray(values)
        ? Object.fromEntries(values.map((v) => [v, v]))
        : values,
    ]),
  );
  return { properties, shorthands: definition.shorthands };
}
