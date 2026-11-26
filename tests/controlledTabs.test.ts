import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { ControlledTabs } from "@/components/shared/ControlledTabs";
import { TabsContent } from "@/components/ui/tabs";

const items = [
  { value: "first", label: "First" },
  { value: "second", label: "Second" },
] as const;

const renderTabs = (value: "first" | "second", hideList = false) =>
  renderToStaticMarkup(
    createElement(
      ControlledTabs<"first" | "second">,
      {
        items,
        value,
        onValueChange: () => undefined,
        ariaLabel: "Example sections",
        variant: "line",
        hideList,
      },
      createElement(TabsContent, { value: "first" }, "First panel"),
      createElement(TabsContent, { value: "second" }, "Second panel"),
    ),
  );

describe("ControlledTabs", () => {
  it("renders a named line tablist with real tabpanels", () => {
    const html = renderTabs("first");

    expect(html).toContain('role="tablist"');
    expect(html).toContain('aria-label="Example sections"');
    expect(html).toContain('data-variant="line"');
    expect(html).toContain("sticky top-0");
    expect(html).toContain("z-10");
    expect(html).toContain("bg-background");
    expect((html.match(/role="tab"/g) ?? []).length).toBe(2);
    expect(html).toContain('role="tabpanel"');
    expect(html).toContain("First panel");
    expect(html).not.toContain("Second panel");
  });

  it("uses the controlled value rather than seeding an uncontrolled selection", () => {
    const first = renderTabs("first");
    const second = renderTabs("second");

    expect(first).toContain("First panel");
    expect(first).not.toContain("Second panel");
    expect(second).toContain("Second panel");
    expect(second).not.toContain("First panel");
    expect((second.match(/aria-selected="true"/g) ?? []).length).toBe(1);
  });

  it("can hide the strip while retaining the active panel", () => {
    const html = renderTabs("second", true);

    expect(html).not.toContain('role="tablist"');
    expect(html).toContain('role="tabpanel"');
    expect(html).toContain("Second panel");
  });
});
