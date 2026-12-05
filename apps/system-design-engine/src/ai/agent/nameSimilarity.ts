/**
 * Shared identifier normalization and algorithmic similarity matching (Step 1)
 * across all canvas node types (`webPage`, `webApp`, `service`, `endpoint`,
 * `entity`, `database`, `redis_instance`, `kafka`, `storage`, `state_store`,
 * `hook`, `langgraph`, `auth`, `payments`, `email`).
 */

export const ALGO_MATCH_THRESHOLD = 50;

const DEFAULT_SUFFIX_RE =
  /^([a-z0-9]{2,}?)(?:services?|servers?|microservices?|apis?|tables?|entities|entity|models?|pages?|routes?|endpoints?)$/;

export function splitCamelAndSeparators(text: string): string {
  return text
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
    .replace(/[_/:-]+/g, " ");
}

export function slugifyName(text: string): string {
  return splitCamelAndSeparators(text)
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function singularizeSlug(slug: string): string {
  if (slug.endsWith("ies") && slug.length > 4) return `${slug.slice(0, -3)}y`;
  if (slug.endsWith("ses") && slug.length > 4) return slug.slice(0, -2);
  if (slug.endsWith("s") && !slug.endsWith("ss") && slug.length > 3) {
    return slug.slice(0, -1);
  }
  return slug;
}

/**
 * Strips optional domain filler/type words (including glued PascalCase suffixes)
 * and normalizes the remainder into a singular kebab-case slug for comparison.
 */
export function normalizeComponentSlug(
  text: string,
  extraNoiseWords: readonly string[] = [],
): string {
  const noiseSet = new Set([
    "api",
    "service",
    "services",
    "server",
    "servers",
    "microservice",
    "microservices",
    "backend",
    "backends",
    "node",
    "nodes",
    "app",
    "apps",
    "table",
    "tables",
    "entity",
    "entities",
    "model",
    "models",
    "schema",
    "schemas",
    "page",
    "pages",
    "webpage",
    "webpages",
    "route",
    "routes",
    "endpoint",
    "endpoints",
    ...extraNoiseWords.map((w) => w.toLowerCase()),
  ]);

  const tokens = splitCamelAndSeparators(text)
    .toLowerCase()
    .split(/\s+/)
    .map((t) => t.replace(/[^a-z0-9]/g, ""))
    .filter((t) => t.length > 0 && !noiseSet.has(t));

  if (tokens.length === 0) return "";
  const joined = tokens.join(" ").replace(DEFAULT_SUFFIX_RE, "$1");
  return singularizeSlug(slugifyName(joined));
}

export function levenshteinDistance(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  const dp: number[] = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    let prev = dp[0]!;
    dp[0] = i;
    for (let j = 1; j <= n; j++) {
      const temp = dp[j]!;
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[j] = Math.min(dp[j]! + 1, dp[j - 1]! + 1, prev + cost);
      prev = temp;
    }
  }
  return dp[n]!;
}

function diceBigramScore(a: string, b: string): number {
  if (a.length < 4 || b.length < 4) return 0;
  const cleanA = a.replace(/-/g, "");
  const cleanB = b.replace(/-/g, "");
  if (cleanA.length < 4 || cleanB.length < 4) return 0;

  const bigramsA = new Map<string, number>();
  for (let i = 0; i < cleanA.length - 1; i++) {
    const bg = cleanA.slice(i, i + 2);
    bigramsA.set(bg, (bigramsA.get(bg) ?? 0) + 1);
  }
  let intersection = 0;
  for (let i = 0; i < cleanB.length - 1; i++) {
    const bg = cleanB.slice(i, i + 2);
    const count = bigramsA.get(bg) ?? 0;
    if (count > 0) {
      intersection += 1;
      bigramsA.set(bg, count - 1);
    }
  }
  const totalBigrams = cleanA.length - 1 + (cleanB.length - 1);
  return totalBigrams > 0 ? Math.round((2 * intersection * 100) / totalBigrams) : 0;
}

/**
 * Step 1 algorithmic similarity score (0..100):
 * - 100: exact normalized match
 * - 70..90: token equality or >=4-char stem prefix overlap
 * - 50..92: close typo edit-distance or character-bigram overlap >= 50%
 * - <50: considered non-matching by pattern matching
 */
export function scoreNameSimilarity(
  requestedSlug: string,
  candidateSlug: string,
  options?: { allowTokenAndPrefix?: boolean },
): number {
  const allowTokenAndPrefix = options?.allowTokenAndPrefix ?? true;
  if (!requestedSlug || !candidateSlug) return 0;
  if (requestedSlug === candidateSlug) return 100;

  let best = 0;

  if (allowTokenAndPrefix) {
    const reqTokens = requestedSlug
      .split("-")
      .map(singularizeSlug)
      .filter((t) => t.length >= 2);
    const candTokens = candidateSlug
      .split("-")
      .map(singularizeSlug)
      .filter((t) => t.length >= 2);

    let exactTokenHits = 0;
    let prefixHits = 0;
    for (const rt of reqTokens) {
      if (rt.length < 3) continue;
      for (const ct of candTokens) {
        if (ct.length < 3) continue;
        if (rt === ct) {
          exactTokenHits += 1;
        } else if (
          Math.min(rt.length, ct.length) >= 4 &&
          (rt.startsWith(ct) || ct.startsWith(rt))
        ) {
          prefixHits += 1;
        }
      }
    }

    if (exactTokenHits > 0) {
      const unionSize = new Set([...reqTokens, ...candTokens]).size || 1;
      best = Math.max(best, Math.round(70 + (exactTokenHits / unionSize) * 20));
    } else if (prefixHits > 0) {
      best = Math.max(best, 68);
    }
  }

  const maxLen = Math.max(requestedSlug.length, candidateSlug.length);
  const minLen = Math.min(requestedSlug.length, candidateSlug.length);
  if (minLen >= 5) {
    const dist = levenshteinDistance(requestedSlug, candidateSlug);
    const ratioScore = Math.round((1 - dist / maxLen) * 100);
    if (dist <= (maxLen >= 8 ? 2 : 1) && ratioScore >= ALGO_MATCH_THRESHOLD) {
      best = Math.max(best, ratioScore);
    }
  }

  const bigram = diceBigramScore(requestedSlug, candidateSlug);
  if (bigram >= ALGO_MATCH_THRESHOLD) {
    best = Math.max(best, bigram);
  }

  return best;
}
