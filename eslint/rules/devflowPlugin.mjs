/** @type {import("eslint").Rule.RuleModule} */
export const requireNodejsRuntimeRule = {
  meta: {
    type: 'problem',
    docs: {
      description: 'Require export const runtime = "nodejs" on App Router API route modules',
    },
    schema: [],
    messages: {
      missing:
        'API routes that use the Node runtime (better-sqlite3, lib/) must export `export const runtime = "nodejs";`.',
    },
  },
  create(context) {
    const hasNodejsRuntimeExport = body =>
      body.some(
        statement =>
          statement.type === 'ExportNamedDeclaration' &&
          statement.declaration?.type === 'VariableDeclaration' &&
          statement.declaration.declarations.some(
            decl =>
              decl.id.type === 'Identifier' &&
              decl.id.name === 'runtime' &&
              decl.init?.type === 'Literal' &&
              decl.init.value === 'nodejs'
          )
      );

    return {
      Program(node) {
        if (!hasNodejsRuntimeExport(node.body)) {
          context.report({ node, messageId: 'missing' });
        }
      },
    };
  },
};

/**
 * T34 barrel ratchet (AGENTS.md §2.3). Two shapes:
 * - any import (static, dynamic `import()`, or TS `import()` type) whose
 *   specifier ends in `nodeSharedExports` — the deleted facade must not come
 *   back; import the concrete defining module instead.
 * - a re-export (`export { … } from …` / `export * from …`) in a file directly
 *   under `lib/engine/nodes/shared/` — a new barrel there. Scoped to direct
 *   children only: the sanctioned subdomain facades (`agent/replyEnvelope/
 *   replyEnvelopeExports.ts`, `agent/outputError/outputErrorExports.ts`) live
 *   in subfolders and are unaffected. The arch scan
 *   (`tests/architecture/noNodeSharedBarrel.test.ts`) mirrors both shapes.
 *
 * @type {import("eslint").Rule.RuleModule}
 */
export const noNodeSharedBarrelRule = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Ban the nodeSharedExports barrel import and new re-export barrels directly under lib/engine/nodes/shared (T34)',
    },
    schema: [],
    messages: {
      barrelImport:
        'Do not import `nodeSharedExports` (T34, AGENTS.md §2.3). Import the concrete defining module (e.g. `../shared/nodeSupport`, `../shared/runContext/types/flowContext`) instead.',
      barrelFile:
        'Do not create a re-export barrel directly under `lib/engine/nodes/shared/` (T34, AGENTS.md §2.3). Consumers must import each symbol from its concrete defining module.',
    },
  },
  create(context) {
    const filename = (context.filename ?? '').replaceAll('\\', '/');
    const isDirectSharedFile =
      /\/lib\/engine\/nodes\/shared\/[^/]+\.tsx?$/.test(filename) && !filename.endsWith('.test.ts');
    const isBarrelSpecifier = value => typeof value === 'string' && /(?:^|\/)nodeSharedExports$/.test(value);
    const checkSpecifier = (node, value) => {
      if (isBarrelSpecifier(value)) {
        context.report({ node, messageId: 'barrelImport' });
      }
    };
    return {
      ImportDeclaration(node) {
        checkSpecifier(node, node.source?.value);
      },
      ImportExpression(node) {
        checkSpecifier(node, node.source?.value);
      },
      TSImportType(node) {
        checkSpecifier(node, node.parameter?.value ?? node.argument?.value);
      },
      ExportNamedDeclaration(node) {
        if (isDirectSharedFile && node.source) {
          context.report({ node, messageId: 'barrelFile' });
        }
      },
      ExportAllDeclaration(node) {
        if (isDirectSharedFile) {
          context.report({ node, messageId: 'barrelFile' });
        }
      },
    };
  },
};

export const devflowPlugin = {
  rules: {
    'require-nodejs-runtime': requireNodejsRuntimeRule,
    'no-node-shared-barrel': noNodeSharedBarrelRule,
  },
};
