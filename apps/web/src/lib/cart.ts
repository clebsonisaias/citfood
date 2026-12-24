"use client";
import { persistent } from "./storage";

export interface CartItem {
  key: string;
  productId: string;
  name: string;
  optionIds: string[];
  optionNames: string[];
  unitPrice: number;
  quantity: number;
  notes: string;
  /** Marmita do dia do plano semanal: uma só, com o preço do plano. */
  plan?: boolean;
}
export interface Cart {
  store: { id: string; slug: string; name: string } | null;
  items: CartItem[];
  /** Dia agendado (AAAA-MM-DD); null = o quanto antes. As comidas da marmita são as desse dia. */
  day: string | null;
  /** Início da janela de entrega escolhida. */
  slot: string | null;
  planId: string | null;
  /** Identifica este envio: tocar duas vezes em confirmar não cria dois pedidos. */
  orderKey: string;
}

const EMPTY: Cart = { store: null, items: [], day: null, slot: null, planId: null, orderKey: "" };
const store = persistent<Cart>("cf-cart", EMPTY);

const save = (cart: Omit<Cart, "orderKey">) =>
  store.set(
    cart.items.length
      ? { ...cart, planId: cart.items.some((i) => i.plan) ? cart.planId : null, orderKey: crypto.randomUUID() }
      : EMPTY,
  );

/** Sacolas guardadas antes do agendamento não têm os campos novos. */
export const useCart = (): Cart => ({ ...EMPTY, ...store.use() });
export type CartTarget = Pick<Cart, "day"> & { store: NonNullable<Cart["store"]> };
/** A sacola é de uma loja e de um dia: mudar um dos dois começa outra. */
export const sameCart = (cart: Cart, to: CartTarget) => cart.store?.id === to.store.id && (cart.day ?? null) === to.day;
export const clearCart = () => store.set(EMPTY);
export const cartCount = (c: Cart) => c.items.reduce((n, i) => n + i.quantity, 0);
export const cartSubtotal = (c: Cart) => c.items.reduce((n, i) => n + i.quantity * i.unitPrice, 0);

/** Junta itens iguais (mesmas opções e observação). Trocar de restaurante ou de dia começa uma sacola nova. */
export function addToCart(to: CartTarget, item: Omit<CartItem, "key">) {
  const cart = store.get();
  const keep = sameCart(cart, to);
  const items = keep ? cart.items : [];
  const key = JSON.stringify([item.productId, [...item.optionIds].sort(), item.notes, ...(item.plan ? ["plano"] : [])]);
  const same = items.find((i) => i.key === key);
  save({
    ...to,
    slot: keep ? (cart.slot ?? null) : null,
    planId: keep ? (cart.planId ?? null) : null,
    items: same
      ? items.map((i) => (i === same ? { ...item, key, quantity: Math.min(50, i.quantity + item.quantity) } : i))
      : [...items, { ...item, key }],
  });
}

/** Sacola nova com a marmita de um dia do plano, já no horário combinado. */
export const startPlanCart = (to: CartTarget & { slot: string; planId: string }, item: Omit<CartItem, "key">) =>
  save({ ...to, items: [{ ...item, quantity: 1, plan: true, key: "plano" }] });

export const setSlot = (slot: string) => save({ ...store.get(), slot });
/** Troca a sacola inteira pelos itens de um pedido antigo. */
export const replaceCart = (from: NonNullable<Cart["store"]>, items: Omit<CartItem, "key">[]) => {
  store.set(EMPTY);
  for (const i of items) addToCart({ store: from, day: null }, i);
};

export function setQuantity(key: string, quantity: number) {
  const cart = store.get();
  save({
    ...cart,
    items: cart.items.flatMap((i) => (i.key !== key ? [i] : quantity > 0 ? [{ ...i, quantity: Math.min(50, quantity) }] : [])),
  });
}
