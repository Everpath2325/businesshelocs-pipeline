/**
 * Only plain in-app paths: one leading "/", no "//" or "\" (which browsers can
 * read as another site), no whitespace or control characters, bounded length.
 */
export const isSafeReturnPath = (p: string | null | undefined): p is string =>
  typeof p === 'string' && p.length < 512 && /^\/(?![/\\])[^\\\s\u0000-\u001f]*$/.test(p);
