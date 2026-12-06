import { RUN_MODE, type ExecutionMode } from '@/constants/execution';

export const EXECUTION_MODE_OPTIONS: ReadonlyArray<{
  value: ExecutionMode;
  label: string;
}> = [
  { value: RUN_MODE.CLOUD, label: 'Cloud agent' },
  { value: RUN_MODE.LOCAL, label: 'Local (SDK)' },
  { value: RUN_MODE.DRY_RUN, label: 'Dry run (simulated)' },
];
