import type { ReactNode } from 'react';
import type { TABLE_SCREEN_HEADER_ACTION_VARIANT } from '../constants/header';

export type TableScreenHeaderActionVariant =
  (typeof TABLE_SCREEN_HEADER_ACTION_VARIANT)[keyof typeof TABLE_SCREEN_HEADER_ACTION_VARIANT];

/** One action rendered at the right of the header band. */
export type TableScreenHeaderAction = {
  id: string;
  /** Button text; also the accessible name when the variant is `icon`. */
  label: string;
  icon: ReactNode;
  onClick: () => void;
  /** `icon` renders an icon-only button (default), `button` renders icon + text. */
  variant?: TableScreenHeaderActionVariant;
  disabled?: boolean;
};

export type TableScreenHeaderProps = {
  title: string;
  description?: ReactNode;
  /** Controlled search input shown on the right of the header band.
   *  Provide `onSearchChange` to render it. */
  searchValue?: string;
  onSearchChange?: (value: string) => void;
  searchPlaceholder?: string;
  /** Extra actions on the right of the search input. */
  actions?: readonly TableScreenHeaderAction[];
};
