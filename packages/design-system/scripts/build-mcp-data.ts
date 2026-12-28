import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import {
  type ComponentApi,
  extractComponentApis,
} from "./mcp/component-props.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Project root is 2 levels up from packages/design-system/scripts
const pkgDir = path.resolve(__dirname, "..");
const srcDir = path.join(pkgDir, "src");
const distDir = path.join(pkgDir, "dist");

// Ensure dist directory exists
if (!fs.existsSync(distDir)) {
  fs.mkdirSync(distDir, { recursive: true });
}

// Helper to unwrap satisfies, as, and parenthesis
function unwrapAsAndSatisfies(node: ts.Node): ts.Node {
  let current = node;
  while (
    ts.isAsExpression(current) ||
    ts.isSatisfiesExpression(current) ||
    ts.isParenthesizedExpression(current)
  ) {
    current = current.expression;
  }
  return current;
}

// AST Evaluation Helpers
function evaluateNode(
  node: ts.Node,
  localDecls: Map<string, unknown>,
): unknown {
  const unwrapped = unwrapAsAndSatisfies(node);

  if (
    ts.isStringLiteral(unwrapped) ||
    ts.isNoSubstitutionTemplateLiteral(unwrapped)
  ) {
    return unwrapped.text;
  }
  if (ts.isNumericLiteral(unwrapped)) {
    return Number(unwrapped.text);
  }
  if (unwrapped.kind === ts.SyntaxKind.TrueKeyword) {
    return true;
  }
  if (unwrapped.kind === ts.SyntaxKind.FalseKeyword) {
    return false;
  }
  if (unwrapped.kind === ts.SyntaxKind.NullKeyword) {
    return null;
  }
  if (ts.isPrefixUnaryExpression(unwrapped)) {
    const operand = evaluateNode(unwrapped.operand, localDecls);
    if (unwrapped.operator === ts.SyntaxKind.MinusToken) {
      if (typeof operand === "number") {
        return -operand;
      }
      return -Number(operand);
    }
    return operand;
  }
  if (ts.isIdentifier(unwrapped)) {
    const name = unwrapped.text;
    if (localDecls.has(name)) {
      return localDecls.get(name);
    }
    return name;
  }
  if (ts.isPropertyAccessExpression(unwrapped)) {
    const expression = evaluateNode(unwrapped.expression, localDecls);
    const name = unwrapped.name.text;
    if (expression && typeof expression === "object" && name in expression) {
      return (expression as Record<string, unknown>)[name];
    }
    return `${expression}.${name}`;
  }
  if (ts.isObjectLiteralExpression(unwrapped)) {
    const obj: Record<string, unknown> = {};
    for (const prop of unwrapped.properties) {
      if (ts.isSpreadAssignment(prop)) {
        const spread = evaluateNode(prop.expression, localDecls);
        if (spread && typeof spread === "object") Object.assign(obj, spread);
      } else if (ts.isPropertyAssignment(prop)) {
        const keyName =
          ts.isIdentifier(prop.name) || ts.isStringLiteral(prop.name)
            ? prop.name.text
            : prop.name.getText();
        obj[keyName] = evaluateNode(prop.initializer, localDecls);
      } else if (ts.isShorthandPropertyAssignment(prop)) {
        const keyName = prop.name.text;
        if (localDecls.has(keyName)) {
          obj[keyName] = localDecls.get(keyName);
        } else {
          obj[keyName] = keyName;
        }
      }
    }
    return obj;
  }
  if (ts.isArrayLiteralExpression(unwrapped)) {
    return unwrapped.elements.map((el) => evaluateNode(el, localDecls));
  }
  return null;
}

// Extract tokens from theme.css.ts
function parseThemeTokens(filePath: string): unknown {
  const code = fs.readFileSync(filePath, "utf-8");
  const sourceFile = ts.createSourceFile(
    filePath,
    code,
    ts.ScriptTarget.Latest,
    true,
  );
  const localDecls = new Map<string, unknown>();
  let varsResult: unknown = null;

  function visit(node: ts.Node) {
    if (ts.isVariableDeclaration(node) && node.initializer) {
      const name = node.name.getText();
      let val: unknown = null;
      const unwrappedInitializer = unwrapAsAndSatisfies(node.initializer);

      if (ts.isCallExpression(unwrappedInitializer)) {
        const args = unwrappedInitializer.arguments;
        if (args.length >= 2) {
          val = evaluateNode(args[1], localDecls);
        } else if (args.length === 1) {
          val = evaluateNode(args[0], localDecls);
        }
      } else {
        val = evaluateNode(unwrappedInitializer, localDecls);
      }

      if (val !== null) {
        localDecls.set(name, val);
        if (name === "vars") {
          varsResult = val;
        }
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(sourceFile);
  return varsResult;
}

interface SprinklesResult {
  shorthands?: Record<string, string[]>;
  properties?: Record<string, unknown>;
}

/** prop 별 "키 → CSS 값" 표. 배열로 정의한 prop 은 키와 값이 같다. */
function toValueTables(
  properties: Record<string, unknown>,
): Record<string, Record<string, unknown>> {
  return Object.fromEntries(
    Object.entries(properties).map(([prop, values]) => [
      prop,
      Array.isArray(values)
        ? Object.fromEntries(values.map((v: unknown) => [String(v), v]))
        : (values as Record<string, unknown>),
    ]),
  );
}

// Extract sprinkles from sprinkles.css.ts
function parseSprinkles(
  filePath: string,
  themeVars: unknown,
): SprinklesResult | null {
  const code = fs.readFileSync(filePath, "utf-8");
  const sourceFile = ts.createSourceFile(
    filePath,
    code,
    ts.ScriptTarget.Latest,
    true,
  );
  const localDecls = new Map<string, unknown>([["vars", themeVars]]);
  let sprinklesResult: SprinklesResult | null = null;

  function visit(node: ts.Node) {
    if (ts.isVariableDeclaration(node) && node.initializer) {
      const name = node.name.getText();
      let val: unknown = null;
      const unwrappedInitializer = unwrapAsAndSatisfies(node.initializer);

      if (
        ts.isCallExpression(unwrappedInitializer) &&
        unwrappedInitializer.arguments.length > 0
      ) {
        val = evaluateNode(unwrappedInitializer.arguments[0], localDecls);
      } else {
        val = evaluateNode(unwrappedInitializer, localDecls);
      }

      if (val !== null) {
        localDecls.set(name, val);
        if (name === "baseStyleProperties") {
          sprinklesResult = val as SprinklesResult;
        }
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(sourceFile);
  return sprinklesResult;
}

function getObjectPropertyValue(
  objNode: ts.ObjectLiteralExpression,
  propPath: string[],
): ts.Node | null {
  let current: ts.Node = objNode;
  for (const key of propPath) {
    if (!ts.isObjectLiteralExpression(current)) return null;
    let found: ts.Node | null = null;
    for (const prop of current.properties) {
      if (ts.isPropertyAssignment(prop)) {
        const propName =
          ts.isIdentifier(prop.name) || ts.isStringLiteral(prop.name)
            ? prop.name.text
            : prop.name.getText();
        if (propName === key) {
          found = prop.initializer;
          break;
        }
      }
    }
    if (!found) return null;
    current = unwrapAsAndSatisfies(found);
  }
  return current;
}

function isExported(node: ts.VariableDeclaration): boolean {
  const variableStatement = node.parent?.parent;
  if (variableStatement && ts.isVariableStatement(variableStatement)) {
    const modifiers = ts.canHaveModifiers(variableStatement)
      ? ts.getModifiers(variableStatement)
      : undefined;
    if (modifiers) {
      return modifiers.some((m) => m.kind === ts.SyntaxKind.ExportKeyword);
    }
  }
  return false;
}

function cleanUpJsx(text: string): string {
  let result = text.trim();
  if (result.startsWith("(") && result.endsWith(")")) {
    result = result.slice(1, -1).trim();
  }
  if (result.startsWith("{") && result.endsWith("}")) {
    const match = result.match(/return\s+\(?([\s\S]+?)\)?\s*;?\s*}$/);
    if (match) {
      return match[1].trim();
    }
  }
  return result;
}

interface StorybookProp {
  type: string;
  description: string;
  defaultValue: string;
}

interface StorybookExample {
  scenario: string;
  code: string;
}

interface StorybookData {
  name: string;
  description: string;
  props: Record<string, StorybookProp>;
  examples: StorybookExample[];
}

type ComponentMetadata = ComponentApi & {
  description: string;
  examples: StorybookExample[];
};

// 스토리가 상대 경로로 가져온 상수(argTypes 의 options 목록 등)를 읽어 온다.
function collectImportedDecls(
  sourceFile: ts.SourceFile,
  filePath: string,
): Map<string, unknown> {
  const imported = new Map<string, unknown>();

  for (const statement of sourceFile.statements) {
    if (
      !ts.isImportDeclaration(statement) ||
      !ts.isStringLiteral(statement.moduleSpecifier) ||
      !statement.moduleSpecifier.text.startsWith(".")
    ) {
      continue;
    }
    const namedBindings = statement.importClause?.namedBindings;
    if (!namedBindings || !ts.isNamedImports(namedBindings)) continue;

    const modulePath = path.resolve(
      path.dirname(filePath),
      `${statement.moduleSpecifier.text}.ts`,
    );
    if (!fs.existsSync(modulePath)) continue;

    const moduleSource = ts.createSourceFile(
      modulePath,
      fs.readFileSync(modulePath, "utf-8"),
      ts.ScriptTarget.Latest,
      true,
    );
    const moduleDecls = new Map<string, unknown>();
    for (const moduleStatement of moduleSource.statements) {
      if (!ts.isVariableStatement(moduleStatement)) continue;
      for (const declaration of moduleStatement.declarationList.declarations) {
        if (!declaration.initializer) continue;
        const value = evaluateNode(declaration.initializer, moduleDecls);
        if (value !== null) {
          moduleDecls.set(declaration.name.getText(moduleSource), value);
        }
      }
    }

    for (const element of namedBindings.elements) {
      const exportedName = (element.propertyName ?? element.name).text;
      if (moduleDecls.has(exportedName)) {
        imported.set(element.name.text, moduleDecls.get(exportedName));
      }
    }
  }
  return imported;
}

// Parse Storybook stories file
function parseStorybook(filePath: string): StorybookData {
  const code = fs.readFileSync(filePath, "utf-8");
  const sourceFile = ts.createSourceFile(
    filePath,
    code,
    ts.ScriptTarget.Latest,
    true,
  );

  let componentName = "";
  let description = "";
  const props: Record<string, StorybookProp> = {};
  const examples: StorybookExample[] = [];

  const localDecls = collectImportedDecls(sourceFile, filePath);
  // Pre-populate local variables (e.g. variantOptions)
  function visitLocalDecls(node: ts.Node) {
    if (
      ts.isVariableDeclaration(node) &&
      node.initializer &&
      node.name.getText() !== "meta"
    ) {
      const name = node.name.getText();
      const val = evaluateNode(node.initializer, localDecls);
      if (val !== null) {
        localDecls.set(name, val);
      }
    }
    ts.forEachChild(node, visitLocalDecls);
  }
  visitLocalDecls(sourceFile);

  // Find meta object and component name
  function visitMeta(node: ts.Node) {
    if (
      ts.isVariableDeclaration(node) &&
      node.name.getText() === "meta" &&
      node.initializer
    ) {
      const unwrapped = unwrapAsAndSatisfies(node.initializer);
      if (ts.isObjectLiteralExpression(unwrapped)) {
        const metaNode = unwrapped;

        // Component name
        const compNode = getObjectPropertyValue(metaNode, ["component"]);
        if (compNode) {
          componentName = compNode.getText();
        } else {
          componentName = path.basename(filePath, ".stories.tsx");
        }

        // Description
        const descNode = getObjectPropertyValue(metaNode, [
          "parameters",
          "docs",
          "description",
          "component",
        ]);
        if (descNode) {
          description = (evaluateNode(descNode, localDecls) as string) || "";
        }

        // argTypes
        const argTypesNode = getObjectPropertyValue(metaNode, ["argTypes"]);
        if (argTypesNode && ts.isObjectLiteralExpression(argTypesNode)) {
          for (const prop of argTypesNode.properties) {
            if (ts.isPropertyAssignment(prop)) {
              const propName =
                ts.isIdentifier(prop.name) || ts.isStringLiteral(prop.name)
                  ? prop.name.text
                  : prop.name.getText();
              const propConfig = (evaluateNode(prop.initializer, localDecls) ||
                {}) as Record<string, unknown>;

              const options = propConfig.options;
              const hasOptions = Array.isArray(options);

              props[propName] = {
                type: hasOptions
                  ? (options as unknown[])
                      .map((o: unknown) =>
                        typeof o === "string" ? `"${o}"` : String(o),
                      )
                      .join(" | ")
                  : propConfig.control === "boolean"
                    ? "boolean"
                    : "any",
                description: (propConfig.description as string) || "",
                defaultValue: "",
              };
            }
          }
        }

        // default args
        const argsNode = getObjectPropertyValue(metaNode, ["args"]);
        if (argsNode && ts.isObjectLiteralExpression(argsNode)) {
          const defaultArgs = (evaluateNode(argsNode, localDecls) ||
            {}) as Record<string, unknown>;
          for (const key in defaultArgs) {
            if (props[key]) {
              props[key].defaultValue = String(defaultArgs[key]);
            } else {
              props[key] = {
                type: typeof defaultArgs[key],
                description: "",
                defaultValue: String(defaultArgs[key]),
              };
            }
          }
        }
      }
    }
    ts.forEachChild(node, visitMeta);
  }
  visitMeta(sourceFile);

  if (!componentName) {
    componentName = path.basename(filePath, ".stories.tsx");
  }

  // Find stories
  function visitStories(node: ts.Node) {
    if (ts.isVariableDeclaration(node) && isExported(node)) {
      const name = node.name.getText();
      if (name !== "meta" && node.initializer) {
        const unwrapped = unwrapAsAndSatisfies(node.initializer);
        if (ts.isObjectLiteralExpression(unwrapped)) {
          const renderNode = getObjectPropertyValue(unwrapped, ["render"]);
          const argsNode = getObjectPropertyValue(unwrapped, ["args"]);
          let exampleCode = "";

          if (renderNode) {
            const unwrappedRender = unwrapAsAndSatisfies(renderNode);
            if (ts.isArrowFunction(unwrappedRender)) {
              exampleCode = cleanUpJsx(
                unwrappedRender.body.getText(sourceFile),
              );
            } else if (ts.isFunctionExpression(unwrappedRender)) {
              exampleCode = cleanUpJsx(
                unwrappedRender.body.getText(sourceFile),
              );
            }
          } else if (argsNode) {
            const storyArgs = (evaluateNode(argsNode, localDecls) ||
              {}) as Record<string, unknown>;
            const attributes = Object.entries(storyArgs)
              .map(([k, v]) => {
                if (k === "children") return "";
                if (typeof v === "string") return `${k}="${v}"`;
                return `${k}={${JSON.stringify(v)}}`;
              })
              .filter(Boolean)
              .join(" ");
            const children = (storyArgs.children as string) || "";
            exampleCode = `<${componentName}${attributes ? ` ${attributes}` : ""}>${children}</${componentName}>`;
          }

          // <StoryDoc> 으로 렌더하는 문서 화면용 스토리는 사용 예시가 아니므로 제외한다.
          const isDocPage = /^<StoryDoc\b/.test(exampleCode);

          // {...args} 는 스토리 밖에서는 의미가 없는 코드다
          const needsStoryArgs = exampleCode.includes("{...args}");

          if (exampleCode && !isDocPage && !needsStoryArgs) {
            examples.push({
              scenario: name,
              code: exampleCode,
            });
          }
        }
      }
    }
    ts.forEachChild(node, visitStories);
  }
  visitStories(sourceFile);

  return {
    name: componentName,
    description,
    props,
    examples,
  };
}

// Main Build function
function main() {
  console.log("Starting MCP data generation...");

  // 1. Parse tokens
  const themeFile = path.join(srcDir, "tokens", "theme.css.ts");
  console.log(`Parsing theme tokens from ${themeFile}...`);
  const tokens = parseThemeTokens(themeFile);

  // 2. Parse sprinkles
  const sprinklesFile = path.join(srcDir, "styles", "sprinkles.css.ts");
  console.log(`Parsing sprinkles config from ${sprinklesFile}...`);
  const sprinkles = parseSprinkles(sprinklesFile, tokens);
  if (!sprinkles?.properties) {
    throw new Error(`No sprinkle properties found in ${sprinklesFile}`);
  }
  const values = toValueTables(sprinkles.properties);
  const shorthands = sprinkles.shorthands ?? {};

  const mcpTokens = {
    ...(tokens as Record<string, unknown>),
    sprinkles: { shorthands, values },
  };

  const tokensOut = path.join(distDir, "mcp-tokens.json");
  fs.writeFileSync(tokensOut, JSON.stringify(mcpTokens, null, 2));
  console.log(`Successfully generated tokens metadata at ${tokensOut}`);

  // 3. Component APIs from TypeScript types, descriptions and examples from stories
  // 디렉터리 이름이 곧 package.json exports 의 하위 경로다.
  const storyRoots = ["components", "primitives"] as const;
  const sprinkleNames = new Set([
    ...Object.keys(values),
    ...Object.keys(shorthands),
  ]);
  const apis = extractComponentApis(pkgDir, storyRoots, sprinkleNames);

  const stories: StorybookData[] = [];
  function scanStories(dir: string): void {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        scanStories(fullPath);
      } else if (entry.name.endsWith(".stories.tsx")) {
        console.log(`Parsing story: ${entry.name}...`);
        stories.push(parseStorybook(fullPath));
      }
    }
  }
  for (const root of storyRoots) scanStories(path.join(srcDir, root));

  const mcpComponents: Record<string, ComponentMetadata> = {};
  for (const [name, api] of Object.entries(apis)) {
    const story = stories.find((s) => s.name === name);
    for (const [propName, info] of Object.entries(api.props)) {
      info.description ||= story?.props[propName]?.description ?? "";
    }
    mcpComponents[name] = {
      ...api,
      description: story?.description ?? "",
      examples: story?.examples ?? [],
    };
  }

  const compsOut = path.join(distDir, "mcp-components.json");
  fs.writeFileSync(compsOut, JSON.stringify(mcpComponents, null, 2));
  console.log(`Successfully generated components metadata at ${compsOut}`);
  console.log("MCP data generation completed successfully!");
}

try {
  main();
} catch (error) {
  console.error("MCP data generation failed:", error);
  process.exitCode = 1;
}
