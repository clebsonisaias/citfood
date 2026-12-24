/** Ícones de linha (24px, traço 2) usados na navegação e nas categorias. */
type P = { className?: string };
const base = {
  width: 24,
  height: 24,
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 2,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
  "aria-hidden": true,
};

export const IconHome = (p: P) => (
  <svg {...base} {...p}><path d="M3 10.5 12 3l9 7.5" /><path d="M5 9v11h14V9" /><path d="M10 20v-6h4v6" /></svg>
);
export const IconSearch = (p: P) => (
  <svg {...base} {...p}><circle cx="11" cy="11" r="7" /><path d="m21 21-4.3-4.3" /></svg>
);
export const IconReceipt = (p: P) => (
  <svg {...base} {...p}><path d="M6 3h12v18l-3-2-3 2-3-2-3 2z" /><path d="M9 8h6M9 12h6" /></svg>
);
export const IconUser = (p: P) => (
  <svg {...base} {...p}><circle cx="12" cy="8" r="4" /><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6" /></svg>
);
export const IconPin = (p: P) => (
  <svg {...base} {...p}><path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z" /><circle cx="12" cy="9.5" r="2.5" /></svg>
);
export const IconChevronDown = (p: P) => (
  <svg {...base} {...p}><path d="m6 9 6 6 6-6" /></svg>
);
export const IconArrowLeft = (p: P) => (
  <svg {...base} {...p}><path d="M19 12H5M12 19l-7-7 7-7" /></svg>
);
export const IconClose = (p: P) => (
  <svg {...base} {...p}><path d="M6 6l12 12M18 6 6 18" /></svg>
);
export const IconPlus = (p: P) => (
  <svg {...base} {...p}><path d="M12 5v14M5 12h14" /></svg>
);
export const IconMinus = (p: P) => (
  <svg {...base} {...p}><path d="M5 12h14" /></svg>
);
export const IconBell = (p: P) => (
  <svg {...base} {...p}><path d="M6 9a6 6 0 0 1 12 0c0 6 2 7 2 8H4c0-1 2-2 2-8z" /><path d="M10 21h4" /></svg>
);
export const IconCheck = (p: P) => (
  <svg {...base} {...p}><path d="m5 12 5 5 9-10" /></svg>
);
export const IconCamera = (p: P) => (
  <svg {...base} {...p}><path d="M4 7h3.5L9 4.5h6L16.5 7H20a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1z" /><circle cx="12" cy="13" r="3.5" /></svg>
);

/* Categorias */
export const IconBurger = (p: P) => (
  <svg {...base} {...p}><path d="M4 11a8 6 0 0 1 16 0z" /><path d="M3 14h18" /><path d="M4 17h16v1a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z" /></svg>
);
export const IconPizza = (p: P) => (
  <svg {...base} {...p}><path d="M12 21 3 6c5.5-3.5 12.5-3.5 18 0z" /><circle cx="10" cy="9" r="1" /><circle cx="14" cy="12" r="1" /><circle cx="11.5" cy="15" r="1" /></svg>
);
export const IconBowl = (p: P) => (
  <svg {...base} {...p}><path d="M3 11h18a9 9 0 0 1-18 0z" /><path d="M8 11c0-2 1-3 2-4M13 11c0-2.5 1.5-4 3-5" /></svg>
);
export const IconSushi = (p: P) => (
  <svg {...base} {...p}><ellipse cx="12" cy="8" rx="8" ry="4" /><path d="M4 8v8c0 2.2 3.6 4 8 4s8-1.8 8-4V8" /><ellipse cx="12" cy="8" rx="3" ry="1.5" /></svg>
);
export const IconBox = (p: P) => (
  <svg {...base} {...p}><rect x="3" y="8" width="18" height="12" rx="2" /><path d="M3 12h18M12 8v12M7 4h10l2 4H5z" /></svg>
);
export const IconCake = (p: P) => (
  <svg {...base} {...p}><path d="M4 21V12h16v9" /><path d="M2 21h20" /><path d="M4 16c2 1.5 4 1.5 5.3 0 1.4 1.5 4 1.5 5.4 0 1.3 1.5 3.3 1.5 5.3 0" /><path d="M12 12V8M12 5v.01" /></svg>
);
