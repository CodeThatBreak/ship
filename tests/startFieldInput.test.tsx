// @vitest-environment jsdom

import "@/tests/setupDom";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { StartFieldInput } from "@/modules/startContract/components/StartFieldInput";
import { FORM_FIELD_TYPES } from "@/components/ui/formFields/constants/fieldTypes";
import type { StartContractField } from "@/modules/startContract/types";

const field: StartContractField = {
  key: "hello",
  label: "Hello",
  type: "string",
  required: true,
};

describe("StartFieldInput", () => {
  it("associates an inline error with the invalid input", () => {
    render(
      <StartFieldInput
        field={field}
        value=""
        onChange={() => undefined}
        error='missing required value "hello"'
      />,
    );

    const input = screen.getByRole("textbox", { name: "Hello" });
    expect(input).toBeInvalid();
    expect(input).toHaveAccessibleDescription('missing required value "hello"');
    expect(screen.getByRole("alert")).toHaveTextContent(
      'missing required value "hello"',
    );
  });

  it("does not render an error association for a valid input", () => {
    render(
      <StartFieldInput field={field} value="Hello" onChange={() => undefined} />,
    );

    const input = screen.getByRole("textbox", { name: "Hello" });
    expect(input).not.toBeInvalid();
    expect(input).not.toHaveAttribute("aria-describedby");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("emits the contract key with the field value", () => {
    const onChange = vi.fn();
    render(<StartFieldInput field={field} value="" onChange={onChange} />);

    fireEvent.change(screen.getByRole("textbox", { name: "Hello" }), {
      target: { value: "Hello" },
    });

    expect(onChange).toHaveBeenCalledWith("hello", "Hello");
  });

  it.each([
    [FORM_FIELD_TYPES.STRING, "textbox"],
    [FORM_FIELD_TYPES.NUMBER, "spinbutton"],
    [FORM_FIELD_TYPES.BOOLEAN, "checkbox"],
    [FORM_FIELD_TYPES.OBJECT, "textbox"],
    [FORM_FIELD_TYPES.ARRAY, "textbox"],
  ] as const)("renders %s fields through the shared renderer", (type, role) => {
    render(
      <StartFieldInput
        field={{ key: "value", label: "Value", type, required: false }}
        value={type === FORM_FIELD_TYPES.BOOLEAN ? false : ""}
        onChange={() => undefined}
      />,
    );

    expect(screen.getByRole(role, { name: "Value" })).toBeInTheDocument();
  });
});
