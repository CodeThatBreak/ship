import 'server-only';

export enum DepStrategy {
  Clone = 'clone',
  StoreInstall = 'store-install',
  Install = 'install',
  Command = 'command',
  None = 'none',
}
