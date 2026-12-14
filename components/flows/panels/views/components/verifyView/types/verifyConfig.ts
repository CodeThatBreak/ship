/** The verify node's declared config facts (the author's commands + health
 *  target), read once by the timeline/deployment derivations. */
export type VerifyConfigFacts = {
  installCommand: string | null;
  runCommand: string | null;
  verifyCommand: string | null;
  verifyModel: string | null;
  healthPath: string;
  healthTimeoutMs: number | null;
};
