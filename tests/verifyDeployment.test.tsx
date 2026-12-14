// @vitest-environment jsdom

import '@/tests/setupDom';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { VerifyDeployment } from '@/components/flows/panels/views/components/verifyView/components/deployment/VerifyDeployment';
import type { DeploymentFacts } from '@/components/flows/panels/views/components/verifyView/types/deployment';

const FACTS: DeploymentFacts = {
  deployed: true,
  urlLive: true,
  url: 'https://app.example.com',
  image: 'node:22-alpine',
  container: 'sandbox-1',
  containerPort: 3000,
  cpus: 2,
  memoryMb: 2048,
  runCommand: 'npm run start',
  phase: null,
  startedAt: null,
  error: null,
};

describe('VerifyDeployment', () => {
  it('renders the live URL as a full-span external copyable link above the facts', () => {
    render(
      <VerifyDeployment
        facts={FACTS}
        status="running"
        deployAction={null}
        previewLive={false}
        deployPending={false}
        onDeploy={() => {}}
        onStopPreview={() => {}}
      />
    );
    const link = screen.getByRole('link', { name: 'https://app.example.com' });
    expect(link).toHaveAttribute('target', '_blank');
    expect(screen.getByText('Running at')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Copy app URL' })).toBeTruthy();
    expect(screen.getByText('Image')).toBeTruthy();
    expect(screen.getByText('node:22-alpine').tagName).toBe('CODE');
    expect(screen.getByText('2 CPUs')).toBeTruthy();
    expect(screen.getByText('2 GB')).toBeTruthy();
    expect(screen.getByText('Start command').closest('div')?.className).toContain('col-span-full');
    expect(screen.queryByText('Deploy started')).toBeNull();
  });

  it('renders a failed sandbox row\u2019s provisioning error as a full-span field', () => {
    render(
      <VerifyDeployment
        facts={{ ...FACTS, urlLive: false, error: 'docker daemon unreachable' }}
        status="failed"
        deployAction={null}
        previewLive={false}
        deployPending={false}
        onDeploy={() => {}}
        onStopPreview={() => {}}
      />
    );
    expect(screen.getByText('Sandbox error')).toBeTruthy();
    expect(screen.getByText('docker daemon unreachable')).toBeTruthy();
  });

  it('renders a torn-down URL as plain code, not a link', () => {
    render(
      <VerifyDeployment
        facts={{ ...FACTS, urlLive: false }}
        status={null}
        deployAction={null}
        previewLive={false}
        deployPending={false}
        onDeploy={() => {}}
        onStopPreview={() => {}}
      />
    );
    expect(screen.queryByRole('link', { name: 'https://app.example.com' })).toBeNull();
    expect(screen.getByText('Ran at')).toBeTruthy();
    expect(screen.getByText('https://app.example.com').tagName).toBe('CODE');
  });

  it('puts the deploy button in the header, showing spinner + phase text while deploying', () => {
    render(
      <VerifyDeployment
        facts={{ ...FACTS, urlLive: false, url: null, phase: 'pull' }}
        status="provisioning"
        deployAction={{ label: 'Deploy', hint: 'Preview only.' }}
        previewLive={false}
        deployPending={false}
        onDeploy={() => {}}
        onStopPreview={() => {}}
      />
    );
    const spinner = screen.getByRole('button', { name: 'Deploying · Pulling image…' });
    expect(spinner).toBeDisabled();
    expect(spinner.querySelector('svg')?.getAttribute('class')).toContain('animate-spin');
    expect(screen.queryByRole('button', { name: 'Deploy' })).toBeNull();
  });

  it('latches the deploying button from the click until the sandbox settles running', async () => {
    const onDeploy = vi.fn();
    const idle = (
      <VerifyDeployment
        facts={{ ...FACTS, urlLive: false, url: null }}
        status={null}
        deployAction={{ label: 'Deploy', hint: 'Preview only.' }}
        previewLive={false}
        deployPending={false}
        onDeploy={onDeploy}
        onStopPreview={() => {}}
      />
    );
    const { rerender } = render(idle);
    const deployButton = screen.getByRole('button', { name: 'Deploy' });
    await userEvent.click(deployButton);
    expect(onDeploy).toHaveBeenCalledOnce();
    // the mutation resolves and the engine has not signalled yet — no flicker back to Deploy
    expect(screen.getByRole('button', { name: 'Deploying…' })).toBeDisabled();
    // the same DOM node across the label change, so its width can animate (FLIP)
    expect(screen.getByRole('button', { name: 'Deploying…' })).toBe(deployButton);
    expect(screen.queryByRole('button', { name: 'Deploy' })).toBeNull();

    rerender(
      <VerifyDeployment
        facts={{ ...FACTS, urlLive: false, url: null }}
        status="running"
        deployAction={null}
        previewLive={true}
        deployPending={false}
        onDeploy={onDeploy}
        onStopPreview={() => {}}
      />
    );
    expect(screen.getByRole('button', { name: 'Stop preview' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Deploying…' })).toBeNull();
  });

  it('shows the deploy button (labelled, hint as title) in the header when idle', () => {
    render(
      <VerifyDeployment
        facts={{ ...FACTS, urlLive: false, url: null }}
        status={null}
        deployAction={{ label: 'Deploy', hint: 'Preview only.' }}
        previewLive={false}
        deployPending={false}
        onDeploy={() => {}}
        onStopPreview={() => {}}
      />
    );
    const deploy = screen.getByRole('button', { name: 'Deploy' });
    expect(deploy).toHaveAttribute('title', 'Preview only.');
    expect(deploy).not.toBeDisabled();
  });
});
