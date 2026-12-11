import { describe, expect, it } from 'vitest';

import {
  integrationsSettingsHref,
  parseIntegrationsTabFromQuery,
} from '@/components/settings/integrations/constants/hrefs';
import { INTEGRATIONS_TAB } from '@/components/settings/integrations/constants/tabs';
import { APP_ROUTES } from '@/constants/routes';

describe('integrationsSettingsHref', () => {
  it('omits the tab query for git (default)', () => {
    expect(integrationsSettingsHref()).toBe(APP_ROUTES.SETTINGS_INTEGRATIONS);
    expect(integrationsSettingsHref(INTEGRATIONS_TAB.GIT)).toBe(APP_ROUTES.SETTINGS_INTEGRATIONS);
  });

  it('includes the tab query for non-default tabs', () => {
    expect(integrationsSettingsHref(INTEGRATIONS_TAB.HARNESS)).toBe(
      `${APP_ROUTES.SETTINGS_INTEGRATIONS}?tab=harness`
    );
  });
});

describe('parseIntegrationsTabFromQuery', () => {
  it('parses known tabs and falls back to git', () => {
    expect(parseIntegrationsTabFromQuery('harness')).toBe(INTEGRATIONS_TAB.HARNESS);
    expect(parseIntegrationsTabFromQuery('nope')).toBe(INTEGRATIONS_TAB.GIT);
    expect(parseIntegrationsTabFromQuery(null)).toBe(INTEGRATIONS_TAB.GIT);
  });
});