import { beforeAll, describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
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

  it("rejects an entry auto review with no merge request source at save time (E3 — review-standalone-flows.md)", async () => {
    const yaml = `
name: Entry review save test
trigger:
  type: manual
nodes:
  - key: review
    type: builtin/review
    trigger:
      type: auto
`;
    await expect(() => importTemplateYaml(templateStore, yaml, { namePrefix: "e3" })).rejects.toThrow(
      /no merge request source/,
    );
  });

  it("accepts an entry debounced-comments review at save time (E1 — it arms and waits)", async () => {
    const yaml = `
name: Entry debounced review save test
trigger:
  type: manual
nodes:
  - key: review
    type: builtin/review
    trigger:
      type: debounced
      minutes: 10
      wait_for: comments
`;
    const imported = await importTemplateYaml(templateStore, yaml, { namePrefix: "e1" });
    expect(imported.id).toMatch(/^tpl_/);
  });

  it("accepts an entry auto review with wait_for webhook at save time (E4 — the run defers)", async () => {
    const yaml = `
name: Entry webhook review save test
trigger:
  type: manual
nodes:
  - key: review
    type: builtin/review
    trigger:
      type: auto
      wait_for: webhook
`;
    const imported = await importTemplateYaml(templateStore, yaml, { namePrefix: "e4" });
    expect(imported.id).toMatch(/^tpl_/);
  });

  it("accepts an entry auto review fed branchName via input_map at save time (E3 control)", async () => {
    const yaml = `
name: Entry review map save test
trigger:
  type: manual
nodes:
  - key: review
    type: builtin/review
    trigger:
      type: auto
    input_map:
      branchName: trigger.payload.branch
`;
    const imported = await importTemplateYaml(templateStore, yaml, { namePrefix: "e3control" });
    expect(imported.id).toMatch(/^tpl_/);
  });

  it("accepts the SDLC seeded template at save time (its review sits behind the pipeline edge)", async () => {
    const yaml = fs.readFileSync(path.join(process.cwd(), "docs/flow-templates/sdlc-loop.yaml"), "utf8");
    const imported = await importTemplateYaml(templateStore, yaml, { namePrefix: "sdlc-e3" });
    expect(imported.id).toMatch(/^tpl_/);
  });
});
