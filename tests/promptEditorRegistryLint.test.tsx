// @vitest-environment jsdom

import "@/tests/setupDom";
import { render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { PromptEditor } from "@/components/templateEditor/components/configurator/components/prompt/components/PromptEditor";
import type { RegistryVar } from "@/components/templateEditor/variables";

const REGISTRY: RegistryVar[] = [
  {
    name: "dev.message",
    label: "Developer message",
    description: "the developer's typed feedback",
  },
];

/**
 * The built-in bodies' editor lint (§3.5 via F3.2): registered tokens render
 * clean, unregistered ones join the invalidRefs underline — through the
 * existing decoration affordance, not a second mechanism.
 */
describe("PromptEditor — registry mode", () => {
  it("underlines an unregistered {{token}} with a reason; registered ones stay clean", async () => {
    const { container } = render(
      <PromptEditor
        value={"Body says {{dev.message}} and {{task.summary}}."}
        groups={[]}
        registryVars={REGISTRY}
        onChange={vi.fn()}
      />,
    );

    // the editor mounts asynchronously (immediatelyRender: false)
    await vi.waitFor(() => {
      expect(container.querySelector(".prompt-var")).not.toBeNull();
    });

    const refs = [...container.querySelectorAll(".prompt-var")];
    const registered = refs.find((el) => el.textContent === "{{dev.message}}");
    const unregistered = refs.find((el) => el.textContent === "{{task.summary}}");
    expect(registered).toBeDefined();
    expect(registered?.className).not.toContain("prompt-var-invalid");
    expect(unregistered?.className).toContain("prompt-var-invalid");
    expect(unregistered?.getAttribute("title")).toBe(
      "{{task.summary}} is not a prompt variable of this node",
    );
  });

  it("without registryVars (declarative) no registry lint applies", async () => {
    const { container } = render(
      <PromptEditor
        value="Free prompt {{task.summary}}"
        groups={[]}
        invalidRefs={{ "task.summary": "unknown field" }}
        onChange={vi.fn()}
      />,
    );

    await vi.waitFor(() => {
      expect(container.querySelector(".prompt-var")).not.toBeNull();
    });
    const ref = container.querySelector(".prompt-var");
    expect(ref?.className).toContain("prompt-var-invalid");
    expect(ref?.getAttribute("title")).toBe("unknown field");
  });
});
