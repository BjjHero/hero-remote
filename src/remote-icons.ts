import brand from './brand.svg?raw';

const shapes = {
  check: '<path d="m5 12 4 4L19 6"/>',
  power: '<path d="M12 3v9M6.4 6.4a8 8 0 1 0 11.2 0"/>',
  settings: '<path d="M10 3h4l.7 2.4 2 .9 2.3-.9 2 3.5-1.7 1.8v2.6l1.7 1.8-2 3.5-2.3-.9-2 .9-.7 2.4h-4l-.7-2.4-2-.9-2.3.9-2-3.5 1.7-1.8v-2.6L3 8.9l2-3.5 2.3.9 2-.9z"/><circle cx="12" cy="12" r="3"/>',
  shift: '<path d="M3 13L12 3l9 10h-5v8H8v-8Z"/>',
  erase: '<path d="M9 5h12v14H9l-7-7zM12 9l6 6m0-6-6 6"/>',
  keyboard: '<rect x="1.5" y="5" width="21" height="14" rx="3"/><path d="M5 9h.01M8.5 9h.01M12 9h.01M15.5 9h.01M19 9h.01M5 12h.01M8.5 12h.01M12 12h.01M15.5 12h.01M19 12h.01M8 15.5h8"/>',
  keypad: '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M8 8h.01M12 8h.01M16 8h.01M8 12h.01M12 12h.01M16 12h.01M8 16h.01M12 16h.01M16 16h.01"/>',
  arrows: '<path d="M10 5l2-2 2 2m-2-2v5m-2 11 2 2 2-2m-2 2v-5M5 10l-2 2 2 2m-2-2h5m11-2 2 2-2 2m2-2h-5"/>',
  up: '<path d="m6 15 6-6 6 6"/>',
  left: '<path d="m15 6-6 6 6 6"/>',
  right: '<path d="m9 6 6 6-6 6"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  back: '<path d="m9 6-5 5 5 5m-5-5h10a5 5 0 0 1 5 5v3"/>',
  home: '<path d="m3 10 9-7 9 7v10h-6v-6H9v6H3z"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  volumeDown: '<path d="M3 9h4l5-4v14l-5-4H3zM16 12h5"/>',
  mute: '<path d="M3 9h4l5-4v14l-5-4H3zM16 9l5 6m0-6-5 6"/>',
  volumeUp: '<path d="M3 9h4l5-4v14l-5-4H3zM16 12h5m-2.5-2.5v5"/>',
  previous: '<path d="M5 5v14m14-14L9 12l10 7z"/>',
  playPause: '<path d="m4 5 10 7-10 7zM17 5v14m4-14v14"/>',
  next: '<path d="M19 5v14M5 5l10 7-10 7z"/>',
};

export function remoteIcon(name: keyof typeof shapes | 'brand'): string {
  if (name === 'brand') return brand;
  return `<svg class="remote-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"
    focusable="false">${shapes[name]}</svg>`;
}
