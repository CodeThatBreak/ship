import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { JsonViewer } from "@/modules/jsonViewer/components/JsonViewer";

describe("JsonViewer", () => {
  it("applies shared theme tokens and merges caller classes", () => {
    const html = renderToStaticMarkup(
      createElement(JsonViewer, {
        data: { status: "success", attempts: 2 },
        height: 240,
        defaultExpandDepth: 1,
        "aria-label": "Preview JSON",
        className: "overflow-hidden rounded-lg border border-border",
      }),
    );

    expect(html).toContain('data-usefy-theme="dark"');
    expect(html).toContain('aria-label="Preview JSON"');
    expect(html).toContain("devflow-json-viewer");
    expect(html).toContain("overflow-hidden rounded-lg border border-border");
    expect(html).toContain("--usefy-json-bg:var(--background)");
    expect(html).toContain("--usefy-json-string:var(--success)");
    expect(html).toContain("status");
    expect(html).toContain("success");
  });

  it("supports compact previews without toolbar or search", () => {
    const html = renderToStaticMarkup(
      createElement(JsonViewer, {
        data: { ready: true },
        height: "min(18rem, 40vh)",
        defaultExpandDepth: 1,
        "aria-label": "Published variables",
        showToolbar: false,
        showSearch: false,
      }),
    );

    expect(html).toContain('aria-label="Published variables"');
    expect(html).toContain("ready");
    expect(html).not.toContain("Search keys and values");
    expect(html).not.toContain("Expand all");
    expect(html).not.toContain("Collapse all");
  });
});
