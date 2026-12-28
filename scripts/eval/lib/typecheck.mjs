/** frontend 의 tsconfig 로 가상 파일을 타입 검사한다. 서버가 만든 JSON 이 아니라 실제 소스가 정답이 된다. */
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
export const ts = require("typescript");
export const root = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../..",
);
const frontend = path.join(root, "frontend");

const config = ts.readConfigFile(
  path.join(frontend, "tsconfig.json"),
  ts.sys.readFile,
).config;
const { options } = ts.parseJsonConfigFileContent(
  { ...config, include: [], files: [] },
  ts.sys,
  frontend,
);
const compilerOptions = {
  ...options,
  jsx: ts.JsxEmit.ReactJSX,
  noEmit: true,
  incremental: false,
  // vanilla-extract 소스와 React 타입만 필요하다
  types: [],
};

let previousProgram;

/** files: { 파일이름: 내용 }. 파일별 진단 목록 [{ line, code, message }] 을 돌려준다. */
export function typecheck(files) {
  const virtual = new Map(
    Object.entries(files).map(([name, code]) => [
      path.join(frontend, "src/__mcp_eval__", name),
      code,
    ]),
  );
  const host = ts.createCompilerHost(compilerOptions, true);
  const { getSourceFile, fileExists, readFile } = host;
  host.fileExists = (f) => virtual.has(f) || fileExists.call(host, f);
  host.readFile = (f) => virtual.get(f) ?? readFile.call(host, f);
  host.getSourceFile = (f, target, ...rest) =>
    virtual.has(f)
      ? ts.createSourceFile(f, virtual.get(f), target, true)
      : getSourceFile.call(host, f, target, ...rest);
  const program = ts.createProgram(
    [...virtual.keys(), path.join(frontend, "type.d.ts")],
    compilerOptions,
    host,
    previousProgram,
  );
  previousProgram = program;

  const results = {};
  for (const [full] of virtual) {
    const source = program.getSourceFile(full);
    results[path.basename(full)] = [
      ...program.getSyntacticDiagnostics(source),
      ...program.getSemanticDiagnostics(source),
    ].map((d) => ({
      line: source.getLineAndCharacterOfPosition(d.start ?? 0).line,
      code: d.code,
      message: ts.flattenDiagnosticMessageText(d.messageText, " "),
    }));
  }
  return results;
}
