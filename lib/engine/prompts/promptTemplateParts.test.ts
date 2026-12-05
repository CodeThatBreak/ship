import { describe, expect, it } from "vitest";

import { prompts } from "./promptLibrary";
import { PROMPT_VARS } from "./vars/promptVars";

/**
 * The editor contract (§3.7): `templateParts` ships the registry metadata
 * the popover and Variables section render (`variableDefs`) and the
 * unrendered run-data blocks (`dataBlocks`), so the UI never re-derives
 * variable copy.
 */
describe("templateParts — the editor payload", () => {
  it("carries the registry metadata for the template's variables", () => {
    const parts = prompts.templateParts("resolve");
    if (!parts) {
      throw new Error("the resolve template must ship editor parts");
    }
    for (const def of parts.variableDefs) {
      const registryDef = PROMPT_VARS[def.name as keyof typeof PROMPT_VARS];
      expect(def).toEqual({
        name: def.name,
        label: registryDef.label,
        description: registryDef.description,
        group: registryDef.group,
        internal: registryDef.internal,
      });
    }
    expect(parts.variableDefs.map((d) => d.name)).toEqual(parts.variables);
  });

  it("ships the unrendered data blocks so the editor can show the full prompt shape", () => {
    // resolve's data blocks: the comments block + the setup note
    const parts = prompts.templateParts("resolve");
    if (!parts) {
      throw new Error("the resolve template must ship editor parts");
    }
    expect(parts.dataBlocks.length).toBeGreaterThan(0);
    for (const block of parts.dataBlocks) {
      expect(block).toMatch(/\{\{/); // unrendered — placeholders intact
    }
    // a body-only template ships none
    const buildParts = prompts.templateParts("build");
    if (!buildParts) {
      throw new Error("the build template must ship editor parts");
    }
    expect(buildParts.dataBlocks).toEqual([]);
  });
});
