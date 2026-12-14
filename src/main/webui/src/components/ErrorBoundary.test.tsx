import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ErrorBoundary } from "./ErrorBoundary";

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

function Broken(): never {
  throw new Error("boom");
}

it("shows a message instead of a blank page when a child fails to render", () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  render(<ErrorBoundary><Broken /></ErrorBoundary>);
  expect(screen.getByRole("alert").textContent).toContain("boom");
});
