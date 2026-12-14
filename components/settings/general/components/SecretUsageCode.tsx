import { SECRET_EXAMPLE_NAME } from '../constants';

/**
 * The `{{secrets.NAME}}` interpolation token as a colored code chip, shown
 * with a concrete example name in the secrets help text
 * (e.g. `{{secrets.TEAM_TOKEN}}`).
 */
export const SecretUsageCode = ({ name = SECRET_EXAMPLE_NAME }: { name?: string }) => (
  <code className="whitespace-nowrap rounded-md bg-info/10 px-1.5 py-0.5 font-mono font-medium text-info">
    {`{{secrets.${name}}}`}
  </code>
);
