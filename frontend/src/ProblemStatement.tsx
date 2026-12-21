import type { ReactNode } from "react";

function inline(text: string) {
  return text
    .split(/(`[^`\n]+`)/g)
    .map((value, index) =>
      index % 2 ? <code key={index}>{value.slice(1, -1)}</code> : value,
    );
}

const heading = /^ {0,3}(#{1,6})[ \t]+(.+)$/;
const item = /^ {0,3}([-+*]|\d+[.)])[ \t]+(.+)$/;
const fence = /^ {0,3}`{3,}[^`]*$/;

// Only emit known elements. HTML and links in a statement remain literal text.
export function ProblemStatement({ text }: { text: string }) {
  if (!text?.trim()) return <p className="soft">Chưa có mô tả đề bài</p>;
  const lines = text.split(/\r\n?|\n/);
  if (
    !lines.some(
      (line) => heading.test(line) || item.test(line) || fence.test(line),
    )
  )
    return <p className="statement problem-text">{inline(text)}</p>;
  const blocks: ReactNode[] = [];
  let i = 0;
  while (i < lines.length) {
    const start = i;
    const line = lines[i++] ?? "";
    if (!line.trim()) continue;
    if (fence.test(line)) {
      const code: string[] = [];
      while (i < lines.length && !/^ {0,3}`{3,}\s*$/.test(lines[i] ?? ""))
        code.push(lines[i++] ?? "");
      i++;
      blocks.push(
        <pre key={start}>
          <code>{code.join("\n")}</code>
        </pre>,
      );
      continue;
    }
    const title = heading.exec(line);
    if (title) {
      const Tag =
        (["h3", "h4", "h5", "h6"] as const)[(title[1]?.length ?? 1) - 1] ??
        "h6";
      blocks.push(<Tag key={start}>{inline(title[2] ?? "")}</Tag>);
      continue;
    }
    const bullet = item.exec(line);
    if (bullet) {
      const ordered = /^\d/.test(bullet[1] ?? "");
      const entries = [<li key={start}>{inline(bullet[2] ?? "")}</li>];
      while (i < lines.length) {
        const next = item.exec(lines[i] ?? "");
        if (!next || /^\d/.test(next[1] ?? "") !== ordered) break;
        entries.push(<li key={i}>{inline(next[2] ?? "")}</li>);
        i++;
      }
      blocks.push(
        ordered ? (
          <ol key={start} start={Number.parseInt(bullet[1] ?? "1", 10)}>
            {entries}
          </ol>
        ) : (
          <ul key={start}>{entries}</ul>
        ),
      );
      continue;
    }
    while (i < lines.length) {
      const next = lines[i] ?? "";
      if (
        !next.trim() ||
        item.test(next) ||
        heading.test(next) ||
        fence.test(next)
      )
        break;
      i++;
    }
    blocks.push(<p key={start}>{inline(lines.slice(start, i).join("\n"))}</p>);
  }
  return <div className="problem-text">{blocks}</div>;
}
