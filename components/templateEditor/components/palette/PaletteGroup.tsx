/**
 * A palette section: the uppercase group label over its rows. The label sits
 * closer to its rows than to the section above (more space above a heading
 * than below it).
 */
import { cn } from '@/lib/utils';
import { PALETTE_SECTION_LABEL } from '../../constants/paletteStyles';

export function PaletteGroup({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="px-2 pb-3 pt-2">
      <div className={cn('px-1.5 pb-1', PALETTE_SECTION_LABEL)}>{title}</div>
      <div className="grid gap-1.5">{children}</div>
    </section>
  );
}
