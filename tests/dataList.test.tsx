// @vitest-environment jsdom

import '@/tests/setupDom';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DATA_LIST_FIELD_TYPE } from '@/components/shared/dataList/constants';
import { DataList } from '@/components/shared/dataList/DataList';
import type { DataListField } from '@/components/shared/dataList/types';

afterEach(() => {
  Reflect.deleteProperty(navigator, 'clipboard');
});

describe('DataList', () => {
  it('renders text fields truncated with a title tooltip by default', () => {
    render(<DataList fields={[{ label: 'Name', value: 'a-very-long-value' }]} />);
    const value = screen.getByText('a-very-long-value');
    expect(value.className).toContain('truncate');
    expect(value).toHaveAttribute('title', 'a-very-long-value');
    expect(screen.getByText('Name').tagName).toBe('DT');
  });

  it('hides empty fields by default and shows emptyValue when opted out', () => {
    render(
      <DataList
        fields={[
          { label: 'Missing', value: null },
          { label: 'Blank', value: '' },
          { label: 'Shown', value: null, hideWhenEmpty: false },
          { label: 'Custom empty', value: null, hideWhenEmpty: false, emptyValue: 'n/a' },
          { label: 'Present', value: 'here' },
        ]}
      />
    );
    expect(screen.queryByText('Missing')).toBeNull();
    expect(screen.queryByText('Blank')).toBeNull();
    expect(screen.getByText('Shown')).toBeTruthy();
    expect(screen.getByText('—')).toBeTruthy();
    expect(screen.getByText('n/a')).toBeTruthy();
    expect(screen.getByText('here')).toBeTruthy();
  });

  it('renders nothing when every field is hidden', () => {
    const { container } = render(<DataList fields={[{ label: 'Missing', value: null }]} />);
    expect(container.querySelector('dl')).toBeNull();
  });

  it('renders code fields as mono code', () => {
    render(<DataList fields={[{ label: 'Image', type: DATA_LIST_FIELD_TYPE.CODE, value: 'node:22-alpine' }]} />);
    const code = screen.getByText('node:22-alpine');
    expect(code.tagName).toBe('CODE');
    expect(code.className).toContain('font-mono');
  });

  it('renders internal links against the value by default', () => {
    render(
      <DataList fields={[{ label: 'Email', type: DATA_LIST_FIELD_TYPE.LINK, value: 'a@example.com', href: 'mailto:a@example.com' }]} />
    );
    const link = screen.getByRole('link', { name: 'a@example.com' });
    expect(link).toHaveAttribute('href', 'mailto:a@example.com');
    expect(link).not.toHaveAttribute('target');
  });

  it('renders external links with new-tab attributes and a custom label', () => {
    render(
      <DataList
        fields={[
          {
            label: 'Site',
            type: DATA_LIST_FIELD_TYPE.LINK,
            value: 'https://example.com/very/long/path',
            external: true,
            truncate: false,
            linkLabel: 'Example',
          },
        ]}
      />
    );
    const link = screen.getByRole('link', { name: 'Example' });
    expect(link).toHaveAttribute('href', 'https://example.com/very/long/path');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    expect(link.className).toContain('break-all');
    expect(link).not.toHaveAttribute('title');
  });

  it('renders badge fields with variant and class name', () => {
    render(
      <DataList
        fields={[
          { label: 'Status', type: DATA_LIST_FIELD_TYPE.BADGE, value: 'Authorized', badgeVariant: 'secondary', badgeClassName: 'extra' },
        ]}
      />
    );
    const badge = screen.getByText('Authorized');
    expect(badge.className).toContain('extra');
    expect(badge.className).toContain('bg-secondary');
  });

  it('renders custom fields from render, children, or value', () => {
    const fields: DataListField[] = [
      { label: 'Render', type: DATA_LIST_FIELD_TYPE.CUSTOM, value: 'x', render: () => <span>from-render</span> },
      { label: 'Children', type: DATA_LIST_FIELD_TYPE.CUSTOM, children: <span>from-children</span> },
      { label: 'Value', type: DATA_LIST_FIELD_TYPE.CUSTOM, value: <span>from-value</span> },
    ];
    render(<DataList fields={fields} />);
    expect(screen.getByText('from-render')).toBeTruthy();
    expect(screen.getByText('from-children')).toBeTruthy();
    expect(screen.getByText('from-value')).toBeTruthy();
  });

  it('spans columns in vertical orientation and clamps numeric spans', () => {
    render(
      <DataList
        columns={2}
        fields={[
          { label: 'Wide', value: 'w', span: 'full' },
          { label: 'Too wide', value: 'tw', span: 4 },
          { label: 'Half', value: 'h', span: 1 },
        ]}
      />
    );
    expect(screen.getByText('Wide').closest('div')?.className).toContain('col-span-full');
    expect(screen.getByText('Too wide').closest('div')?.className).toContain('col-span-2');
    expect(screen.getByText('Too wide').closest('div')?.className).not.toContain('col-span-4');
    expect(screen.getByText('Half').closest('div')?.className).not.toContain('col-span');
  });

  it('lays out a horizontal list with a fixed-width label column', () => {
    render(
      <DataList orientation="horizontal" labelWidthClassName="w-40" fields={[{ label: 'Status', value: 'ok' }]} />
    );
    const label = screen.getByText('Status');
    expect(label.className).toContain('w-40');
    expect(label.closest('div')?.className).toContain('flex');
  });

  it('copies string values when copyable', async () => {
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    render(
      <DataList
        fields={[
          { label: 'URL', type: DATA_LIST_FIELD_TYPE.CODE, value: 'https://app.example.com', copyable: true, copyLabel: 'Copy app URL' },
        ]}
      />
    );
    await userEvent.click(screen.getByRole('button', { name: 'Copy app URL' }));
    expect(writeText).toHaveBeenCalledWith('https://app.example.com');
  });
});
