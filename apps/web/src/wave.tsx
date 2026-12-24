const CURVE = "M0 62C160 62 250 22 430 22S700 74 860 74 1090 34 1200 34";

/** One gold line along the top of a solid shape. It stretches to fit, and the line keeps its weight. Decoration only. */
export const Wave = ({ className, onNavy }: { className?: string; onNavy?: boolean }) => (
  <svg viewBox="0 0 1200 100" preserveAspectRatio="none" className={className} aria-hidden>
    <path d={`${CURVE}V100H0Z`} className={onNavy ? "fill-white/7" : "fill-navy"} />
    <path d={CURVE} fill="none" stroke="#e0a63a" strokeWidth={onNavy ? 2 : 3} vectorEffect="non-scaling-stroke" />
  </svg>
);
