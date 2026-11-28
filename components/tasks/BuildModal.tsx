"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Play } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Modal } from "@/components/shared/Modal";
import { Separator } from "@/components/ui/separator";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type {
  ExecutionMode,
  LiveTask,
  RepoSummary,
  TemplateOption,
} from "@/types/tasks";
import {
  prefillStartContractValues,
  validateAgainstContract,
} from "@/types/startContract";
import { RUN_MODE } from "@/constants/execution";
import { useStartBuild } from "./hooks/useStartBuild";
import { StartValuesForm } from "./components/StartValuesForm";
import { StatusBadge } from "./StatusBadge";
import { TypeChip } from "./TypeChip";

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

/**
 * The "Start build" modal: repo/template/execution-mode pick, then the start
 * chain (use-start-build). Mounts fresh per picked task so the selects reset.
 */
export function BuildModal({ task, repos, templates, defaultMode, defaultTemplateId, onClose }: {
  task: LiveTask;
  repos: RepoSummary[];
  templates: TemplateOption[];
  defaultMode: ExecutionMode;
  defaultTemplateId: string;
  onClose: () => void;
}) {
  const [repoId, setRepoId] = useState("");
  const [executionMode, setExecutionMode] = useState<ExecutionMode>(defaultMode);
  const [templateId, setTemplateId] = useState(defaultTemplateId);
  const [startValuesByTemplate, setStartValuesByTemplate] = useState<Record<string, Record<string, unknown>>>({});
  const [startError, setStartError] = useState<string | null>(null);
  const router = useRouter();

  const selectedRepo = repos.find((r) => r.id === repoId);
  const selectedTemplate = templates.find((template) => template.id === templateId);
  const startFields = selectedTemplate ? selectedTemplate.startFields : [];
  const startValues = startValuesByTemplate[templateId] ?? prefillStartContractValues(startFields);
  const start = useStartBuild((flowId) => {
    onClose();
    router.push(`/flows/${flowId}`);
  });

  const setStartValue = (key: string, value: unknown) => {
    setStartValuesByTemplate((current) => {
      const values = current[templateId] ?? prefillStartContractValues(startFields);
      return { ...current, [templateId]: { ...values, [key]: value } };
    });
    setStartError(null);
  };

  const startBuild = () => {
    if (!selectedRepo || start.isPending) return;
    const validation = validateAgainstContract(startFields, startValues);
    if (!validation.ok) {
      setStartError(validation.error);
      return;
    }
    setStartError(null);
    start.mutate({
      task,
      repo: selectedRepo,
      executionMode,
      templateId,
      startValues: validation.values,
    });
  };

  return (
    <Modal
      open
      onClose={onClose}
      title="Start build"
      className="sm:max-w-[520px]"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            onClick={startBuild}
            disabled={!selectedRepo || start.isPending}
          >
            {start.isPending ? (
              <>
                <Loader2 size={13} className="animate-spin" /> Starting…
              </>
            ) : (
              <>
                <Play size={13} /> Start build
              </>
            )}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {/* task summary */}
        <div className="flex items-start gap-2.5">
          <TypeChip task={task} />
          <div className="min-w-0">
            <div className="text-[13.5px] font-medium leading-snug">
              {task.summary}
            </div>
            <div className="mt-1 flex gap-1.5 items-center">
              <StatusBadge status={task.status} />
              {task.priority && (
                <Badge variant="outline" className="text-[11px]">
                  {task.priority}
                </Badge>
              )}
            </div>
          </div>
        </div>

        <Separator />

        {start.error && (
          <Alert variant="destructive">
            <span>{start.error.message}</span>
          </Alert>
        )}

        <Field>
          <FieldLabel htmlFor="flow-template">Flow template</FieldLabel>
          <Select
            value={templateId}
            onValueChange={(value) => {
              if (!value) return;
              setTemplateId(value);
              setStartError(null);
            }}
          >
            <SelectTrigger id="flow-template" className="w-full">
              <SelectValue placeholder="Select template…" />
            </SelectTrigger>
            <SelectContent>
              {templates.map((t) => (
                <SelectItem key={t.id} value={t.id}>
                  {t.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>

        <Field>
          <FieldLabel htmlFor="flow-repo">Repository</FieldLabel>
          <Select value={repoId || null} onValueChange={(v) => v && setRepoId(v)}>
            <SelectTrigger id="flow-repo" className="w-full">
              <SelectValue placeholder="Select repo…" />
            </SelectTrigger>
            <SelectContent>
              {repos.map((r) => (
                <SelectItem key={r.id} value={r.id}>
                  {r.name} — {hostOf(r.cloudUrl)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>

        <Field>
          <FieldLabel htmlFor="flow-execution-mode">Execution mode</FieldLabel>
          <Select
            value={executionMode}
            onValueChange={(v) => v && setExecutionMode(v as ExecutionMode)}
          >
            <SelectTrigger id="flow-execution-mode" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={RUN_MODE.CLOUD}>
                Cloud agent
              </SelectItem>
              <SelectItem value={RUN_MODE.LOCAL} disabled={!selectedRepo?.localPath}>
                Local (SDK)
                {!selectedRepo?.localPath && (
                  <span className="text-warning">(no local path)</span>
                )}
              </SelectItem>
              <SelectItem value={RUN_MODE.DRY_RUN}>
                Dry run (simulated)
              </SelectItem>
            </SelectContent>
          </Select>
        </Field>

        {startError && (
          <Alert variant="destructive">
            <span>{startError}</span>
          </Alert>
        )}

        {startFields.length > 0 && (
          <StartValuesForm
            fields={startFields}
            values={startValues}
            onChange={setStartValue}
          />
        )}
      </div>
    </Modal>
  );
}
