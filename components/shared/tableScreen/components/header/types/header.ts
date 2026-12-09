import type { ReactNode } from 'react';
import type { TABLE_SCREEN_HEADER_ACTION_VARIANT } from '../constants/header';
import type { TableScreenChromeAction } from '../../../types/action';

export type TableScreenHeaderActionVariant =
  (typeof TABLE_SCREEN_HEADER_ACTION_VARIANT)[keyof typeof TABLE_SCREEN_HEADER_ACTION_VARIANT];

/**
 * One action rendered at the right of the header band. Pure display config:
 * clicking dispatches `TABLE_SCREEN_ACTION.HEADER_ACTION_CLICKED` with this
 * action's `id` through `onAction`.
 */
export type TableScreenHeaderAction = {
  id: string;
  /** Button text; also the accessible name when the variant is `icon`. */
  label: string;
  icon: ReactNode;
  /** `icon` renders an icon-only button (default), `button` renders icon + text. */
  variant?: TableScreenHeaderActionVariant;
  disabled?: boolean;
};

export type TableScreenHeaderProps = {
  title: string;
  description?: ReactNode;
  /** Controlled search input shown on the right of the header band.
   *  Provided (even empty) to render it; typing dispatches through `onAction`. */
  searchValue?: string;
  searchPlaceholder?: string;
  /** Extra actions on the right of the search input. */
  actions?: readonly TableScreenHeaderAction[];
  /** The single dispatch for search typing and header-action clicks. */
  onAction?: (action: TableScreenChromeAction) => void;
};
