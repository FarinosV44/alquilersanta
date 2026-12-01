/**
 * Decoración navideña original en SVG (sin imágenes externas): guirnalda con luces, hilera de abetos,
 * bolas colgantes y nieve. Todo es decorativo (aria-hidden) y la animación respeta prefers-reduced-motion.
 */

const BULBS = ['#e8423f', '#f3c063', '#4fb06d', '#f7f1e3', '#3f8fd8'];

/** Guirnalda de abeto con bombillas: una tira que se repite a lo ancho. Las luces alternan color con una animación suave. */
const BULB_POS = [
  [22, 14.2],
  [52, 19.6],
  [80, 21],
  [108, 19.6],
  [138, 14.2],
] as const;

function bulbs(colors: readonly string[]) {
  return BULB_POS.map(([x, y], i) => (
    <g key={i} transform={`translate(${x} ${y + 3})`}>
      <rect x="-2.2" y="0" width="4.4" height="3.5" rx="1" fill="#c9a24a" />
      <ellipse cx="0" cy="8.5" rx="3.8" ry="5.4" fill={colors[i % colors.length]} />
      <ellipse cx="-1.2" cy="7" rx="1" ry="1.6" fill="#fff" opacity=".6" />
    </g>
  ));
}

export function Garland({ className = '' }: { className?: string }) {
  return (
    <div className={`garland ${className}`} aria-hidden="true">
      <svg width="100%" height="46" preserveAspectRatio="none">
        <defs>
          <pattern id="garland-tile" width="160" height="46" patternUnits="userSpaceOnUse">
            {/* rama: varias pasadas con trazo discontinuo simulan las agujas del abeto */}
            <path d="M0 8 Q80 34 160 8" fill="none" stroke="#0f281c" strokeWidth="13" strokeLinecap="round" />
            <path d="M0 8 Q80 34 160 8" fill="none" stroke="#1d4733" strokeWidth="16" strokeDasharray="2 3" strokeLinecap="round" />
            <path d="M0 7 Q80 31 160 7" fill="none" stroke="#2f6b4c" strokeWidth="9" strokeDasharray="1.5 4" strokeLinecap="round" />
            <path d="M0 9 Q80 36 160 9" fill="none" stroke="#3d8a5f" strokeWidth="5" strokeDasharray="1 5" strokeLinecap="round" opacity=".8" />
            {[0, 160].map((x) => (
              <g key={x} transform={`translate(${x} 6)`}>
                <path d="M0 0 l-9 -6 v12 z M0 0 l9 -6 v12 z" fill="#b3121f" />
                <circle r="3" fill="#7a0f1a" />
              </g>
            ))}
            {bulbs(BULBS)}
          </pattern>
          <pattern id="garland-tile-b" width="160" height="46" patternUnits="userSpaceOnUse">
            {bulbs([...BULBS.slice(2), ...BULBS.slice(0, 2)])}
          </pattern>
        </defs>
        <rect width="100%" height="46" fill="url(#garland-tile)" />
        <rect className="garland-blink" width="100%" height="46" fill="url(#garland-tile-b)" />
      </svg>
    </div>
  );
}

function Tree({ x, s, tone, star = false, lights = false }: { x: number; s: number; tone: string; star?: boolean; lights?: boolean }) {
  // abeto de tres pisos con base en y=140
  const h = 120 * s;
  const w = 64 * s;
  const y0 = 140 - h;
  return (
    <g transform={`translate(${x} ${y0})`}>
      <rect x={-4 * s} y={h - 10 * s} width={8 * s} height={12 * s} fill="#3b2418" />
      <polygon points={`0,${h * 0.42} ${-w / 2},${h - 8 * s} ${w / 2},${h - 8 * s}`} fill={tone} />
      <polygon points={`0,${h * 0.2} ${-w * 0.4},${h * 0.66} ${w * 0.4},${h * 0.66}`} fill={tone} />
      <polygon points={`0,${h * 0.02} ${-w * 0.28},${h * 0.42} ${w * 0.28},${h * 0.42}`} fill={tone} />
      {lights && (
        <>
          <circle cx={-w * 0.18} cy={h * 0.36} r={2.6 * s} fill="#f3c063" className="twinkle" />
          <circle cx={w * 0.2} cy={h * 0.55} r={2.6 * s} fill="#e8423f" className="twinkle d2" />
          <circle cx={-w * 0.26} cy={h * 0.78} r={2.6 * s} fill="#f7f1e3" className="twinkle d3" />
          <circle cx={w * 0.28} cy={h * 0.84} r={2.6 * s} fill="#f3c063" className="twinkle d1" />
          <circle cx={0} cy={h * 0.62} r={2.6 * s} fill="#4fb06d" className="twinkle d2" />
        </>
      )}
      {star && <path transform={`translate(0 ${h * 0.02}) scale(${s * 0.9})`} d="M0 -11 L3 -3 L11 -3 L5 2 L7 10 L0 5 L-7 10 L-5 2 L-11 -3 L-3 -3 Z" fill="#f3c063" />}
    </g>
  );
}

/** Hilera de abetos como separador de secciones. `fill` es el color de la sección siguiente. */
export function TreeLine({ fill = '#ffffff', className = '' }: { fill?: string; className?: string }) {
  const trees = [
    [30, 0.55, '#16402c'], [95, 0.8, '#1d4733', 1, 1], [165, 0.5, '#24573e'], [230, 1, '#16402c', 1, 1], [300, 0.62, '#1d4733'],
    [370, 0.45, '#24573e'], [430, 0.75, '#16402c', 0, 1], [505, 0.52, '#1d4733'], [570, 0.9, '#24573e', 1, 1], [640, 0.58, '#16402c'],
    [705, 0.42, '#1d4733'], [770, 0.82, '#16402c', 1, 1], [845, 0.55, '#24573e'], [910, 1.05, '#1d4733', 1, 1], [985, 0.5, '#16402c'],
    [1050, 0.7, '#24573e', 0, 1], [1120, 0.45, '#1d4733'], [1185, 0.92, '#16402c', 1, 1], [1260, 0.6, '#24573e'], [1325, 0.78, '#1d4733', 0, 1],
    [1395, 0.5, '#16402c'],
  ] as const;
  return (
    <div className={`treeline ${className}`} aria-hidden="true">
      <svg viewBox="0 0 1440 150" preserveAspectRatio="xMidYMax slice" width="100%" height="100%">
        {trees.map(([x, s, tone, star, lights], i) => (
          <Tree key={i} x={x} s={s} tone={tone} star={!!star} lights={!!lights} />
        ))}
        {/* nieve acumulada que enlaza con la sección siguiente */}
        <path d="M0 136 C120 126 220 142 360 134 S600 126 760 136 S1040 144 1200 132 S1380 130 1440 136 V150 H0 Z" fill={fill} />
      </svg>
    </div>
  );
}

/** Bolas colgando de un hilo, para esquinas de sección. */
export function Baubles({ className = '' }: { className?: string }) {
  const items = [
    { x: 20, len: 40, c: '#b3121f', r: 15 },
    { x: 58, len: 76, c: '#f3c063', r: 12 },
    { x: 92, len: 26, c: '#1d4733', r: 13 },
  ];
  return (
    <svg className={`baubles ${className}`} viewBox="0 0 120 110" width="120" height="110" aria-hidden="true">
      {items.map((b, i) => (
        <g key={i} className={`sway s${i}`} style={{ transformOrigin: `${b.x}px 0px` }}>
          <line x1={b.x} y1="0" x2={b.x} y2={b.len} stroke="#c9a24a" strokeWidth="1.5" />
          <rect x={b.x - 4} y={b.len - 2} width="8" height="6" rx="1.5" fill="#c9a24a" />
          <circle cx={b.x} cy={b.len + 4 + b.r} r={b.r} fill={b.c} />
          <ellipse cx={b.x - b.r * 0.35} cy={b.len + 4 + b.r * 0.6} rx={b.r * 0.28} ry={b.r * 0.18} fill="#fff" opacity=".55" />
        </g>
      ))}
    </svg>
  );
}

/** Copos de nieve suaves (solo CSS). */
export function Snow({ className = '' }: { className?: string }) {
  return (
    <div className={`snow ${className}`} aria-hidden="true">
      {Array.from({ length: 28 }, (_, i) => (
        <i
          key={i}
          style={
            {
              '--x': `${(i * 37) % 100}%`,
              '--s': `${3 + ((i * 7) % 5)}px`,
              '--t': `${9 + ((i * 13) % 9)}s`,
              '--d': `-${(i * 1.7) % 12}s`,
              '--o': `${0.45 + ((i * 3) % 5) / 10}`,
            } as React.CSSProperties
          }
        />
      ))}
    </div>
  );
}
