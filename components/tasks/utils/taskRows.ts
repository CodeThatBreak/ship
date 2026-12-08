import type { LiveTask } from '@/types/tasks';
import type { TaskTableRow } from '../types/taskRow';

const NO_COLLAPSED: ReadonlySet<string> = new Set();

/**
 * Flattens the sub-task tree into parent-first rows carrying their depth and
 * whether they have children. Collapsed parents keep their own row but skip
 * their descendants. Tasks whose parent is filtered out (or missing) stay
 * top-level; a cycle guard keeps every task rendered exactly once.
 */
export function flattenTaskRows(
  tasks: readonly LiveTask[],
  collapsedKeys: ReadonlySet<string> = NO_COLLAPSED
): TaskTableRow[] {
  const byKey = new Map(tasks.map(task => [task.key, task]));
  const childrenByParent = new Map<string, LiveTask[]>();
  const roots: LiveTask[] = [];

  for (const task of tasks) {
    if (task.parentKey && byKey.has(task.parentKey)) {
      const children = childrenByParent.get(task.parentKey);
      if (children) children.push(task);
      else childrenByParent.set(task.parentKey, [task]);
    } else {
      roots.push(task);
    }
  }

  const rows: TaskTableRow[] = [];
  const seen = new Set<string>();

  /** Mark a subtree as handled so the cycle fallback below can't re-add the
   *  descendants of a collapsed parent. */
  const markSubtreeSeen = (task: LiveTask) => {
    if (seen.has(task.key)) return;
    seen.add(task.key);
    for (const child of childrenByParent.get(task.key) ?? []) markSubtreeSeen(child);
  };

  const visit = (task: LiveTask, depth: number) => {
    if (seen.has(task.key)) return;
    seen.add(task.key);
    const children = childrenByParent.get(task.key) ?? [];
    rows.push({ task, depth, hasChildren: children.length > 0 });
    if (collapsedKeys.has(task.key)) {
      for (const child of children) markSubtreeSeen(child);
      return;
    }
    for (const child of children) visit(child, depth + 1);
  };

  for (const root of roots) visit(root, 0);
  // cycle leftovers never reached a root: render them flat rather than drop them
  for (const task of tasks) visit(task, 0);

  return rows;
}
