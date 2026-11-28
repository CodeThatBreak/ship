import { describe, expect, it } from "vitest";
import { inputFieldNameOk } from "@/components/templateEditor/components/configurator/hooks/useInputMap";
import { StartContractFieldSchema } from "@/modules/startContract/schemas";

const startContractAccepts = (key: string): boolean =>
  StartContractFieldSchema.safeParse({
    key,
    type: "string",
    required: false,
  }).success;

describe("input field names", () => {
  it.each(["camelCase", "branchName", "snake_case", "PascalCase", "_private", "field2"])(
    "accepts %s consistently in input mappings and start contracts",
    (name) => {
      expect(inputFieldNameOk(name)).toBe(true);
      expect(startContractAccepts(name)).toBe(true);
    },
  );

  it.each(["", "2fast", "field-name", "field name", "field.name"])(
    "rejects %s consistently in input mappings and start contracts",
    (name) => {
      expect(inputFieldNameOk(name)).toBe(false);
      expect(startContractAccepts(name)).toBe(false);
    },
  );
});
