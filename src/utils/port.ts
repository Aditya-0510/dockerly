/** Ports that belong to databases/brokers, never the app itself. */
const DB_PORTS = new Set([5432, 3306, 6379, 27017, 5672, 9200]);

/**
 * Best-effort guess of the default port a server listens on, from its source.
 * Matches patterns like `PORT || 4000`, `PORT ?? 4000`, `listen(4000`, `port=4000`, `":4000"`.
 */
export function guessPort(src: string): number | undefined {
  const patterns = [
    /PORT\s*(?:\|\||\?\?|,)\s*["']?(\d{2,5})/,
    /\.listen\(\s*(\d{2,5})/,
    /\bport\s*[=:]\s*(\d{2,5})\b/i,
    /["']:(\d{2,5})["']/,
  ];
  for (const re of patterns) {
    const m = src.match(re);
    if (m) {
      const n = Number(m[1]);
      if (n > 0 && n < 65536 && !DB_PORTS.has(n)) return n;
    }
  }
  return undefined;
}
