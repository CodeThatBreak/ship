import { APP_ROUTES } from '@/constants/routes';

import { INTEGRATIONS_TAB, type IntegrationsTab } from './tabs';

/** Query key for deep-linking an integrations settings tab. */
export const INTEGRATIONS_TAB_QUERY_KEY = 'tab';

const TAB_VALUES = new Set<string>(Object.values(INTEGRATIONS_TAB));

export function parseIntegrationsTabFromQuery(raw: string | null): IntegrationsTab {
  if (raw && TAB_VALUES.has(raw)) {
    return raw as IntegrationsTab;
  }
  return INTEGRATIONS_TAB.GIT;
}

/** `/settings/integrations`, optionally opening a specific tab. */
export function integrationsSettingsHref(tab?: IntegrationsTab): string {
  const base = APP_ROUTES.SETTINGS_INTEGRATIONS;
  if (!tab || tab === INTEGRATIONS_TAB.GIT) {
    return base;
  }
  const params = new URLSearchParams({ [INTEGRATIONS_TAB_QUERY_KEY]: tab });
  return `${base}?${params.toString()}`;
}