import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";

import { HomePage } from "../src/HomePage.js";

it("links an administrator directly to class management", () => {
  render(
    <HomePage session={{ token: "", role: "admin", label: "Quản trị" }} />,
  );
  expect(screen.getByRole("link", { name: "Quản lý lớp" })).toHaveAttribute(
    "href",
    "#/admin/classes",
  );
});
