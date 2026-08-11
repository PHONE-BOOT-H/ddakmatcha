/** 가는 선 아이콘. 굵은 아이콘 세트를 끌어오는 대신 필요한 여덟 개만 직접 그린다. */
const P = {
  calendar: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M8 3v4M16 3v4M3 10h18"/>',
  pin: '<path d="M12 21s7-6.2 7-11a7 7 0 1 0-14 0c0 4.8 7 11 7 11Z"/><circle cx="12" cy="10" r="2.4"/>',
  plane: '<path d="M10.2 20.4 12 15.8l6.4 1.6a1.2 1.2 0 0 0 1.4-1.6l-2-4.6 2.5-2.5a2 2 0 0 0-2.8-2.8l-2.5 2.5-4.6-2a1.2 1.2 0 0 0-1.6 1.4l1.6 6.4-4.6 1.8a1 1 0 0 0-.2 1.7l2.6 1.9 1.9 2.6a1 1 0 0 0 1.7-.2Z"/>',
  train: '<rect x="5" y="3" width="14" height="13" rx="4"/><path d="M5 10h14M8.5 20 6 23M15.5 20 18 23M9 16.5h.01M15 16.5h.01"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.6-3.6"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  arrow: '<path d="M5 12h13M13 6.5 18.5 12 13 17.5"/>',
  chevron: '<path d="M9 5.5 15.5 12 9 18.5"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5.3l3.4 2"/>',
  alert: '<path d="M12 3.8 2.9 19.4a1.3 1.3 0 0 0 1.1 2h16a1.3 1.3 0 0 0 1.1-2Z"/><path d="M12 9.5v4.2M12 17.2h.01"/>',
  share: '<path d="M12 15V4M8.5 7.5 12 4l3.5 3.5"/><path d="M5 13v5.5a1.5 1.5 0 0 0 1.5 1.5h11a1.5 1.5 0 0 0 1.5-1.5V13"/>',
  chat: '<path d="M20.5 12.2c0 4-3.8 7.2-8.5 7.2a10 10 0 0 1-2.6-.3L4.5 21l1.3-3.6A6.8 6.8 0 0 1 3.5 12.2C3.5 8.2 7.3 5 12 5s8.5 3.2 8.5 7.2Z"/><path d="M9 12h.01M12 12h.01M15 12h.01"/>',
};

export const ico = (name, cls = "") =>
  `<svg class="ico ${cls}" viewBox="0 0 24 24" aria-hidden="true">${P[name] || ""}</svg>`;

/** 정적 HTML 안의 <i data-ico="train"> 자리를 채운다. */
export function paintIcons(root = document) {
  for (const n of root.querySelectorAll("[data-ico]")) {
    n.outerHTML = ico(n.dataset.ico, n.className);
  }
}
