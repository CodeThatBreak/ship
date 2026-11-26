import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { VersionTabs } from "@/components/flows/panels/artifacts/components/VersionTabs";
import { FLOW_STATUS } from "@/constants/flow";

describe("VersionTabs", () => {
  it("exposes its selector semantics and selected version", () => {
    const html = renderToStaticMarkup(
      createElement(VersionTabs, {
        arts: [
          { id: "v1", version: 1, status: FLOW_STATUS.DONE },
          { id: "v2", version: 2, status: FLOW_STATUS.APPROVED },
        ],
        sel: "v2",
        onSel: () => undefined,
      }),
    );

    expect(html).toContain('role="group"');
    expect(html).toContain('aria-label="Artifact versions"');
    expect(html).toContain('aria-pressed="false"');
    expect(html).toContain('aria-pressed="true"');
    expect((html.match(/aria-pressed="true"/g) ?? []).length).toBe(1);
  });
});
