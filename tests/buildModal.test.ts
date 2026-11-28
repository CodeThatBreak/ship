import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";

import { BuildModal } from "@/components/tasks/BuildModal";
import { RUN_MODE } from "@/constants/execution";
import type { LiveTask, TemplateOption } from "@/types/tasks";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
}));

vi.mock("@/components/shared/Modal", async () => {
  const { createElement } = await import("react");
  const Modal = ({ title, children, footer }: { title: string; children: ReactNode; footer: ReactNode }) =>
    createElement(
      "section",
      null,
      createElement("h1", null, title),
      children,
      footer,
    );
  return { Modal };
});

const task: LiveTask = {
  type: "jira",
  id: "1",
  key: "DEV-1",
  summary: "Fix feed",
  description: "",
  status: "Open",
  issueType: "Task",
  priority: "Medium",
  externalUrl: "https://jira.example/DEV-1",
  parentKey: "",
  fields: {},
  raw: {},
};

const templates: TemplateOption[] = [
  {
    id: "tpl-1",
    name: "Demo flow",
    startFields: [
      { key: "hello", label: "Hello", type: "string", required: true },
      { key: "count", label: "Count", type: "number", required: false, default: 0 },
    ],
  },
];

describe("BuildModal Start values", () => {
  it("renders the selected template's contract before the build starts", () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const html = renderToStaticMarkup(
      createElement(
        QueryClientProvider,
        { client: queryClient },
        createElement(BuildModal, {
          task,
          repos: [],
          templates,
          defaultMode: RUN_MODE.CLOUD,
          defaultTemplateId: "tpl-1",
          onClose: () => undefined,
        }),
      ),
    );

    expect(html).toContain("Start values");
    expect(html).toContain('aria-label="Hello"');
    expect(html).toContain('id="start-hello"');
    expect(html).toContain('aria-label="Count"');
    expect(html).toContain('value="0"');
  });
});
