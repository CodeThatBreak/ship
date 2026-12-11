import 'server-only';

/** Glob → RegExp; dot-inclusive so `.env*`/`*.rc` reach dotfiles. */
export function globToRegExp(glob: string): RegExp {
  const g = glob.trim().replace(/\/+$/, '');
  let re = '';
  for (let i = 0; i < g.length; i++) {
    const c = g[i];
    if (c === '*') {
      if (g[i + 1] === '*') {
        re += '[\\s\\S]*';
        i++;
        if (g[i + 1] === '/') i++; // "a/**" matches a's children, not "a" itself
      } else {
        re += '[^/]*';
      }
    } else if (c === '?') {
      re += '[^/]';
    } else {
      re += c.replace(/[.+^${}()|[\]\\]/g, '\\$&');
    }
  }
  return new RegExp(`^${re}$`);
}
