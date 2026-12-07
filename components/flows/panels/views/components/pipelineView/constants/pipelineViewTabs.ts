import { Gauge, ListChecks } from 'lucide-react';
import { PIPELINE_TAB } from '@/components/flows/panels/views/constants/tabs';

export const PIPELINE_VIEW_TABS = [
  { value: PIPELINE_TAB.RUNS, label: 'Result', icon: ListChecks },
  { value: PIPELINE_TAB.USAGE, label: 'Usage', icon: Gauge },
] as const;
