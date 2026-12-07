import 'server-only';

/**
 * A gate that failed to parse as `key=value` — the caller drops the block
 * and reports it (never throws a run down).
 */
export const GATE_INVALID = 'invalid' as const;

/** `true`/`false` = the gate's verdict; `'invalid'` = unparseable gate. */
export type GateVerdict = boolean | typeof GATE_INVALID;

/** The derived block-state view's key prefix (`data.<id>` — §3.2). */
const DATA_PREFIX = 'data.';

/** The warning an invalid gate collects on the assembly — editor surface only, never prompt text. */
export const invalidGateWarning = (gate: string, kind: string): string =>
  `invalid gate '${gate}' on a ${kind} block`;

/**
 * Evaluate one declarative gate (run-data-selection.md §3.2/D2) against the
 * node config and the assembly's derived block-state view (`data.<id>`:
 * `true` = the block is riding). Pure and total — an unparseable gate
 * (no `=`, or an empty key/value) yields `GATE_INVALID` instead of throwing.
 *
 *   - `data.<id>` keys compare against the derived block state: the gate
 *     passes when the value is `'true'` and the block rides, or `'false'`
 *     and it is excluded. An id outside the view counts as not riding.
 *   - Any other key is a config lookup: it passes when the config carries
 *     the key and `String(config[key])` equals the gate value — an absent
 *     key never passes.
 */
export const gatePasses = (
  gate: string,
  config: Record<string, unknown>,
  dataState: Readonly<Record<string, boolean>>,
): GateVerdict => {
  const eq = gate.indexOf('=');
  if (eq <= 0 || eq === gate.length - 1) return GATE_INVALID;
  const key = gate.slice(0, eq);
  const value = gate.slice(eq + 1);
  if (key.startsWith(DATA_PREFIX)) {
    const riding = dataState[key.slice(DATA_PREFIX.length)] ?? false;
    return (value === 'true' && riding) || (value === 'false' && !riding);
  }
  return key in config && String(config[key]) === value;
};
