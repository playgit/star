export function Sparkline({ values, width = 120, height = 28 }: { values: number[]; width?: number; height?: number }) {
  if (!values.length || values.every((v) => v === 0)) {
    return <div style={{ width, height }} className="flex items-center text-[10px] text-ink-3">no recent activity</div>;
  }
  const max = Math.max(...values);
  const pad = 2;
  const step = (width - pad * 2) / Math.max(values.length - 1, 1);
  const points = values
    .map((v, i) => `${(pad + i * step).toFixed(1)},${(height - pad - (v / max) * (height - pad * 2)).toFixed(1)}`)
    .join(" ");
  return (
    <svg width={width} height={height} aria-label="weekly activity" role="img">
      <polyline points={points} fill="none" stroke="var(--accent)" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}
