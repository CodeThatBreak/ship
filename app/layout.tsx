import './globals.css';
import type { Metadata } from 'next';
import { Pixelify_Sans } from 'next/font/google';

import { LocalApiShell } from '@/loaders/localApiShell';
import { AppProviders } from './providers';
import { TooltipProvider } from '@/components/ui/tooltip';

const brandFont = Pixelify_Sans({
  weight: '400',
  subsets: ['latin'],
  variable: '--font-wordmark',
});

export const metadata: Metadata = {
  title: 'DevFlow: SDLC Cockpit',
  description: 'Single-screen developer SDLC covering Jira, Plan, Build, MR, CI and Review',
};

/** Local API token is per-process; avoid baking it into static prerender output. */
export const dynamic = 'force-dynamic';

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={brandFont.variable}>
      <body>
        <LocalApiShell>
          <AppProviders>
            <TooltipProvider>{children}</TooltipProvider>
          </AppProviders>
        </LocalApiShell>
      </body>
    </html>
  );
}
