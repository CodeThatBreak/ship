'use client';
import { useState } from 'react';
import { FieldDescription, FieldLegend, FieldSet } from '@/components/ui/field';
import { TextAreaField } from '@/components/ui/formFields/TextAreaField';

/** How a worktree gets its dependencies — mapped onto `skipInstall` + `installCommand`. */
export const INSTALL_MODE = {
  AUTO: 'auto',
  CUSTOM: 'custom',
  SKIP: 'skip',
} as const;

export type InstallMode = (typeof INSTALL_MODE)[keyof typeof INSTALL_MODE];

const MONO_INPUT = 'font-mono text-[12px]';
const RADIO_CLASS = 'size-4 shrink-0 cursor-pointer accent-foreground';

/**
 * Install-mode radio group for the repo form (auto-detect / custom command /
 * skip). The mode is component state — not derived from the fields — so
 * picking "Custom command" with an empty command stays selected while the
 * user types; the selection writes through to `skipInstall`/`installCommand`.
 */
export const InstallModeField = ({
  skipInstall,
  installCommand,
  detectedCommand,
  detectedSource,
  onSkipInstallChange,
  onInstallCommandChange,
}: {
  skipInstall: boolean;
  installCommand: string;
  detectedCommand?: string | null;
  detectedSource?: string | null;
  onSkipInstallChange: (value: boolean) => void;
  onInstallCommandChange: (value: string) => void;
}) => {
  const [mode, setMode] = useState<InstallMode>(() =>
    skipInstall ? INSTALL_MODE.SKIP : installCommand.trim() ? INSTALL_MODE.CUSTOM : INSTALL_MODE.AUTO
  );

  const selectMode = (next: InstallMode) => {
    setMode(next);
    switch (next) {
      case INSTALL_MODE.AUTO:
        onSkipInstallChange(false);
        onInstallCommandChange('');
        break;
      case INSTALL_MODE.CUSTOM:
        onSkipInstallChange(false);
        break;
      case INSTALL_MODE.SKIP:
        onSkipInstallChange(true);
        break;
    }
  };

  return (
    <FieldSet>
      <FieldLegend variant="label">Install</FieldLegend>
      <FieldDescription className="-mt-1">
        {detectedSource
          ? `Auto-detected from ${detectedSource} — leave on Auto-detect to use it.`
          : 'Leave on Auto-detect to use detection when a local path is set.'}
      </FieldDescription>

      <div className="grid gap-2.5">
        <label className="flex cursor-pointer items-center gap-2.5 text-sm">
          <input
            type="radio"
            name="repo-install-mode"
            className={RADIO_CLASS}
            checked={mode === INSTALL_MODE.AUTO}
            onChange={() => selectMode(INSTALL_MODE.AUTO)}
          />
          Auto-detect
          {detectedCommand ? <span className="font-mono text-[12px] text-muted-foreground">{detectedCommand}</span> : null}
        </label>

        <div>
          <label className="flex cursor-pointer items-center gap-2.5 text-sm">
            <input
              type="radio"
              name="repo-install-mode"
              className={RADIO_CLASS}
              checked={mode === INSTALL_MODE.CUSTOM}
              onChange={() => selectMode(INSTALL_MODE.CUSTOM)}
            />
            Custom command
          </label>
          {mode === INSTALL_MODE.CUSTOM ? (
            <div className="mt-2.5 pl-[26px]">
              <TextAreaField
                id="repo-install-command"
                label="Custom install command"
                className="[&_[data-slot=field-label]]:sr-only"
                description="Overrides the auto-detected package install in a new worktree."
                placeholder={detectedCommand?.trim() || 'pnpm install --filter web'}
                rows={1}
                inputClassName={MONO_INPUT}
                value={installCommand}
                onChange={onInstallCommandChange}
              />
            </div>
          ) : null}
        </div>

        <label className="flex cursor-pointer items-center gap-2.5 text-sm">
          <input
            type="radio"
            name="repo-install-mode"
            className={RADIO_CLASS}
            checked={mode === INSTALL_MODE.SKIP}
            onChange={() => selectMode(INSTALL_MODE.SKIP)}
          />
          Skip install
        </label>
      </div>
    </FieldSet>
  );
};
