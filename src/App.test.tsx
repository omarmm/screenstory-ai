import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import App from "./App";

describe("application shell", () => {
  it("shows the honest foundation state without claiming project functionality", () => {
    render(<App />);
    expect(screen.getByRole("heading", { name: "Welcome to Screenstory" })).toBeInTheDocument();
    expect(screen.getByText(/Project creation and recording/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /create project/i })).not.toBeInTheDocument();
  });
});
