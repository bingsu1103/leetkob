// Student programs control this text, so the scan must stay linear.
export function trimLineEnds(text: string): string {
  const lines = text.split("\n");
  return lines
    .map((line, index) => {
      const carriage =
        index < lines.length - 1 && line.endsWith("\r") ? "\r" : "";
      let end = line.length - carriage.length;
      while (end > 0 && (line[end - 1] === " " || line[end - 1] === "\t"))
        end -= 1;
      return line.slice(0, end) + carriage;
    })
    .join("\n");
}
