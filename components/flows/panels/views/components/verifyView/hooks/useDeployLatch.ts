'use client';
import { useEffect, useState } from 'react';
import { DEPLOY_SUBMITTED_LATCH_MS } from '../constants/deployment';

/** The click latch: `deployPending` only covers the mutation flight, and
 *  the engine's provisioning signal (phase/status) lands seconds later via
 *  poll — hold the deploying button from the click until the engine takes
 *  over (`settled`: live URL / running preview), or the latch times out
 *  (failed deploy: the Deploy button returns rather than spinning forever). */
export function useDeployLatch(args: { settled: boolean; onDeploy: () => void }) {
  const [deploySubmitted, setDeploySubmitted] = useState(false);

  useEffect(() => {
    if (!deploySubmitted) return;
    if (args.settled) {
      setDeploySubmitted(false);
      return;
    }
    const timer = setTimeout(() => setDeploySubmitted(false), DEPLOY_SUBMITTED_LATCH_MS);
    return () => clearTimeout(timer);
  }, [args.settled, deploySubmitted]);

  const handleDeploy = () => {
    setDeploySubmitted(true);
    args.onDeploy();
  };

  return { deploySubmitted, handleDeploy };
}
