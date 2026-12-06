import { BUILTIN_HELP, DECLARATIVE_HELP } from '../constants/promptSection';
import type { PromptTemplateSection } from '../types/promptSection';

/** The fallback help copy, per surface (§3.7): built-in bodies take the
 *  registry vocabulary, declarative prompts keep the flow-context wording. */
export function promptFieldHelp(section?: PromptTemplateSection): string {
  return section?.variableDefs?.length ? BUILTIN_HELP : DECLARATIVE_HELP;
}
