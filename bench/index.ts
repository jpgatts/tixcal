// The bench's index: a link to every state of every page.

import { SCENARIOS, TOASTS } from './scenarios';

function row(about: string, links: readonly (readonly [label: string, href: string])[]): HTMLLIElement {
  const item = document.createElement('li');
  const text = document.createElement('span');
  text.textContent = about;
  item.append(text);
  for (const [label, href] of links) {
    const link = document.createElement('a');
    link.textContent = label;
    link.href = href;
    item.append(link);
  }
  return item;
}

function fill(id: string, rows: readonly HTMLLIElement[]): void {
  document.getElementById(id)?.append(...rows);
}

const states = Object.entries(SCENARIOS);
for (const [id, path] of [
  ['popup', '/entrypoints/popup/index.html'],
  ['welcome', '/entrypoints/welcome/index.html'],
] as const) {
  fill(
    id,
    states.map(([name, scenario]) =>
      row(scenario.about, [
        ['français', `${path}?s=${name}`],
        ['anglais', `${path}?s=${name}&lang=en-US`],
      ]),
    ),
  );
}
fill(
  'toast',
  Object.entries(TOASTS).map(([name, about]) =>
    row(about, [
      ['français', `/bench/toast.html?t=${name}`],
      ['anglais', `/bench/toast.html?t=${name}&lang=en`],
    ]),
  ),
);
