import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";

import { LoginPage } from "../src/LoginPage.js";

it("renders the sign-in form with an accessible submit button", () => {
  render(<LoginPage onSignIn={() => undefined} />);

  expect(screen.getByRole("button", { name: "Đăng nhập" })).toBeVisible();
});
