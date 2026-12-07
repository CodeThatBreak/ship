import { INSTANCE_SURFACE, type InstanceSurface } from '../constants/providers';
import { queryKeys } from '@/constants/queryKeys';

/** Query keys to refresh integration status flags after connect/remove (CR-151). */
export const integrationStatusInvalidations = (surface: InstanceSurface): readonly (readonly string[])[] => {
  if (surface === INSTANCE_SURFACE.HOST) {
    return [queryKeys.settings, queryKeys.gitHosts];
  }
  return [queryKeys.settings, queryKeys.taskProviders];
};
