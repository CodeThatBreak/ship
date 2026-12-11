import { AlertTriangleIcon } from 'lucide-react';

import { SettingsIntegrationsHarnessPath } from '@/components/shared/settingsPathLinks';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';

/**
 * The no-harness advisory: a connected agent harness is what runs a send, so
 * a model pick and a run button are both meaningless without one
 * (Settings → Integrations → Harness).
 */
export default function ChatHarnessWarning() {
  return (
    <Alert className="py-2 mx-2 w-fit shrink-0 border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-50">
      <AlertTriangleIcon />
      <AlertTitle className="text-xs">No agent harness connected</AlertTitle>
      <AlertDescription className="text-xs">
        Add one in{' '}
        <SettingsIntegrationsHarnessPath linkClassName="text-inherit font-medium" /> to pick a model and run agents.
      </AlertDescription>
    </Alert>
  );
}
