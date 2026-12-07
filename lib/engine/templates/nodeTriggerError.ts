import 'server-only';

/** Typed error for node-trigger parse failures — the canonical trigger parser
 *  (`nodeTrigger.ts`) throws it for any payload violating the trigger contract
 *  (unknown type, bad `minutes`, bad `wait_for`, debounced + approval). The
 *  message is user-facing verbatim, like `YamlTemplateError`. */
export class NodeTriggerError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'NodeTriggerError';
  }
}
