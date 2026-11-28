import { SelectField } from "@/components/ui/formFields/SelectField";
import { RUN_MODE } from "@/constants/execution";
import type { ExecutionMode } from "@/types/tasks";
import { BUILD_MODAL_ACTION } from "../constants/buildModalActions";
import { BUILD_MODAL_FIELDS } from "../constants/buildModalFields";
import { EXECUTION_MODE_OPTIONS } from "../constants/executionModes";
import type { BuildModalSelectionsProps } from "../types/buildModalComponents";
import { repoLabel } from "../utils/repoLabel";

export function BuildModalSelections({
  repos,
  templates,
  repoId,
  templateId,
  executionMode,
  localModeUnavailable,
  onAction,
}: BuildModalSelectionsProps) {
  return (
    <>
      <SelectField
        id={BUILD_MODAL_FIELDS.TEMPLATE.id}
        label={BUILD_MODAL_FIELDS.TEMPLATE.label}
        value={templateId}
        options={templates.map((template) => ({
          value: template.id,
          label: template.name,
        }))}
        onValueChange={(value) =>
          onAction({ type: BUILD_MODAL_ACTION.TEMPLATE_SELECTED, templateId: value })
        }
        placeholder={BUILD_MODAL_FIELDS.TEMPLATE.placeholder}
        triggerClassName="w-full"
      />

      <SelectField
        id={BUILD_MODAL_FIELDS.REPO.id}
        label={BUILD_MODAL_FIELDS.REPO.label}
        value={repoId || null}
        options={repos.map((repo) => ({
          value: repo.id,
          label: repoLabel(repo),
        }))}
        onValueChange={(value) =>
          onAction({ type: BUILD_MODAL_ACTION.REPO_SELECTED, repoId: value })
        }
        placeholder={BUILD_MODAL_FIELDS.REPO.placeholder}
        triggerClassName="w-full"
      />

      <SelectField
        id={BUILD_MODAL_FIELDS.EXECUTION_MODE.id}
        label={BUILD_MODAL_FIELDS.EXECUTION_MODE.label}
        value={executionMode}
        options={EXECUTION_MODE_OPTIONS.map((option) => {
          const localUnavailable =
            option.value === RUN_MODE.LOCAL && localModeUnavailable;

          return {
            value: option.value,
            label: option.label,
            disabled: localUnavailable,
            hint: localUnavailable ? (
              <span className="text-warning">(no local path)</span>
            ) : undefined,
          };
        })}
        onValueChange={(value) =>
          onAction({
            type: BUILD_MODAL_ACTION.EXECUTION_MODE_SELECTED,
            executionMode: value as ExecutionMode,
          })
        }
        triggerClassName="w-full"
      />
    </>
  );
}
