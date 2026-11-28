import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { JsonArtifact } from "@/components/flows/panels/artifacts/components/JsonArtifact";

const renderJsonArtifact = (content: string): string =>
  renderToStaticMarkup(createElement(JsonArtifact, { artifact: { content, meta: {} } }));

describe("JSON artifact renderer", () => {
  it("renders an interactive dark tree using the app theme tokens", () => {
    const html = renderJsonArtifact(
      JSON.stringify({
        status: "success",
        attempts: 2,
        details: { branch: "feature/json-preview", approved: true },
      }),
    );

    expect(html).toContain('data-usefy-theme="dark"');
    expect(html).toContain('aria-label="JSON artifact"');
    expect(html).toContain("devflow-json-viewer");
    expect(html).toContain("Search keys and values");
    expect(html).toContain("Expand all");
    expect(html).toContain("Collapse all");
    expect(html).toContain("status");
    expect(html).toContain("success");
    expect(html).toContain("details");
    expect(html).toContain("--usefy-json-bg:var(--background)");
    expect(html).toContain("--usefy-json-string:var(--success)");
    expect(html).not.toContain("<pre");
  });

  it("surfaces malformed JSON instead of rendering it as plain text", () => {
    const html = renderJsonArtifact("{ not valid json");

    expect(html).toContain('role="alert"');
    expect(html).toContain("Could not parse the JSON");
    expect(html).not.toContain("<pre");
  });
});
