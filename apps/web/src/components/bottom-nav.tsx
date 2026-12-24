import Link from "next/link";
import { IconHome, IconReceipt, IconSearch, IconUser } from "./icons";

const ITEMS = [
  { label: "Início", href: "/", Icon: IconHome },
  { label: "Busca", href: "/#buscar", Icon: IconSearch },
  { label: "Pedidos", href: "/pedidos", Icon: IconReceipt },
  { label: "Perfil", href: "/perfil", Icon: IconUser },
] as const;

/** Barra inferior do app do cliente. `current` marca a aba ativa. */
export function BottomNav({ current }: { current: (typeof ITEMS)[number]["label"] }) {
  return (
    <nav
      aria-label="Menu principal"
      className="fixed inset-x-0 bottom-0 z-10 mx-auto grid max-w-md grid-cols-4 border-t border-line bg-white pb-[env(safe-area-inset-bottom)] md:border-x"
    >
      {ITEMS.map(({ label, href, Icon }) => {
        const active = label === current;
        return (
          <Link
            key={label}
            href={href}
            aria-current={active ? "page" : undefined}
            className={`flex min-h-16 flex-col items-center justify-center gap-1 text-xs ${
              active ? "font-semibold text-teal" : "text-muted hover:text-ink"
            }`}
          >
            <Icon className="h-6 w-6" />
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
