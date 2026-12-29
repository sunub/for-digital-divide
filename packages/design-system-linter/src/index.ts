export interface SprinkleDefinition {
  /** prop → sprinkle 키 → CSS 값 */
  values: Record<string, Record<string, unknown>>;
  /** shorthand → 실제 prop 목록 */
  shorthands: Record<string, string[]>;
}

export type SprinkleKey = string | number;

export interface AuditResult {
  /** 그대로 sprinkle prop 으로 쓸 수 있는 값만 담는다 */
  suggestions: Record<string, SprinkleKey>;
  /** 대응하는 토큰이나 prop 이 없어 직접 처리해야 하는 입력 */
  unmatched: Record<string, unknown>;
  explanations: string[];
}

const PROP_ALIASES: Record<string, string> = { background: "backgroundColor" };

/** 두 방향의 값이 같으면 하나의 shorthand 로 합친다. 먼저 적은 것을 우선한다. */
const MERGEABLE_SHORTHANDS: readonly string[] = [
  "px",
  "py",
  "mx",
  "my",
  "size",
  "placeItems",
];

function normalize(value: unknown): string {
  return String(value).trim().toLowerCase();
}

/** CSS 값에 대응하는 sprinkle 키를 모두 찾는다. 값이 일치하는 것이 키 이름보다 우선한다. */
function findKeys(
  table: Record<string, unknown>,
  value: unknown,
): SprinkleKey[] {
  const wanted = normalize(value);
  const candidates =
    typeof value === "number" && value !== 0
      ? [wanted, `${wanted}px`]
      : [wanted];

  let keys = Object.keys(table).filter((key) =>
    candidates.slice(-1).includes(normalize(table[key])),
  );
  if (keys.length === 0) {
    keys = Object.keys(table).filter(
      (key) =>
        candidates.includes(normalize(table[key])) || normalize(key) === wanted,
    );
  }
  // 타입이 숫자 키를 요구하므로 "3" 은 3 으로 돌려준다
  return keys.map((key) => (/^-?\d+(\.\d+)?$/.test(key) ? Number(key) : key));
}

export function auditStyles(
  style: Record<string, unknown>,
  sprinkles: SprinkleDefinition,
): AuditResult {
  const resolved = new Map<string, SprinkleKey>();
  const unmatched: Record<string, unknown> = {};
  const explanations: string[] = [];

  for (const [input, value] of Object.entries(style)) {
    const name = PROP_ALIASES[input] ?? input;
    const targets = Object.hasOwn(sprinkles.shorthands, name)
      ? sprinkles.shorthands[name]
      : [name];

    if (!targets.every((t) => Object.hasOwn(sprinkles.values, t))) {
      unmatched[input] = value;
      explanations.push(`'${input}' is not a sprinkle prop`);
      continue;
    }
    const keys = findKeys(sprinkles.values[targets[0]], value);
    if (keys.length === 0) {
      unmatched[input] = value;
      explanations.push(`No token equals '${input}: ${String(value)}'`);
      continue;
    }
    for (const target of targets) resolved.set(target, keys[0]);
    const others =
      keys.length > 1 ? ` (same value: ${keys.slice(1).join(", ")})` : "";
    explanations.push(
      `'${input}: ${String(value)}' -> ${String(keys[0])}${others}`,
    );
  }

  const suggestions: Record<string, SprinkleKey> = {};
  for (const shorthand of MERGEABLE_SHORTHANDS) {
    const targets = sprinkles.shorthands[shorthand];
    if (!targets) continue;
    const first = resolved.get(targets[0]);
    if (first === undefined) continue;
    if (targets.every((t) => resolved.get(t) === first)) {
      suggestions[shorthand] = first;
      for (const t of targets) resolved.delete(t);
    }
  }
  const singles: Record<string, string> = {
    padding: "p",
    margin: "m",
    backgroundColor: "bg",
  };
  for (const [prop, key] of resolved) {
    const short = singles[prop];
    suggestions[short && sprinkles.shorthands[short] ? short : prop] = key;
  }

  return { suggestions, unmatched, explanations };
}
