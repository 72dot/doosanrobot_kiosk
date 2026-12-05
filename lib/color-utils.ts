/**
 * CSS 변수(`var(--color-*)` 또는 `--color-*`) 문자열을 실제 색상값으로 변환합니다.
 * 일반 `#hex` 문자열이면 그대로 반환하고, 해석 실패 시 `fallback`을 반환합니다.
 */
export function resolveCssColor(colorValue?: string | null, fallback = '#ffffff'): string {
  const raw = (colorValue ?? '').trim();
  if (!raw) return fallback;
  const varMatch = raw.match(/^var\(\s*(--[a-zA-Z0-9_-]+)\s*(?:,\s*([^)]+))?\)$/);
  const varName = varMatch ? varMatch[1] : (raw.startsWith('--') ? raw : null);
  if (varName) {
    if (typeof window !== 'undefined') {
      const resolved = getComputedStyle(document.documentElement).getPropertyValue(varName).trim();
      if (resolved) return resolved;
    }
    if (varMatch && varMatch[2]) return varMatch[2].trim();
    return fallback;
  }
  return raw;
}
