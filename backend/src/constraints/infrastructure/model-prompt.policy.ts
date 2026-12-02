const tokens = [
  /(?:u8|u|U|L)?R"([^ ()\\\t\r\n]{0,16})\([\s\S]*?\)\1"/.source,
  /"(?:\\[^\r\n]|[^"\\\r\n])*"/.source,
  /[a-zA-Z_]\w*/.source,
  /\d(?:[\w.]|'[\w])*/.source,
  /'(?:\\[^\r\n]|[^'\\\r\n])*'/.source,
  /\/\/[^\r\n]*|\/\*[\s\S]*?(?:\*\/|$)/.source,
].join("|");

function projectCppSource(source: string): {
  logical: string;
  positions: readonly number[];
} {
  const segments: string[] = [];
  const positions: number[] = [];
  let start = 0;
  const append = (end: number) => {
    segments.push(source.slice(start, end));
    for (let i = start; i < end; i++) positions.push(i);
  };

  // C++ removes escaped newlines before recognizing comments. Keep their
  // physical positions for verdict evidence.
  for (const { index, 0: splice } of source.matchAll(
    /\\[ \t]*(?:\r\n|\n|\r)/g,
  )) {
    append(index);
    start = index + splice.length;
  }
  append(source.length);
  return { logical: segments.join(""), positions };
}

function stripCppComments(source: string): string {
  const { logical, positions } = projectCppSource(source);
  const retained: string[] = [];
  let cursor = 0;
  for (const match of logical.matchAll(new RegExp(tokens, "g"))) {
    const token = match[0];
    if (!token.startsWith("/")) continue;
    const from = positions[match.index]!;
    // A line comment owns any trailing splice before its logical newline.
    const to = token.startsWith("//")
      ? (positions[match.index + token.length] ?? source.length)
      : positions[match.index + token.length - 1]! + 1;
    retained.push(
      source.slice(cursor, from),
      source.slice(from, to).replace(/[^\r\n]+/g, " "),
    );
    cursor = to;
  }
  retained.push(source.slice(cursor));
  return retained.join("");
}

function redactKnownIdentities(
  text: string,
  identities: readonly string[],
  cpp: boolean,
): string {
  const nameGap = /(?:[^\S\r\n]|\\(?:[tnrvf]|x20|u0020))+/.source;
  const patterns = identities
    .map((identity) => identity.trim())
    .filter(Boolean)
    .sort((first, second) => second.length - first.length)
    .map((identity) => {
      const escaped = identity
        .split(/\s+/u)
        .map((word) => word.replace(/[.*+?^$\x7b\x7d()|[\]\\]/g, "\\$&"))
        .join(nameGap);
      return identity.length >= 5
        ? escaped
        : "(?<![\\p{L}\\p{N}_])" + escaped + "(?![\\p{L}\\p{N}_])";
    });
  if (patterns.length === 0) return text;

  return redactMatches(
    text,
    new RegExp(patterns.join("|"), "giu"),
    cpp,
    (original) => original.replace(/[^\r\n]+/g, "redacted_identity"),
  );
}

function redactMatches(
  text: string,
  pattern: RegExp,
  cpp: boolean,
  redact: (original: string, match: RegExpMatchArray) => string,
): string {
  const projection = cpp ? projectCppSource(text) : undefined;
  const parts: string[] = [];
  let cursor = 0;
  for (const match of (projection?.logical ?? text).matchAll(pattern)) {
    const { index, 0: value } = match;
    const from = projection?.positions[index] ?? index;
    const last = index + value.length - 1;
    const to = (projection?.positions[last] ?? last) + 1;
    parts.push(text.slice(cursor, from), redact(text.slice(from, to), match));
    cursor = to;
  }
  parts.push(text.slice(cursor));
  return parts.join("");
}

function redactCppNames(source: string): string {
  // A whole literal made of title-cased words may be an unlabelled name.
  const name = /^\p{Lu}[\p{Ll}\p{M}]+(?:[\s'-]+\p{Lu}[\p{Ll}\p{M}]+){1,4}$/u;
  return redactMatches(
    source,
    new RegExp(tokens, "g"),
    true,
    (original, match) => {
      const [token, delimiter] = match;
      const contents =
        delimiter !== undefined
          ? token.slice(token.indexOf("(") + 1, -(delimiter.length + 2))
          : token.startsWith('"')
            ? token.slice(1, -1)
            : "";
      // Student numbers hide in identifiers, and prose in literals can name anyone.
      if (/^[a-zA-Z_]/.test(token) && !/["']/.test(token))
        return original.replace(/\d{7,}/g, "redacted");
      const prose = contents.match(/\p{L}{2,}/gu)?.length ?? 0;
      return name.test(contents.trim()) ||
        prose >= 5 ||
        /(?<!\d)(?:\+84|0)\d(?:[ .-]?\d){8}(?!\d)/.test(contents) ||
        (prose > 0 && /\d{7,}/.test(contents))
        ? '"[redacted]"' + original.replace(/[^\r\n]/g, "")
        : original;
    },
  );
}

function stripIdentities(
  text: string,
  identities: readonly string[],
  cpp = false,
): string {
  const redacted = redactKnownIdentities(text, identities, cpp);
  const label =
    /\b(?:student[ _]*(?:identity|id|name)|author|full[ _]*name|mssv|họ\s+tên)\s*/
      .source;
  const literal =
    /(?:u8|u|U|L)?(?:R"(?<delimiter>[^ ()\\\t\r\n]{0,16})\([\s\S]*?\)\k<delimiter>"|"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*')/
      .source;
  const quotedInitializer = /[({]\s*(?=(?:u8|u|U|L)?(?:R?")|')/.source;
  const assignment = cpp
    ? /(?:\[[^\]\r\n]*\]\s*)?[:=]\s*/.source + "|" + quotedInitializer
    : /[:=]\s*/.source;
  const maskedFields = redactMatches(
    redacted,
    new RegExp(`(${label}(?:${assignment}))(${literal}|[^"'\\r\\n;]+)`, "giu"),
    cpp,
    (original, match) =>
      (match[1] ?? "").replace(/\r\n|\n|\r/g, " ") +
      '"[redacted]"' +
      original.replace(/[^\r\n]/g, ""),
  );
  return redactMatches(
    maskedFields,
    // The lookbehind keeps a long run without an @ linear.
    /(?<![\p{L}\p{N}._%+-])[\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+\.[\p{L}]{2,}|(?<!\d)(?:\+84|0)(?:[ .-]?\d){9}(?!\d)/gu,
    cpp,
    (original) => original.replace(/[^\r\n]+/g, "[redacted]"),
  );
}

export function prepareModelInput(
  statement: string,
  constraint: string,
  source: string,
  identities: readonly string[],
  clarification?: string,
): { input: string; visibleEvidenceLines: readonly boolean[] } {
  const lineBreak = /\r\n|\n|\r/;
  const commentlessSource = stripCppComments(source);
  const commentlessLines = commentlessSource.split(lineBreak);
  const sanitizedSource = stripIdentities(
    redactCppNames(commentlessSource),
    identities,
    true,
  );
  const sanitizedLines = sanitizedSource.split(lineBreak);
  return {
    input: JSON.stringify({
      statement: stripIdentities(statement, identities),
      constraint: stripIdentities(constraint, identities),
      ...(clarification === undefined
        ? {}
        : { clarification: stripIdentities(clarification, identities) }),
      source: sanitizedLines
        .map((line, index) => index + 1 + ": " + line)
        .join("\n"),
    }),
    visibleEvidenceLines: sanitizedLines.map(
      (line, index) => line === commentlessLines[index] && line.trim() !== "",
    ),
  };
}
