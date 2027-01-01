/** Index a key press moves to in a row or list of `count` items, or undefined when the key does not move. */
export function rove(key: string, index: number, count: number, rtl: boolean, vertical = false): number | undefined {
  const next = vertical ? "ArrowDown" : rtl ? "ArrowLeft" : "ArrowRight";
  const previous = vertical ? "ArrowUp" : rtl ? "ArrowRight" : "ArrowLeft";
  if (key === next) return (index + 1) % count;
  if (key === previous) return (index + count - 1) % count;
  if (key === "Home") return 0;
  if (key === "End") return count - 1;
  return undefined;
}
