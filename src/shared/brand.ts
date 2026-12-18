// Shared Tixeo visual mark helpers (navy calendar badge & Tixeo rosette).
// Kept pure DOM-builder / SVG-string so both popup, content script, and toast
// share one single source of truth without external image fetches.

export const BRAND_COLORS = {
  navy: '#2F374B',
  navyLight: '#3D4863',
  orange: '#EE861F',
  orangeHover: '#D97516',
  white: '#FFFFFF',
  success: '#1EA85A',
  error: '#DC2626',
} as const;

const SVG_NS = 'http://www.w3.org/2000/svg';

// Five stylized people around a circular table (Tixeo 2024 mark), centered at (50, 50)
// inside a 100×100 coordinate space.
const PERSON_ANGLES: readonly {
  readonly angle: number;
  readonly accent: boolean;
}[] = [
  { angle: 0, accent: true },
  { angle: 72, accent: false },
  { angle: 144, accent: true },
  { angle: 216, accent: true },
  { angle: 288, accent: false },
];

const PERSON_BODY_PATH =
  'M31.6 21.8 Q30.6 20.4 32.1 19.6 L36.2 17.5 Q37.7 16.8 38.7 18.2 ' +
  'A12.8 12.8 0 0 0 61.3 18.2 Q62.3 16.8 63.8 17.5 L67.9 19.6 ' +
  'Q69.4 20.4 68.4 21.8 L60.2 33.1 Q59.3 34.4 57.8 33.7 ' +
  'A18.2 18.2 0 0 0 42.2 33.7 Q40.7 34.4 39.8 33.1 Z';

function svgEl<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string>,
): SVGElementTagNameMap[K] {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  return el;
}

function rosaceGroup(transform: string, secondaryFill: string): SVGGElement {
  const group = svgEl('g', { transform });
  for (const { angle, accent } of PERSON_ANGLES) {
    const person = svgEl('g', {
      transform: `rotate(${angle} 50 50)`,
      fill: accent ? BRAND_COLORS.orange : secondaryFill,
    });
    person.append(svgEl('circle', { cx: '50', cy: '13.5', r: '9.0' }), svgEl('path', { d: PERSON_BODY_PATH }));
    group.append(person);
  }
  return group;
}

function brandSvgRoot(options: { className?: string; size?: number }): SVGSVGElement {
  const attrs: Record<string, string> = {
    viewBox: '0 0 100 100',
    'aria-hidden': 'true',
    focusable: 'false',
  };
  if (options.className !== undefined && options.className !== '') attrs.class = options.className;
  if (options.size !== undefined) {
    attrs.width = String(options.size);
    attrs.height = String(options.size);
  }
  return svgEl('svg', attrs);
}

/**
 * Builds the 5-person Tixeo rosace SVG element.
 *
 * `secondaryFill` controls the 2 non-orange silhouettes: use `currentColor` inside
 * Proton Calendar's menu so it adapts to Proton's light and dark themes, or
 * `#FFFFFF` on dark navy toast surfaces.
 */
export function createTixeoRosaceSvg(
  options: { className?: string; size?: number; secondaryFill?: string } = {},
): SVGSVGElement {
  const { secondaryFill = 'currentColor' } = options;
  const svg = brandSvgRoot(options);
  svg.append(rosaceGroup('translate(3, 3) scale(0.94)', secondaryFill));
  return svg;
}

/**
 * Builds the full calendar-ecrin Tixeo extension badge (used in the welcome page
 * header, matching the extension icon).
 */
export function createTixeoBadgeSvg(options: { className?: string; size?: number } = {}): SVGSVGElement {
  const svg = brandSvgRoot(options);
  svg.append(
    svgEl('rect', { x: '6', y: '14', width: '88', height: '80', rx: '19', fill: '#232A3B' }),
    svgEl('path', {
      d: 'M6 33 C6 21.5 14.5 14 25 14 H75 C85.5 14 94 21.5 94 33 V35 H6 Z',
      fill: BRAND_COLORS.navyLight,
    }),
    svgEl('rect', {
      x: '7',
      y: '15',
      width: '86',
      height: '78',
      rx: '18',
      fill: 'none',
      stroke: BRAND_COLORS.white,
      'stroke-opacity': '0.18',
      'stroke-width': '2',
    }),
    svgEl('rect', { x: '26', y: '5', width: '10', height: '19', rx: '5', fill: BRAND_COLORS.orange }),
    svgEl('rect', { x: '64', y: '5', width: '10', height: '19', rx: '5', fill: BRAND_COLORS.orange }),
    rosaceGroup('translate(20, 34) scale(0.60)', BRAND_COLORS.white),
  );
  return svg;
}

function twoLetterInitials(parts: readonly string[], fallback: string): string {
  const first = parts.at(0)?.[0];
  const last = parts.length >= 2 ? parts.at(-1)?.[0] : undefined;
  if (first !== undefined && last !== undefined) return `${first}${last}`.toUpperCase();
  return fallback.slice(0, 2).toUpperCase();
}

/** Up to two uppercase initials for the popup account avatar. */
export function initialsFor(fullName?: string, username?: string): string {
  const cleanName = fullName?.trim() ?? '';
  if (cleanName !== '') {
    const parts = cleanName.split(/[\s._-]+/).filter((part) => part !== '');
    return twoLetterInitials(parts, cleanName);
  }
  const cleanUser = username?.trim() ?? '';
  if (cleanUser !== '') {
    const local = cleanUser.split('@')[0] ?? cleanUser;
    const parts = local.split(/[._-]+/).filter((part) => part !== '');
    return twoLetterInitials(parts, local);
  }
  return 'TX';
}
