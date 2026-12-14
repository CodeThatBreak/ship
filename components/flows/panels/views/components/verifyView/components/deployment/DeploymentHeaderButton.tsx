'use client';
import { useRef, type ReactNode } from 'react';
import { Loader2, Rocket, Square } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { STOP_PREVIEW_LABEL, STOP_PREVIEW_TITLE } from '../../constants/deployment';
import { useAnimatedWidth } from '../../hooks/useAnimatedWidth';
import type { DeployAction } from '../../types/deployment';

type HeaderAction = {
  label: string;
  icon: ReactNode;
  variant: 'default' | 'outline';
  disabled: boolean;
  onClick: (() => void) | undefined;
  title: string;
};

/** The deployment card's one persistent header button across Deploy /
 *  Deploying… / phase / Stop preview states — its width animates (FLIP)
 *  instead of jumping when the label changes. Guard-clause derivation
 *  (deploying → preview-live → deployable → hidden); renders nothing when
 *  no action applies. */
export function DeploymentHeaderButton(args: {
  deploying: boolean;
  deployingLabel: string;
  previewLive: boolean;
  deployAction: DeployAction | null;
  urlLive: boolean;
  onDeploy: () => void;
  onStopPreview: () => void;
}) {
  const headerAction = headerActionOf(args);
  const headerButtonRef = useRef<HTMLButtonElement>(null);
  useAnimatedWidth(headerButtonRef, headerAction?.label ?? '');

  if (headerAction == null) return null;
  return (
    <Button
      ref={headerButtonRef}
      size="sm"
      variant={headerAction.variant}
      disabled={headerAction.disabled}
      onClick={headerAction.onClick}
      title={headerAction.title}
      aria-label={args.deploying ? headerAction.label : undefined}
    >
      {headerAction.icon} {headerAction.label}
    </Button>
  );
}

function headerActionOf(args: {
  deploying: boolean;
  deployingLabel: string;
  previewLive: boolean;
  deployAction: DeployAction | null;
  urlLive: boolean;
  onDeploy: () => void;
  onStopPreview: () => void;
}): HeaderAction | null {
  if (args.deploying) {
    return {
      label: args.deployingLabel,
      icon: <Loader2 size={13} className="animate-spin" />,
      variant: 'default',
      disabled: true,
      onClick: undefined,
      title: args.deployingLabel,
    };
  }
  if (args.previewLive) {
    return {
      label: STOP_PREVIEW_LABEL,
      icon: <Square size={12} />,
      variant: 'outline',
      disabled: false,
      onClick: args.onStopPreview,
      title: STOP_PREVIEW_TITLE,
    };
  }
  if (args.deployAction == null) return null;
  if (args.urlLive) return null;
  return {
    label: args.deployAction.label,
    icon: <Rocket size={13} />,
    variant: 'default',
    disabled: false,
    onClick: args.onDeploy,
    title: args.deployAction.hint,
  };
}
