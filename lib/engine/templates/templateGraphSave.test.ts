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

  it("rejects an entry auto build with no plan source at save time (A4 — build-standalone-flows.md)", async () => {
    const yaml = `
name: Entry build save test
trigger:
  type: manual
nodes:
  - key: build
    type: builtin/build
    trigger:
      type: auto
`;
    await expect(() => importTemplateYaml(templateStore, yaml, { namePrefix: "a4" })).rejects.toThrow(
      /no plan source/,
    );
  });

  it("accepts an entry auto build fed plan via input_map at save time (A4 control)", async () => {
    const yaml = `
name: Entry build map save test
trigger:
  type: manual
nodes:
  - key: build
    type: builtin/build
    trigger:
      type: auto
    input_map:
      plan: trigger.payload.plan
`;
    const imported = await importTemplateYaml(templateStore, yaml, { namePrefix: "a4control" });
    expect(imported.id).toMatch(/^tpl_/);
  });
});
