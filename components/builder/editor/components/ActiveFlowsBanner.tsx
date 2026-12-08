'use client';
/**
 * The editor's running-flows banner (flow-lifecycle plan §2.2): informational
 * only — flows run the graph snapshot taken at creation, so a structural save
 * is safe while flows are active. Synchronous derived UI off the hydrated
 * detail; no loading state (§2.8).
 */
import { Info } from 'lucide-react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { EDITOR_MESSAGES } from '../constants/editorMessages';

export interface ActiveFlowsBannerProps {
  /** active flows on this template, off the hydrated editor detail */
  activeFlows: number;
}

export function ActiveFlowsBanner({ activeFlows }: ActiveFlowsBannerProps) {
  if (activeFlows <= 0) return null;
  return (
    <div className="px-4 pt-2">
      <Alert className="border-info/30 bg-info/5 text-info" role="status">
        <Info aria-hidden />
        <AlertDescription className="text-foreground">
          {EDITOR_MESSAGES.activeFlowsBanner(activeFlows)}
        </AlertDescription>
      </Alert>
    </div>
  );
}