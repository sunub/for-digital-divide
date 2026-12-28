import path from "node:path";
import ts from "typescript";

export interface PropInfo {
  type: string;
  description: string;
  required?: boolean;
  defaultValue?: string | number | boolean;
}

export interface ComponentApi {
  name: string;
  importPath: string;
  props: Record<string, PropInfo>;
  /** Box 계열처럼 sprinkle prop(get_theme_tokens category=sprinkles)을 받는지 */
  sprinkles: boolean;
  /** sprinkles 를 받지만 이 컴포넌트에서는 쓸 수 없는 prop */
  excludedSprinkles?: string[];
  /** 감싸는 HTML 요소나 라이브러리의 prop 도 함께 받는지 */
  nativeProps: boolean;
}

const MAX_LITERALS = 80;

function createProgram(pkgDir: string, entries: string[]): ts.Program {
  const configPath = path.join(pkgDir, "tsconfig.json");
  const config = ts.readConfigFile(configPath, ts.sys.readFile);
  if (config.error) {
    throw new Error(
      ts.flattenDiagnosticMessageText(config.error.messageText, " "),
    );
  }
  const { options } = ts.parseJsonConfigFileContent(
    config.config,
    ts.sys,
    pkgDir,
  );
  return ts.createProgram(entries, { ...options, noEmit: true });
}

function formatType(checker: ts.TypeChecker, type: ts.Type): string {
  const nonNull = checker.getNonNullableType(type);
  const parts = nonNull.isUnion() ? nonNull.types : [nonNull];
  const isLiteral = (t: ts.Type): boolean =>
    t.isStringLiteral() ||
    t.isNumberLiteral() ||
    Boolean(t.flags & ts.TypeFlags.BooleanLiteral);

  if (parts.every((t) => Boolean(t.flags & ts.TypeFlags.BooleanLiteral))) {
    return "boolean";
  }
  if (parts.length <= MAX_LITERALS && parts.every(isLiteral)) {
    return parts
      .map((t) =>
        checker.typeToString(t, undefined, ts.TypeFormatFlags.NoTruncation),
      )
      .join(" | ");
  }
  const text = checker.typeToString(nonNull);
  // 펼쳐진 ReactNode 유니언과 제네릭 element 타입은 이름만 알려 주면 충분하다
  if (text.startsWith("string | number | bigint | boolean |")) {
    return "ReactNode";
  }
  if (type.isTypeParameter()) return "ElementType";
  return text;
}

function literalValue(
  node: ts.Expression,
): string | number | boolean | undefined {
  if (ts.isStringLiteral(node)) return node.text;
  if (ts.isNumericLiteral(node)) return Number(node.text);
  if (node.kind === ts.SyntaxKind.TrueKeyword) return true;
  if (node.kind === ts.SyntaxKind.FalseKeyword) return false;
  return undefined;
}

/** 구조 분해 기본값과 `props.x ?? "값"` 형태에서 기본값을 읽는다. */
function collectDefaults(
  declaration: ts.Node,
): Map<string, string | number | boolean> {
  const defaults = new Map<string, string | number | boolean>();
  const visit = (node: ts.Node): void => {
    if (ts.isBindingElement(node) && node.initializer) {
      const key = (node.propertyName ?? node.name).getText();
      const value = literalValue(node.initializer);
      if (value !== undefined) defaults.set(key, value);
    }
    if (
      ts.isBinaryExpression(node) &&
      node.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken &&
      ts.isPropertyAccessExpression(node.left) &&
      node.left.expression.getText() === "props"
    ) {
      const value = literalValue(node.right);
      if (value !== undefined) defaults.set(node.left.name.text, value);
    }
    ts.forEachChild(node, visit);
  };
  visit(declaration);
  return defaults;
}

/** memo(Inner) 처럼 감싼 컴포넌트는 안쪽 함수에서 기본값을 읽어야 한다. */
function findImplementation(
  checker: ts.TypeChecker,
  symbol: ts.Symbol,
  signature: ts.Signature,
): ts.Node | undefined {
  let found: ts.Node | undefined = signature.declaration;
  const declaration = symbol.valueDeclaration;
  if (
    declaration &&
    ts.isVariableDeclaration(declaration) &&
    declaration.initializer
  ) {
    const visit = (node: ts.Node): void => {
      if (ts.isIdentifier(node)) {
        const target = checker.getSymbolAtLocation(node)?.valueDeclaration;
        if (target && ts.isFunctionDeclaration(target)) found = target;
      }
      ts.forEachChild(node, visit);
    };
    visit(declaration.initializer);
  }
  return found;
}

function describeComponent(
  checker: ts.TypeChecker,
  name: string,
  importPath: string,
  symbol: ts.Symbol,
  type: ts.Type,
  sourceDir: string,
  sprinkleNames: ReadonlySet<string>,
): ComponentApi | null {
  const signature = type.getCallSignatures()[0];
  if (!signature) return null;

  const api: ComponentApi = {
    name,
    importPath,
    props: {},
    sprinkles: false,
    nativeProps: false,
  };
  const parameter = signature.getParameters()[0];
  if (!parameter) return api;

  const location = signature.declaration ?? symbol.valueDeclaration;
  if (!location) return api;
  const propsType = checker.getTypeOfSymbolAtLocation(parameter, location);
  const implementation = findImplementation(checker, symbol, signature);
  const defaults = implementation
    ? collectDefaults(implementation)
    : new Map<string, string | number | boolean>();

  const variants = propsType.isUnion() ? propsType.types : [propsType];
  const properties = new Map<string, ts.Symbol[]>();
  for (const variant of variants) {
    for (const property of checker.getPropertiesOfType(variant)) {
      const list = properties.get(property.name) ?? [];
      list.push(property);
      properties.set(property.name, list);
    }
  }

  for (const [propName, symbols] of properties) {
    const files = symbols
      .flatMap((s) => s.getDeclarations() ?? [])
      .map((d) => d.getSourceFile().fileName);
    if (propName === "ref") continue;
    const isSprinkle =
      sprinkleNames.has(propName) &&
      files.some((f) => f.endsWith("sprinkles.css.ts"));
    if (isSprinkle) {
      api.sprinkles = true;
      // 컴포넌트가 sprinkle prop 에 기본값을 둔 경우만 개별 항목으로 알려 준다
      if (!defaults.has(propName)) continue;
    } else if (!files.some((f) => f.startsWith(sourceDir))) {
      api.nativeProps = true;
      if (propName !== "children") continue;
    }

    const types = symbols.map((s) =>
      formatType(checker, checker.getTypeOfSymbolAtLocation(s, location)),
    );
    let merged = [
      ...new Set(
        types.filter((t) => t !== "never").flatMap((t) => t.split(" | ")),
      ),
    ].join(" | ");
    if (!merged) continue;
    // 허용값이 많은 sprinkle prop 은 공통 표를 참조하게 한다
    if (isSprinkle) merged = "sprinkle";

    const required =
      symbols.length === variants.length &&
      symbols.every((s) => !(s.flags & ts.SymbolFlags.Optional));
    const info: PropInfo = {
      type: merged,
      description: ts.displayPartsToString(
        symbols[0].getDocumentationComment(checker),
      ),
    };
    if (required) info.required = true;
    const defaultValue = defaults.get(propName);
    if (defaultValue !== undefined) info.defaultValue = defaultValue;
    if (propName === "as") info.type = "ElementType";
    api.props[propName] = info;
  }
  if (api.sprinkles) {
    const excluded = [...sprinkleNames].filter((n) => !properties.has(n));
    if (excluded.length > 0) api.excludedSprinkles = excluded;
  }
  return api;
}

/** components/index.ts, primitives/index.ts 의 export 를 타입 검사기로 읽는다. */
export function extractComponentApis(
  pkgDir: string,
  roots: readonly string[],
  sprinkleNames: ReadonlySet<string>,
): Record<string, ComponentApi> {
  const sourceDir = path.join(pkgDir, "src");
  const entries = roots.map((root) => path.join(sourceDir, root, "index.ts"));
  const program = createProgram(pkgDir, entries);
  const checker = program.getTypeChecker();
  const result: Record<string, ComponentApi> = {};

  roots.forEach((root, index) => {
    const source = program.getSourceFile(entries[index]);
    const moduleSymbol = source && checker.getSymbolAtLocation(source);
    if (!moduleSymbol) throw new Error(`Cannot read exports of ${root}`);

    for (const exported of checker.getExportsOfModule(moduleSymbol)) {
      const name = exported.name;
      if (!/^[A-Z]/.test(name) || name.endsWith("Context")) continue;
      const symbol =
        exported.flags & ts.SymbolFlags.Alias
          ? checker.getAliasedSymbol(exported)
          : exported;
      if (!(symbol.flags & ts.SymbolFlags.Value) || !symbol.valueDeclaration) {
        continue;
      }
      const importPath = `@internal/design-system/${root}`;
      const type = checker.getTypeOfSymbolAtLocation(
        symbol,
        symbol.valueDeclaration,
      );
      const api = describeComponent(
        checker,
        name,
        importPath,
        symbol,
        type,
        sourceDir,
        sprinkleNames,
      );
      if (api) {
        result[name] = api;
        continue;
      }
      // Tooltip.Provider 처럼 객체로 묶어 내보내는 복합 컴포넌트
      for (const member of checker.getPropertiesOfType(type)) {
        const declaration = member.valueDeclaration;
        if (!declaration) continue;
        const memberName = `${name}.${member.name}`;
        const memberApi = describeComponent(
          checker,
          memberName,
          importPath,
          member,
          checker.getTypeOfSymbolAtLocation(member, declaration),
          sourceDir,
          sprinkleNames,
        );
        if (memberApi) result[memberName] = memberApi;
      }
    }
  });
  return result;
}
