import 'server-only';

import type { Prisma } from '@prisma/client';
import { db } from '../../../db/app';

/**
 * Slug / key allocation for declarative node templates: name → slug, and
 * the first free template-local key variant (`…_local`, `…_localN`).
 * Extracted verbatim from `TemplateStore` (T33).
 */
export class SlugAllocator {
  slugify(name: string): string {
    return (
      name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '') || 'node'
    );
  }

  /**
   * A template-local create's key: the slug when no row owns it, else the
   * first free `…_local` / `…_localN` variant (UNIQUE(key, version) is
   * table-wide). Exhausted variants fall back to the slug — the caller's
   * uniqueness check then reports the collision.
   */
  async freeKeyVariant(slug: string, tx: Prisma.TransactionClient = db.prisma): Promise<string> {
    // `tx` joins the caller's transaction (T26/DF-02): createNodeTemplate runs
    // inside the template-save tx, where a pool read would stall the pool.
    for (let n = 0; n < 500; n++) {
      const key = n === 0 ? slug : n === 1 ? `${slug}_local` : `${slug}_local${n}`;
      if (!(await tx.nodeTemplate.findFirst({ where: { key }, select: { key: true } }))) return key;
    }
    return slug;
  }
}
