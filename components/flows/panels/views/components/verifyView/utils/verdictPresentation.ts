/** The terminal verdict's headline presentation (label + tones) — one
 *  guard-clause derivation instead of JSX nested ternaries. */
export type VerdictPresentationKind = 'passed' | 'failed' | 'missing';

export type VerdictPresentation = {
  kind: VerdictPresentationKind;
  label: string;
  iconClass: string;
  textClass: string;
};

export const verdictPresentationOf = (passed: boolean | null): VerdictPresentation => {
  if (passed === true) {
    return {
      kind: 'passed',
      label: 'Verification passed',
      iconClass: 'text-success',
      textClass: 'text-success',
    };
  }
  if (passed === false) {
    return {
      kind: 'failed',
      label: 'Verification failed',
      iconClass: 'text-destructive',
      textClass: 'text-destructive',
    };
  }
  return {
    kind: 'missing',
    label: 'The run failed without a verdict',
    iconClass: 'text-destructive',
    textClass: 'text-destructive',
  };
};
