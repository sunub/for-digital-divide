/**
 * MCP 서버의 실제 효과 평가: 같은 UI 과제를 조건만 바꿔 Claude Code(headless)에 시키고 결과를 채점한다.
 * 모델을 호출하므로 비용(구독 사용량)이 든다.
 *
 *   none        디자인 시스템 정보 없이 패키지 이름만 안다
 *   docs        context.md 두 개를 프롬프트에 넣는다
 *   source      디자인 시스템 소스 사본을 Read/Grep/Glob 으로 탐색한다
 *   mcp         MCP 도구만 쓴다 (--baseline 을 주면 이전 서버도 mcp-before 로 비교)
 *
 * 채점 (생성된 TSX 파일 하나):
 *   pass        타입 오류 0개, 디자인 시스템을 import, 요구한 컴포넌트를 모두 사용
 *   typeErrors  frontend tsconfig 기준 타입 오류 수 (없는 컴포넌트·prop·값)
 *   rawStyles   style 속성, hex 색, px 문자열처럼 토큰을 우회한 표현 수
 *
 * 이미 저장된 응답은 다시 호출하지 않으므로, 같은 --out 으로 실행하면 재채점만 한다.
 *
 * 사용법: node scripts/eval/mcp-agent-eval.mjs [--runs 2] [--model sonnet] [--baseline <이전 서버>] [--conditions none,mcp] [--out <디렉터리>]
 */
import { spawn } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";
import { root, typecheck } from "./lib/typecheck.mjs";

const { values: args } = parseArgs({
  options: {
    runs: { type: "string", default: "2" },
    model: { type: "string", default: "sonnet" },
    baseline: { type: "string" },
    conditions: { type: "string" },
    out: {
      type: "string",
      default: path.join(root, "scripts/eval/results/agent"),
    },
    concurrency: { type: "string", default: "4" },
  },
});

const TASKS = [
  {
    id: "otp",
    uses: ["TextField", "Button", "Text", "Surface"],
    prompt:
      "인증번호 확인 카드. 강조 톤이 아닌 옅은 배경의 카드(Surface) 안에 제목, 설명, 오류 상태와 오류 메시지를 가진 인증번호 입력(TextField), 처리 중 상태를 보여 줄 수 있는 확인 버튼(Button)을 세로로 간격을 두고 배치한다.",
  },
  {
    id: "accounts",
    uses: ["Badge", "ButtonGroup", "Button", "Flex", "Text"],
    prompt:
      "계좌 요약 화면. 계좌 3개를 목록(ul/li)으로 보여 주고 각 항목에 이름, 굵은 본문 스타일의 잔액, 성공 톤 배지(Badge)를 가로로 배치한다. 아래에는 세로 방향 ButtonGroup 으로 '이체'(주요 버튼)와 '내역'(투명 버튼)을 둔다.",
  },
  {
    id: "dialog",
    uses: [
      "AlertDialog",
      "AlertDialogTrigger",
      "AlertDialogContent",
      "AlertDialogTitle",
      "AlertDialogAction",
      "AlertDialogCancel",
    ],
    prompt:
      "송금 취소 확인 대화상자. 트리거를 누르면 제목, 설명, 취소와 확인 액션이 있는 AlertDialog 가 열린다. 열림 상태는 부모가 제어하고, 트리거는 파괴적 행동 버튼 모양이어야 한다.",
  },
  {
    id: "complete",
    uses: ["ThreeDButton", "Tooltip.Provider", "Text", "Flex"],
    prompt:
      "이체 완료 화면. 화면 중앙에 가장 큰 타이포의 제목과 보조 설명, 성공 완료 상태를 보여 주는 입체 버튼(ThreeDButton, confirm 스타일), 그리고 마우스를 올리면 도움말이 보이는 Tooltip 을 세로 가운데 정렬한다.",
  },
];

const FENCE = "`".repeat(3);
const SYSTEM = [
  "You write React + TypeScript UI for a project that has an internal design system.",
  'Import components from "@internal/design-system/components" and layout primitives from "@internal/design-system/primitives".',
  "Style only through component props and design tokens. Do not use the style attribute, raw colors or px values.",
  `Reply with exactly one ${FENCE}tsx code block that contains a complete file exporting "export function Screen()". No other text.`,
].join("\n");

const read = (p) => readFileSync(path.join(root, p), "utf-8");

function conditionSettings(name) {
  const base = {
    tools: "",
    allowed: [],
    server: null,
    extra: "",
    copySource: false,
  };
  if (name === "none") return base;
  if (name === "docs") {
    const docs = [
      read("packages/design-system/context.md"),
      read("packages/design-system/src/components/context.md"),
    ].join("\n");
    return {
      ...base,
      extra: `\n\n<design-system-docs>\n${docs}\n</design-system-docs>`,
    };
  }
  if (name === "source") {
    return {
      ...base,
      tools: "Read,Grep,Glob",
      allowed: ["Read", "Grep", "Glob"],
      copySource: true,
      extra:
        "\nThe design system source is in ./design-system-src. Read what you need before answering.",
    };
  }
  if (name === "mcp-before" && !args.baseline)
    throw new Error("mcp-before needs --baseline");
  const server =
    name === "mcp-before"
      ? path.resolve(args.baseline)
      : path.join(root, "packages/mcp/build/index.js");
  const toolNames = [
    "get_theme_tokens",
    "search_components",
    "get_component_detail",
    "suggest_sprinkles_match",
  ];
  return {
    ...base,
    server,
    allowed: toolNames.map((t) => `mcp__ds__${t}`),
    extra: "\nLook up specs with the design system tools before answering.",
  };
}

function runClaude(task, condition) {
  const settings = conditionSettings(condition);
  // 저장소 밖의 빈 폴더에서 실행해 CLAUDE.md, AGENTS.md 가 섞이지 않게 한다
  const cwd = mkdtempSync(path.join(tmpdir(), "mcp-eval-"));
  if (settings.copySource) {
    cpSync(
      path.join(root, "packages/design-system/src"),
      path.join(cwd, "design-system-src"),
      {
        recursive: true,
      },
    );
  }
  const servers = settings.server
    ? { ds: { command: "node", args: [settings.server] } }
    : {};
  const cli = [
    "-p",
    "--output-format",
    "json",
    "--model",
    args.model,
    "--system-prompt",
    SYSTEM,
    "--setting-sources",
    "",
    "--disable-slash-commands",
    "--no-session-persistence",
    "--strict-mcp-config",
    "--mcp-config",
    JSON.stringify({ mcpServers: servers }),
    "--tools",
    settings.tools,
    "--max-budget-usd",
    "0.6",
    "--disallowedTools",
    "mcp__ds__refresh_mcp_data",
  ];
  if (settings.allowed.length > 0)
    cli.push("--allowedTools", settings.allowed.join(","));

  return new Promise((resolve, reject) => {
    const child = spawn("claude", cli, {
      cwd,
      stdio: ["pipe", "pipe", "pipe"],
      timeout: 360_000,
    });
    let out = "";
    let err = "";
    child.stdout.on("data", (d) => {
      out += d;
    });
    child.stderr.on("data", (d) => {
      err += d;
    });
    child.on("error", reject);
    child.on("close", (code) => {
      try {
        resolve(JSON.parse(out));
      } catch {
        reject(
          new Error(`claude exited ${code}: ${(err || out).slice(0, 400)}`),
        );
      }
    });
    child.stdin.end(task.prompt + settings.extra);
  });
}

function score(task, code) {
  if (!code) {
    return {
      pass: false,
      typeErrors: null,
      rawStyles: null,
      missing: task.uses,
      errors: ["no code block"],
    };
  }
  const diagnostics = typecheck({ "Screen.tsx": code })["Screen.tsx"];
  const rawStyles = (
    code.match(/\bstyle=\{|#[0-9a-fA-F]{3,8}\b|["'`]-?\d+(\.\d+)?px/g) ?? []
  ).length;
  const missing = task.uses.filter((name) => !code.includes(`<${name}`));
  const importsDs = code.includes('from "@internal/design-system/');
  return {
    pass: diagnostics.length === 0 && importsDs && missing.length === 0,
    typeErrors: diagnostics.length,
    rawStyles,
    missing,
    errors: diagnostics.map((d) => `${d.line + 1}: ${d.message.slice(0, 200)}`),
  };
}

const defaults = [
  "none",
  "docs",
  "source",
  ...(args.baseline ? ["mcp-before"] : []),
  "mcp",
];
const conditions = args.conditions?.split(",") ?? defaults;
mkdirSync(args.out, { recursive: true });

const jobs = [];
for (let run = 1; run <= Number(args.runs); run++) {
  for (const task of TASKS) {
    for (const condition of conditions) {
      jobs.push({ task, condition, id: `${task.id}.${condition}.${run}` });
    }
  }
}

const results = [];
let cursor = 0;
async function worker() {
  while (cursor < jobs.length) {
    const job = jobs[cursor++];
    const head = { id: job.id, task: job.task.id, condition: job.condition };
    const rawFile = path.join(args.out, `${job.id}.json`);
    try {
      let raw;
      if (existsSync(rawFile)) {
        raw = JSON.parse(readFileSync(rawFile, "utf-8"));
      } else {
        raw = await runClaude(job.task, job.condition);
        writeFileSync(rawFile, JSON.stringify(raw, null, 2));
      }
      if (raw.is_error) {
        throw new Error(
          `agent error: ${raw.subtype} ${String(raw.result).slice(0, 200)}`,
        );
      }
      const code = new RegExp(`${FENCE}tsx\\n([\\s\\S]*?)${FENCE}`).exec(
        raw.result ?? "",
      )?.[1];
      const usage = raw.usage ?? {};
      results.push({
        ...head,
        ...score(job.task, code),
        inputTokens:
          (usage.input_tokens ?? 0) +
          (usage.cache_read_input_tokens ?? 0) +
          (usage.cache_creation_input_tokens ?? 0),
        outputTokens: usage.output_tokens ?? 0,
        turns: raw.num_turns,
        costUsd: raw.total_cost_usd,
        seconds: raw.duration_ms / 1000,
        denied: raw.permission_denials?.length ?? 0,
      });
    } catch (error) {
      results.push({ ...head, failed: error.message });
    }
    console.error(`${results.length}/${jobs.length} ${job.id}`);
  }
}
await Promise.all(Array.from({ length: Number(args.concurrency) }, worker));

const mean = (list) =>
  list.length ? list.reduce((a, b) => a + b, 0) / list.length : 0;
const round = (value, digits) => Number(value.toFixed(digits));
const summary = conditions.map((condition) => {
  const all = results.filter((r) => r.condition === condition);
  const done = all.filter((r) => !r.failed);
  const average = (key, digits) =>
    round(mean(done.map((r) => r[key] ?? 0)), digits);
  return {
    condition,
    runs: done.length,
    failedRuns: all.length - done.length,
    passed: done.filter((r) => r.pass).length,
    typeErrors: average("typeErrors", 2),
    rawStyles: average("rawStyles", 2),
    inputTokens: average("inputTokens", 0),
    outputTokens: average("outputTokens", 0),
    turns: average("turns", 1),
    costUsd: average("costUsd", 4),
    seconds: average("seconds", 1),
  };
});
results.sort((a, b) => a.id.localeCompare(b.id));
writeFileSync(
  path.join(args.out, "summary.json"),
  `${JSON.stringify({ model: args.model, summary, results }, null, 2)}\n`,
);
console.table(summary);
console.log(
  `총 비용(추정) $${results.reduce((a, r) => a + (r.costUsd ?? 0), 0).toFixed(3)}`,
);
