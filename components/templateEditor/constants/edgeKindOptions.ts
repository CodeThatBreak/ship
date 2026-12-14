/** The loop-back edge kind (spans right-to-left; excluded from auto-layout). */
export const LOOP_EDGE_KIND = 'loop';

/** Edge kinds as labeled options (the kind select's friendly labels). */
export const EDGE_KIND_OPTIONS: Record<string, { label: string; description: string }> = {
  next: {
    label: 'Next',
    description: "Runs the target after the source finishes; its output joins the target's input.",
  },
  loop: {
    label: 'Loop',
    description: "Runs the target again after it finishes, up to the target's retry limit.",
  },
};
