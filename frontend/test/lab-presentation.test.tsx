import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { ProblemStatement } from "../src/ProblemStatement.js";
import { LabMetadata, normalizeMetadata } from "../src/LabMetadata.js";

it("renders headings, lists and code without executing markup or formatting fenced examples", () => {
  const text = [
    "# Tổng hai số",
    "",
    "- Đọc `a`",
    "- Đọc b",
    "",
    "1. Cộng",
    "2. In",
    "## Input",
    "\x60\x60\x60text",
    "  2  3",
    "- 4",
    "\x60\x60\x60",
    "<img src=x>",
  ].join("\n");
  const { container } = render(<ProblemStatement text={text} />);
  expect(screen.getByRole("heading", { name: "Tổng hai số" })).toBeVisible();
  expect(screen.getByRole("heading", { name: "Input" })).toBeVisible();
  expect(container.querySelectorAll("ul li")).toHaveLength(2);
  expect(container.querySelectorAll("ol li")).toHaveLength(2);
  expect(container.querySelector("li code")).toHaveTextContent("a");
  expect(container.querySelector("pre code")?.textContent).toBe("  2  3\n- 4");
  expect(container.querySelector("img")).toBeNull();
  expect(screen.getByText("<img src=x>")).toBeVisible();
});
it("keeps whitespace for plain statements and handles missing content", () => {
  const text = "  A  B\n\n   C  ";
  const { container, rerender } = render(<ProblemStatement text={text} />);
  expect(container.textContent).toBe(text);
  rerender(<ProblemStatement text="   " />);
  expect(screen.getByText("Chưa có mô tả đề bài")).toBeVisible();
});
it("removes empty and duplicate topics but preserves the first spelling", () => {
  expect(
    normalizeMetadata({
      difficulty: "easy",
      topics: ["  Quy   hoạch ", "quy hoạch", " ", "DP"],
    }),
  ).toEqual({ difficulty: "easy", topics: ["Quy hoạch", "DP"] });
  expect(JSON.stringify(normalizeMetadata({ topics: [" "] }))).toBe("{}");
  render(<LabMetadata lab={{}} />);
  expect(screen.getByText("Chưa phân loại")).toBeVisible();
});
