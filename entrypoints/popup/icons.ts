// Icons are static markup owned by the extension.
export function icon(name: keyof typeof ICONS, className = 'icon'): SVGSVGElement {
  const template = document.createElement('template');
  template.innerHTML = ICONS[name].replace('<svg ', `<svg class="${className}" aria-hidden="true" `);
  return template.content.firstElementChild as SVGSVGElement;
}

const stroke = 'fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"';

const ICONS = {
  logo: `<svg viewBox="0 0 64 64"><rect x="0.5" y="0.5" width="63" height="63" rx="14" fill="#0F0F0F" stroke="#2A2A2A"/><polyline class="logo-path" points="15,32 27,44 49,20" fill="none" stroke="#F5F5F5" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/><circle class="logo-node" cx="15" cy="32" r="5.5" fill="#0F0F0F" stroke="#F5F5F5" stroke-width="4"/><circle class="logo-node" cx="27" cy="44" r="5.5" fill="#0F0F0F" stroke="#F5F5F5" stroke-width="4"/><circle class="logo-head" cx="49" cy="20" r="7" fill="#FFA116"/></svg>`,
  branch: `<svg viewBox="0 0 16 16" ${stroke}><circle cx="4.5" cy="3.5" r="1.5"/><circle cx="4.5" cy="12.5" r="1.5"/><circle cx="11.5" cy="5" r="1.5"/><path d="M4.5 5v6M11.5 6.5c0 3-7 2-7 4.5"/></svg>`,
  sliders: `<svg viewBox="0 0 16 16" ${stroke}><path d="M2.5 4.5h6M11.5 4.5h2M2.5 11.5h2M7.5 11.5h6"/><circle cx="10" cy="4.5" r="1.5"/><circle cx="6" cy="11.5" r="1.5"/></svg>`,
  back: `<svg viewBox="0 0 16 16" ${stroke}><path d="M10 3.5L5.5 8l4.5 4.5"/></svg>`,
  arrow: `<svg viewBox="0 0 16 16" ${stroke}><path d="M3 8h10M9 4l4 4-4 4"/></svg>`,
  external: `<svg viewBox="0 0 16 16" ${stroke}><path d="M6 3.5H3.5v9h9V10M9 3h4v4M13 3L7.5 8.5"/></svg>`,
  check: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path class="check-path" d="M3.5 8.5l3 3 6-7"/></svg>`,
  lock: `<svg viewBox="0 0 16 16" ${stroke}><rect x="3.5" y="7" width="9" height="6.5" rx="1.5"/><path d="M5.5 7V5a2.5 2.5 0 015 0v2"/></svg>`,
  retry: `<svg viewBox="0 0 16 16" ${stroke}><path d="M13 8a5 5 0 11-1.5-3.5M13 2.5V5h-2.5"/></svg>`,
  eye: `<svg viewBox="0 0 16 16" ${stroke}><path d="M1.5 8S4 3.5 8 3.5 14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8z"/><circle cx="8" cy="8" r="2"/></svg>`,
  github: `<svg viewBox="0 0 16 16" fill="currentColor"><path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27s1.36.09 2 .27c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0016 8c0-4.42-3.58-8-8-8z"/></svg>`,
  key: `<svg viewBox="0 0 16 16" ${stroke}><circle cx="5" cy="11" r="2.5"/><path d="M6.8 9.2L13 3M11 5l1.5 1.5"/></svg>`,
} as const;
