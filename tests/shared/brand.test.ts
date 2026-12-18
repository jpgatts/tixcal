// @vitest-environment happy-dom

import { describe, expect, it } from 'vitest';
import { BRAND_COLORS, createTixeoBadgeSvg, createTixeoRosaceSvg, initialsFor } from '../../src/shared/brand';

describe('initialsFor', () => {
  it('uses first and last words of fullName', () => {
    expect(initialsFor('Camille Laurent', 'camille@exemple.fr')).toBe('CL');
    expect(initialsFor('Jean-Philippe Dupont')).toBe('JD');
  });

  it('handles single-word names and falls back to email local part', () => {
    expect(initialsFor('Alice')).toBe('AL');
    expect(initialsFor(undefined, 'camille.laurent@exemple.fr')).toBe('CL');
    expect(initialsFor('', 'admin@tixeo.com')).toBe('AD');
  });

  it('defaults to TX when neither name nor username is present', () => {
    expect(initialsFor()).toBe('TX');
    expect(initialsFor('   ', '')).toBe('TX');
  });
});

describe('createTixeoRosaceSvg', () => {
  it('renders 5 silhouettes (3 orange, 2 secondary) with accessible hidden attributes', () => {
    const svg = createTixeoRosaceSvg({
      className: 'icon-size-4',
      size: 16,
      secondaryFill: 'currentColor',
    });
    expect(svg.tagName.toLowerCase()).toBe('svg');
    expect(svg.getAttribute('aria-hidden')).toBe('true');
    expect(svg.getAttribute('class')).toBe('icon-size-4');
    expect(svg.getAttribute('width')).toBe('16');
    const people = svg.querySelectorAll('g[transform^="rotate"]');
    expect(people).toHaveLength(5);
    const fills = [...people].map((node) => node.getAttribute('fill'));
    expect(fills.filter((fill) => fill === BRAND_COLORS.orange)).toHaveLength(3);
    expect(fills.filter((fill) => fill === 'currentColor')).toHaveLength(2);
  });
});

describe('createTixeoBadgeSvg', () => {
  it('renders the calendar casing with the 5-person white/orange rosace', () => {
    const svg = createTixeoBadgeSvg({ className: 'brand-logo', size: 30 });
    expect(svg.tagName.toLowerCase()).toBe('svg');
    expect(svg.getAttribute('class')).toBe('brand-logo');
    expect(svg.getAttribute('width')).toBe('30');
    expect(svg.getAttribute('height')).toBe('30');
    expect(svg.querySelectorAll('rect')).toHaveLength(4);
    const people = svg.querySelectorAll('g[transform^="rotate"]');
    expect(people).toHaveLength(5);
    const fills = [...people].map((node) => node.getAttribute('fill'));
    expect(fills.filter((fill) => fill === BRAND_COLORS.orange)).toHaveLength(3);
    expect(fills.filter((fill) => fill === BRAND_COLORS.white)).toHaveLength(2);
  });
});
