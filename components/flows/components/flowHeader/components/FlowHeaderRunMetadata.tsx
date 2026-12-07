import { RUN_MODE } from '@/constants/execution';
import {
  FLOW_HEADER_CLASSES,
  FLOW_HEADER_RUN_SUFFIX_PATTERN,
  FLOW_HEADER_TEXT,
  RUN_MODE_ICON,
} from '../constants/flowHeader';
import type { FlowHeaderRunMetadataProps } from '../types/flowHeader';
import { RUN_MODE_LABEL } from '../../../constants/runOverview';
import FlowRunStats from './FlowRunStats';

export default function FlowHeaderRunMetadata({ flow }: FlowHeaderRunMetadataProps) {
  const executionMode = flow.executionMode ?? RUN_MODE.CLOUD;
  const modeLabel = RUN_MODE_LABEL[executionMode] ?? RUN_MODE_LABEL[RUN_MODE.CLOUD];
  const shortModeLabel = modeLabel.replace(FLOW_HEADER_RUN_SUFFIX_PATTERN, '');
  const ModeIcon = RUN_MODE_ICON[executionMode] ?? RUN_MODE_ICON[RUN_MODE.CLOUD];

  return (
    <>
      <span aria-hidden="true" className={FLOW_HEADER_CLASSES.METADATA_SEPARATOR} />
      <div className="hidden items-center gap-4 lg:flex">
        <div className="flex min-w-20 flex-col">
          <span className="text-[10px] leading-4 text-muted-foreground">{FLOW_HEADER_TEXT.ENVIRONMENT}</span>
          <span
            title={modeLabel}
            aria-label={modeLabel}
            className="mt-0.5 inline-flex items-center gap-1.5 text-[13px] font-medium leading-4 text-foreground"
          >
            <ModeIcon aria-hidden="true" className="size-3.5 text-muted-foreground" />
            {shortModeLabel}
          </span>
        </div>

        <span aria-hidden="true" className="h-7 w-px shrink-0 bg-border" />
        <FlowRunStats flow={flow} />
      </div>
    </>
  );
}
