"use client";
import type {
  AddressSnapshot,
  DeliveryQuote,
  LateLimits,
  MealGroup,
  MealRule,
  MenuOption,
  NeighborhoodFee,
  OptionGroup,
  OrderStatus,
  PricedLine,
  PublicUser,
  Shift,
  StoreStatus,
} from "@citfood/shared";
import { formatBRL } from "@citfood/shared";

export const API = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    readonly details: Record<string, unknown> = {},
  ) {
    super(code);
  }
}

export async function api<T>(path: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
  let res: Response;
  const photo = opts.body instanceof Blob ? opts.body : null; // o navegador informa o tipo da imagem
  try {
    res = await fetch(`${API}${path}`, {
      method: opts.method ?? "GET",
      credentials: "include",
      headers: opts.body === undefined || photo ? undefined : { "content-type": "application/json" },
      body: photo ?? (opts.body === undefined ? undefined : JSON.stringify(opts.body)),
    });
  } catch {
    throw new ApiError(0, "OFFLINE");
  }
  const body = res.status === 204 ? null : await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, typeof body?.error === "string" ? body.error : "UNKNOWN", body ?? {});
  return body as T;
}

const MESSAGES: Record<string, string> = {
  OFFLINE: "Sem conexão com o servidor. Verifique a internet e tente de novo.",
  UNAUTHENTICATED: "Sua sessão terminou. Entre de novo para continuar.",
  FORBIDDEN: "Sua conta não tem acesso a esta área.",
  STORE_CLOSED: "Este restaurante está fechado agora. Sua sacola fica guardada para quando ele abrir.",
  STORE_NOT_FOUND: "Este restaurante não está disponível no momento.",
  PRODUCT_UNAVAILABLE: "Um item da sacola acabou ou não sai hoje. Remova-o para continuar.",
  OPTIONS_INVALID: "As opções de um item mudaram. Remova-o e adicione de novo.",
  OUT_OF_RANGE: "Este restaurante não entrega no endereço escolhido. Tente outro endereço.",
  PRICE_CHANGED: "Os preços mudaram enquanto você escolhia. Confira o novo total e confirme.",
  TOO_MANY_OPEN_ORDERS: "Você já tem 3 pedidos em andamento. Espere um deles terminar para pedir de novo.",
  FIRST_ORDER_OPEN: "Seu primeiro pedido ainda está em andamento. Depois que ele for entregue, você pode fazer mais de um ao mesmo tempo.",
  STORE_BUSY: "Este restaurante está com muitos pedidos esperando resposta. Tente de novo em alguns minutos.",
  TOO_MANY_ATTEMPTS: "Muitas senhas erradas nesta conta. Espere 15 minutos e tente de novo.",
  WRONG_PASSWORD: "A senha atual não confere.",
  USER_NOT_FOUND: "Nenhuma conta usa esse e-mail.",
  OWN_ACCOUNT: "Você não pode bloquear nem tirar o acesso da sua própria conta.",
  STORE_CHANGED: "O cadastro do restaurante mudou agora há pouco. Recarregue a página, confira e tente de novo.",
  ADDRESS_NOT_FOUND: "Não achamos essa rua no mapa. Confira o endereço ou, se estiver no local, use “Estou neste endereço agora”.",
  TOO_MANY_ADDRESSES: "Você já tem 10 endereços salvos. Remova um para adicionar outro.",
  GEOCODER_UNAVAILABLE: "A busca de endereços está fora do ar. Tente de novo em instantes ou use “Estou neste endereço agora”.",
  LOCATION_MISMATCH: "A localização do aparelho está longe do endereço escrito. Se você não está lá agora, toque em “Usar o endereço escrito”.",
  CEP_NOT_FOUND: "Não achamos esse CEP. Preencha o endereço à mão.",
  STORE_EXISTS: "Sua conta já tem um restaurante cadastrado.",
  STORE_NOT_ACTIVE: "O restaurante ainda não foi aprovado pela CITmax.",
  EMPTY_MENU: "Cadastre ao menos um item disponível no cardápio antes de abrir.",
  NO_DAILY_MENU: "Publique o cardápio de hoje na aba Marmita do dia antes de abrir.",
  MEAL_GROUP_IN_USE: "Há marmitas que levam este grupo. Tire o grupo delas antes de apagar.",
  MEAL_GROUP_NOT_FOUND: "Um grupo da marmita foi apagado. Recarregue a página e tente de novo.",
  DAY_NOT_EDITABLE: "Este dia já passou. Recarregue a página para ver os dias certos.",
  DOCUMENT_LOCKED: "O CNPJ ou CPF não pode mudar depois da aprovação. Fale com a CITmax.",
  CATEGORY_NOT_EMPTY: "Mova ou apague os itens desta categoria antes de apagá-la.",
  PHOTO_INVALID: "Não conseguimos abrir essa foto. Escolha outra, de preferência em JPG ou PNG.",
  FST_ERR_CTP_BODY_TOO_LARGE: "A foto é grande demais. Escolha uma de até 8 MB.",
  MENU_LIMIT: "O cardápio chegou ao limite de itens.",
  INVALID_TRANSITION: "Este pedido já mudou de situação. Atualizamos a tela.",
  FST_ERR_RATE_LIMIT: "Muitas tentativas seguidas. Espere um minuto e tente de novo.",
};

export function errorMessage(e: unknown): string {
  if (e instanceof ApiError) {
    if (e.code === "BELOW_MINIMUM") return `O pedido mínimo é ${formatBRL(Number(e.details.minOrder))}, sem contar a entrega.`;
    if (e.code === "VALIDATION") {
      const issues = e.details.issues as { message?: string }[] | undefined;
      return issues?.[0]?.message ? `Confira os campos: ${issues[0].message}.` : "Confira os campos e tente de novo.";
    }
    if (MESSAGES[e.code]) return MESSAGES[e.code]!;
    if (e.status === 429) return MESSAGES.FST_ERR_RATE_LIMIT!;
  }
  return "Não foi possível continuar agora. Tente de novo em instantes.";
}

export interface PublicStore {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  category: string;
  photoId: string | null;
  neighborhood: string;
  city: string;
  state: string;
  isOpen: boolean;
  /** Próxima abertura pelos horários, se a loja estiver fechada. */
  opensAt: string | null;
  hours: Shift[] | null;
  minOrder: number;
  etaMinutes: number;
  feeFrom: number;
  delivery: DeliveryQuote | null;
}
export interface MenuProduct {
  id: string;
  categoryId: string;
  name: string;
  description: string | null;
  price: number;
  photoId: string | null;
  available: boolean;
  optionGroups: OptionGroup[];
  /** Marmita: as opções são as comidas de hoje. */
  isMeal?: boolean;
}
export interface MenuCategory {
  id: string;
  name: string;
  products: MenuProduct[];
}
export interface MerchantProduct extends MenuProduct {
  mealRules: MealRule[];
}
export interface MerchantCategory extends MenuCategory {
  products: MerchantProduct[];
}
export interface DailyMenu {
  groups: MealGroup[];
  /** Hoje e os próximos dias; lista vazia = sem cardápio. */
  days: { day: string; itemIds: string[] }[];
  previous: { day: string; itemIds: string[] } | null;
}
export interface SavedAddress extends AddressSnapshot {
  id: string;
}
export interface OrderItemView {
  name: string;
  quantity: number;
  unitPrice: number;
  total: number;
  options: PricedLine["options"];
  notes: string | null;
}
export interface OrderView {
  id: string;
  number: number;
  status: OrderStatus;
  customerName: string;
  customerPhone: string;
  address: AddressSnapshot;
  distanceM: number;
  /** Falso = o mapa não confirmou o endereço; a distância veio só do aparelho do cliente. */
  locationVerified: boolean;
  subtotal: number;
  deliveryFee: number;
  total: number;
  changeFor: number | null;
  etaMinutes: number;
  respondBy: string;
  cancelReason: string | null;
  createdAt: string;
  items: OrderItemView[];
}
/** Pedido no quadro da loja, com os tempos usados no alerta de atraso. */
export interface BoardOrder extends OrderView {
  acceptedAt: string | null;
  stageSince: string;
}
export interface Board {
  isOpen: boolean;
  autoHours: boolean;
  /** O botão está valendo no lugar do horário. */
  manual: boolean;
  changesAt: string | null;
  state: string;
  lateLimits: LateLimits;
  now: string;
  orders: BoardOrder[];
}
export interface OwnStore extends AddressSnapshot {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  category: string;
  phone: string;
  document: string;
  status: StoreStatus;
  photoId: string | null;
  isOpen: boolean;
  minOrder: number;
  etaMinutes: number;
  feeBaseKm: number;
  feeBase: number;
  feePerKm: number;
  maxKm: number;
  hours: Shift[] | null;
  neighborhoodFees: NeighborhoodFee[];
  commissionBps: number;
  updatedAt: string;
}
export type { MenuOption, OptionGroup, PublicUser };
