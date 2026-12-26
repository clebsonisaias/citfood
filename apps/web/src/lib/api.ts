"use client";
import type {
  AddressSnapshot,
  CallKind,
  DeliveryQuote,
  DiningMethod,
  DiningRole,
  GigApplicationStatus,
  GigContract,
  GigRole,
  LateLimits,
  LoyaltyProgram,
  MealGroup,
  MealRule,
  MenuOption,
  NeighborhoodFee,
  OptionGroup,
  OrderStatus,
  Portions,
  PricedLine,
  PublicUser,
  RoundStatus,
  Scheduling,
  Shift,
  SpotKind,
  StaffRole,
  StoreStatus,
  TabTotals,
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
  SLOT_UNAVAILABLE: "Este horário não aceita mais pedidos. Escolha outro horário ou outro dia.",
  DAY_UNAVAILABLE: "Este dia não está mais disponível para agendar. Escolha outro.",
  SCHEDULE_NEEDS_MEAL: "Para agendar, inclua ao menos uma marmita. Outros itens podem ir junto.",
  PLAN_OFF: "Este restaurante não vende mais o plano semanal.",
  PLAN_ACTIVE: "Você já tem um plano em andamento neste restaurante. Ele está em Meus pedidos.",
  PLAN_NOT_FOUND: "Não achamos este plano na sua conta.",
  PLAN_DAY_INVALID: "Este dia não faz parte do plano, ou o plano foi encerrado.",
  PLAN_DAY_USED: "A marmita deste dia do plano já foi pedida.",
  PLAN_ONE_PER_DAY: "O plano leva uma marmita por dia. Para pedir outra igual, faça um pedido à parte.",
  GROUPS_OFF: "Este restaurante não aceita pedido de empresa no momento.",
  GROUP_NOT_FOUND: "Não achamos este pedido. Confira o link com quem enviou.",
  GROUP_CLOSED: "Este pedido já foi fechado e não aceita mais mudanças.",
  GROUP_FULL: "Este pedido chegou ao limite de marmitas.",
  GROUP_EMPTY: "Ninguém incluiu marmita ainda.",
  TOO_MANY_GROUPS: "Você já tem 3 pedidos de empresa abertos. Envie ou cancele um deles.",
  WHATSAPP_UNAVAILABLE: "O envio pelo WhatsApp não está ligado no momento.",
  NO_DELIVERED_ORDER: "O aviso fica disponível depois do primeiro pedido entregue por este restaurante.",
  DINING_OFF: "O atendimento no salão está desligado neste restaurante.",
  TABS_OPEN: "Ainda há comandas abertas. Encerre todas antes de desligar o salão.",
  TAB_CLOSED: "Esta comanda já foi encerrada.",
  TAB_OVERPAID: "O cliente pagou mais do que a conta. Estorne o pagamento e receba de novo o valor certo.",
  SPOT_BUSY: "Já existe uma comanda aberta nessa mesa ou número. Escolha outra ou encerre a que está aberta.",
  SPOT_GONE: "A mesa desta comanda foi apagada, então ela não pode ser reaberta.",
  SPOT_EXISTS: "Esses números já estão cadastrados.",
  SPOT_LIMIT: "O salão chegou ao limite de 400 mesas e comandas.",
  SPOT_NOT_FOUND: "Este código não vale mais. Chame o garçom e avise.",
  STAFF_LIMIT: "A equipe chegou ao limite de 60 pessoas.",
  INVITE_INVALID: "Este convite já foi usado ou venceu. Peça outro ao restaurante.",
  INVITE_OWN_STORE: "Este restaurante é seu: você já tem acesso ao salão. Envie o convite para a pessoa da equipe.",
  METHOD_NOT_ALLOWED: "Neste restaurante, essa forma de pagamento é recebida no caixa.",
  CASHIER_ONLY: "Só o caixa ou o dono pode fazer isso. Peça ajuda no caixa.",
  GIG_NOT_FOUND: "Esta vaga não está mais disponível.",
  GIG_CLOSED: "Esta vaga já foi preenchida, cancelada ou começou.",
  GIG_FULL: "Todas as vagas deste dia já têm gente escolhida. Desfaça uma escolha para trocar.",
  GIG_WITHDRAWN: "Esta pessoa desistiu da vaga.",
  GIG_APPLIED: "Você já se candidatou a esta vaga.",
  GIG_OWN_STORE: "Esta vaga é do seu restaurante.",
  GIG_NEEDS_INVOICE: "Esta vaga pede nota fiscal. Procure uma que aceite pessoa física.",
  GIG_APPLICATIONS_LIMIT: "Você já tem 20 candidaturas esperando resposta. Desista de uma para se candidatar a outra.",
  GIG_DAY_INVALID: "O início precisa ser no futuro e em até 60 dias.",
  GIG_LIMIT: "Seu restaurante já tem 20 vagas abertas. Cancele uma para anunciar outra.",
  INVALID_TRANSITION: "Este pedido já mudou de situação. Atualizamos a tela.",
  FST_ERR_RATE_LIMIT: "Muitas tentativas seguidas. Espere um minuto e tente de novo.",
};

export function errorMessage(e: unknown): string {
  if (e instanceof ApiError) {
    if (e.code === "BELOW_MINIMUM") return `O pedido mínimo é ${formatBRL(Number(e.details.minOrder))}, sem contar a entrega.`;
    if (e.code === "PORTIONS_LEFT") {
      const n = Number(e.details.left);
      return `${n === 1 ? "Resta só 1 porção" : `Restam só ${n} porções`} de ${String(e.details.name)}. Diminua a quantidade ou troque a escolha.`;
    }
    if (e.code === "PAYMENT_OVER") return `Falta só ${formatBRL(Number(e.details.balance))} nesta comanda. Confira o valor.`;
    if (e.code === "TAB_UNPAID") return `Ainda faltam ${formatBRL(Number(e.details.balance))} para encerrar.`;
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
  loyalty: LoyaltyProgram | null;
  etaMinutes: number;
  /** Aceita marmita agendada, mesmo fechada agora. */
  schedules: boolean;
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
  /** Hoje e os próximos dias; lista vazia = sem cardápio. `portions` é o total do dia; `sold`, o que já saiu. */
  days: { day: string; itemIds: string[]; portions: Portions; sold: Portions }[];
  previous: { day: string; itemIds: string[]; portions: Portions } | null;
}
/** O que o cliente pode agendar numa loja. */
export interface StoreSchedule {
  days: { day: string; slots: string[] }[];
  minutes: number[];
  leadMinutes: number;
  groups: boolean;
  planDiscount: number | null;
  planDays: string[];
}
export interface StorePage {
  store: PublicStore;
  menu: MenuCategory[];
  /** Comidas do dia na marmita: vazio = ainda não publicado; null = loja sem marmita. */
  today: { name: string; items: string[] }[] | null;
  /** Porções das comidas que estão acabando, por id da opção. */
  left: Record<string, number>;
  schedule: StoreSchedule | null;
}
export interface PlanView {
  id: string;
  productId: string | null;
  productName: string;
  unitPrice: number;
  fullPrice: number;
  minute: number;
  active: boolean;
  ended: boolean;
  store: { id: string; slug: string; name: string; state: string };
  days: {
    day: string;
    state: "ordered" | "open" | "waiting" | "missed" | "ended";
    order: { id: string; number: number; status: OrderStatus } | null;
    slots: string[];
  }[];
}
export interface GroupEntryView {
  id: string;
  name: string;
  productName: string;
  optionNames: string[];
  quantity: number;
  notes: string | null;
  total: number;
  /** Código do motivo de a marmita não poder mais ir. */
  problem: string | null;
  mine: boolean;
}
export interface GroupView {
  title: string;
  status: "open" | "sent" | "cancelled";
  scheduledFor: string;
  menuDay: string;
  deadline: string;
  acceptsEntries: boolean;
  isOrganizer: boolean;
  orderId: string | null;
  count: number;
  store: { id: string; slug: string; name: string; state: string };
  entries: GroupEntryView[];
}
/** Resumo do que preparar num dia. */
export interface Agenda {
  day: string;
  state: string;
  days: { day: string; orders: number }[];
  items: { name: string; quantity: number }[];
  foods: { group: string; items: { name: string; quantity: number }[] }[];
  slots: { scheduledFor: string | null; orders: number; items: number }[];
  plansWaiting: number;
  plans: { id: string; customerName: string; customerPhone: string | null; productName: string; days: string[]; made: string[] }[];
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
  /** De quem é a marmita, em pedido de empresa. */
  person: string | null;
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
  /** Prêmio de fidelidade usado neste pedido. */
  discount: number;
  total: number;
  changeFor: number | null;
  etaMinutes: number;
  respondBy: string;
  /** Início da janela de entrega; null = o quanto antes. */
  scheduledFor: string | null;
  planId: string | null;
  groupName: string | null;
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
  scheduling: Scheduling | null;
  commissionBps: number;
  updatedAt: string;
}
export type { MenuOption, OptionGroup, PublicUser };

/** Vagas de diária */
export interface Gig {
  id: string;
  role: GigRole;
  contract: GigContract;
  startsAt: string;
  endsAt: string;
  pay: number;
  slots: number;
  meal: boolean;
  transport: boolean;
  needsInvoice: boolean;
  notes: string | null;
  cancelledAt: string | null;
}
type GigStore = Pick<AddressSnapshot, "neighborhood" | "city" | "state"> & { name: string; slug: string };
export type OpenGig = Gig & { left: number; store: GigStore };
export interface MyGigApplication {
  id: string;
  status: GigApplicationStatus;
  gig: Gig;
  store: GigStore;
  contact: { phone: string; street: string; number: string; complement: string | null } | null;
}
export type MerchantGig = Gig & {
  applications: { id: string; name: string; phone: string; issuesInvoice: boolean; experience: string | null; status: GigApplicationStatus; otherDays: number }[];
};

/** Salão */
export interface Spot {
  id: string;
  kind: SpotKind;
  name: string;
}
export interface FloorTab {
  id: string;
  spotId: string | null;
  note: string | null;
  createdAt: string;
  billRequestedAt: string | null;
  total: number;
  balance: number;
  inKitchen: number;
  ready: number;
}
export interface OpenCall {
  id: string;
  spotId: string;
  kind: CallKind;
  presses: number;
  createdAt: string;
}
export interface Floor {
  store: { id: string; name: string; state: string };
  me: { name: string; role: DiningRole; methods: DiningMethod[] };
  serviceBps: number;
  spots: Spot[];
  tabs: FloorTab[];
  calls: OpenCall[];
  buttons: { low: string[]; offline: boolean };
  now: string;
}
export interface TabItem extends Omit<OrderItemView, "person"> {
  id: string;
  cancelled: { by: string; reason: string } | null;
}
export interface TabPayment {
  id: string;
  method: DiningMethod;
  amount: number;
  received: number | null;
  takenByName: string;
  createdAt: string;
  voided: { by: string; reason: string } | null;
}
export interface TabView {
  id: string;
  spot: { id: string | null; kind: SpotKind; name: string };
  note: string | null;
  status: "open" | "closed";
  serviceBps: number;
  billRequestedAt: string | null;
  openedByName: string;
  createdAt: string;
  closedAt: string | null;
  totals: TabTotals;
  rounds: { id: string; status: RoundStatus; sentByName: string; createdAt: string; items: TabItem[] }[];
  payments: TabPayment[];
}
export interface KitchenRound {
  id: string;
  tabId: string;
  status: RoundStatus;
  spotKind: SpotKind;
  spotName: string;
  note: string | null;
  sentByName: string;
  createdAt: string;
  items: TabItem[];
}
export interface DiningSetup {
  settings: { enabled: boolean; waiterMethods: DiningMethod[]; serviceBps: number; hasButtonKey: boolean; buttonsSeenAt: string | null };
  spots: (Spot & { token: string })[];
  staff: { id: string; name: string; role: StaffRole; joined: boolean; inviteExpiresAt: string | null }[];
  buttons: { buttonId: string; spotId: string | null; battery: number | null; seenAt: string }[];
  now: string;
}
