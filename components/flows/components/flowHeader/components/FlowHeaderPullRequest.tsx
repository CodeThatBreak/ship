import { GitPullRequest } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { FlowData } from '@/types/flow';
import { FLOW_HEADER_CLASSES, FLOW_HEADER_TEXT } from '../constants/flowHeader';
import type { FlowHeaderPullRequestProps, PullRequestLink } from '../types/flowHeader';

const buildPullRequestLink = (url: string, iid: number | undefined): PullRequestLink => ({
  url,
  title: iid === undefined ? FLOW_HEADER_TEXT.OPEN_PULL_REQUEST : FLOW_HEADER_TEXT.openPullRequestWithIid(iid),
  label: iid === undefined ? FLOW_HEADER_TEXT.OPEN_PR : FLOW_HEADER_TEXT.mergeRequestWithIid(iid),
});

const resolvePullRequestLink = (flow: FlowData): PullRequestLink | undefined => {
  if (flow.mrUrl) {
    return buildPullRequestLink(flow.mrUrl, flow.mrIid);
  }
  if (!flow.branches) {
    return undefined;
  }

  const branch = flow.branches.find(candidate => Boolean(candidate.mrUrl));
  if (!branch || !branch.mrUrl) {
    return undefined;
  }

  return buildPullRequestLink(branch.mrUrl, branch.mrIid);
};

export default function FlowHeaderPullRequest({ flow }: FlowHeaderPullRequestProps) {
  const pullRequest = resolvePullRequestLink(flow);
  if (!pullRequest) {
    return null;
  }

  return (
    <>
      <span aria-hidden="true" className={FLOW_HEADER_CLASSES.METADATA_SEPARATOR} />
      <Button
        size="sm"
        aria-label={pullRequest.title}
        title={pullRequest.title}
        render={<a href={pullRequest.url} target="_blank" rel="noopener noreferrer" />}
        className="h-8 w-8 gap-2 rounded-lg border border-success/30 bg-success/10 px-0 text-xs font-semibold text-success hover:border-success/40 hover:bg-success/15 focus-visible:ring-success/30 active:translate-y-0 sm:w-auto sm:px-3"
      >
        <GitPullRequest aria-hidden="true" className="size-3.5" />
        <span className="hidden sm:inline">{pullRequest.label}</span>
      </Button>
    </>
  );
}
