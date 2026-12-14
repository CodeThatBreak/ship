/** One entry in an `OverlayFormPage`'s section navigation. */
export type OverlayFormNavItem = {
  /** `id` of the `OverlayFormSection` to scroll to. */
  id: string;
  label: string;
  /** Shows the modified dot on the nav entry (unsaved section changes). */
  dirty?: boolean;
};
