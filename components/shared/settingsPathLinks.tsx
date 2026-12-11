import { APP_ROUTES } from '@/constants/routes';
import {
  integrationsSettingsHref,
} from '@/components/settings/integrations/constants/hrefs';
import { INTEGRATIONS_TAB } from '@/components/settings/integrations/constants/tabs';

import { SettingsBreadcrumb, type SettingsBreadcrumbProps } from './SettingsBreadcrumb';

type PathLinkProps = Omit<SettingsBreadcrumbProps, 'items'>;

/** Settings → Integrations → Harness */
export function SettingsIntegrationsHarnessPath(props: PathLinkProps) {
  return (
    <SettingsBreadcrumb
      items={[
        { label: 'Settings', href: APP_ROUTES.SETTINGS },
        { label: 'Integrations', href: integrationsSettingsHref() },
        { label: 'Harness', href: integrationsSettingsHref(INTEGRATIONS_TAB.HARNESS) },
      ]}
      {...props}
    />
  );
}

/** Settings → Integrations */
export function SettingsIntegrationsPath(props: PathLinkProps) {
  return (
    <SettingsBreadcrumb
      items={[
        { label: 'Settings', href: APP_ROUTES.SETTINGS },
        { label: 'Integrations', href: integrationsSettingsHref() },
      ]}
      {...props}
    />
  );
}

/** Settings → Repositories */
export function SettingsRepositoriesPath(props: PathLinkProps) {
  return (
    <SettingsBreadcrumb
      items={[
        { label: 'Settings', href: APP_ROUTES.SETTINGS },
        { label: 'Repositories', href: APP_ROUTES.SETTINGS_REPOSITORIES },
      ]}
      {...props}
    />
  );
}