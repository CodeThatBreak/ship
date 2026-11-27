import { beforeAll, describe, expect, it } from "vitest";
import { assignTestDatabase, resetTestDatabase } from "../../../tests/helpers/testDatabase";

assignTestDatabase();

const { importTemplateYaml } = await import("./templateYaml");
const { templateStore } = await import("./templateStore");

describe("TemplateStore graph structure on save", () => {
  beforeAll(async () => {
    await resetTestDatabase();
  });

  it("rejects a next-edge cycle at save time (CR-062)", async () => {
    const yaml = `
name: Cycle save test
trigger:
  type: manual
nodes:
  - key: a
    type: agent
    config:
      prompt: hi
  - key: b
    type: agent
    config:
      prompt: hi
edges:
  - [a, b]
  - [b, a]
`;
    await expect(() => importTemplateYaml(templateStore, yaml, { namePrefix: "cycle" })).rejects.toThrow(
      /loop edge/,
    );
  });

  it("rejects debounced + wait_for pipeline at save time (H7 — pipeline-external-watch.md)", async () => {
    const yaml = `
name: Debounced pipeline save test
trigger:
  type: manual
nodes:
  - key: pipeline
    type: builtin/pipeline
    trigger:
      type: debounced
      wait_for: pipeline
`;
    await expect(() => importTemplateYaml(templateStore, yaml, { namePrefix: "h7" })).rejects.toThrow(
      /debounced node can only wait for comments/,
    );
  });

  it("accepts auto + wait_for pipeline at save time — only the debounced combination blocks (H7 control)", async () => {
    const yaml = `
name: Auto pipeline save test
trigger:
  type: manual
nodes:
  - key: pipeline
    type: builtin/pipeline
    trigger:
      type: auto
      wait_for: pipeline
`;
    const imported = await importTemplateYaml(templateStore, yaml, { namePrefix: "h7control" });
    expect(imported.id).toMatch(/^tpl_/);
  });
});
