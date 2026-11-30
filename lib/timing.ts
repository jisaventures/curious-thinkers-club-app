/** One-line step timings. Never pass tokens, emails, or names into the labels. */
export function startTimer(name: string) {
  const start = performance.now();
  let last = start;
  const parts: string[] = [];
  return {
    mark(label: string) {
      const now = performance.now();
      parts.push(`${label}=${Math.round(now - last)}ms`);
      last = now;
    },
    done() {
      const total = Math.round(performance.now() - start);
      console.info(`[timing] ${name}${parts.length ? ` ${parts.join(" ")}` : ""} total=${total}ms`);
    },
  };
}
