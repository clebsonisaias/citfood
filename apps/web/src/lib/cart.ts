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
}
export interface Cart {
  store: { id: string; slug: string; name: string } | null;
  items: CartItem[];
  /** Identifica este envio: tocar duas vezes em confirmar não cria dois pedidos. */
  orderKey: string;
}

const EMPTY: Cart = { store: null, items: [], orderKey: "" };
const store = persistent<Cart>("cf-cart", EMPTY);

const save = (cart: Omit<Cart, "orderKey">) =>
  store.set(cart.items.length ? { ...cart, orderKey: crypto.randomUUID() } : EMPTY);

export const useCart = store.use;
export const clearCart = () => store.set(EMPTY);
export const cartCount = (c: Cart) => c.items.reduce((n, i) => n + i.quantity, 0);
export const cartSubtotal = (c: Cart) => c.items.reduce((n, i) => n + i.quantity * i.unitPrice, 0);

/** Junta itens iguais (mesmas opções e observação). Trocar de restaurante começa uma sacola nova. */
export function addToCart(from: NonNullable<Cart["store"]>, item: Omit<CartItem, "key">) {
  const cart = store.get();
  const items = cart.store?.id === from.id ? cart.items : [];
  const key = JSON.stringify([item.productId, [...item.optionIds].sort(), item.notes]);
  const same = items.find((i) => i.key === key);
  save({
    store: from,
    items: same
      ? items.map((i) => (i === same ? { ...item, key, quantity: Math.min(50, i.quantity + item.quantity) } : i))
      : [...items, { ...item, key }],
  });
}

/** Troca a sacola inteira pelos itens de um pedido antigo. */
export const replaceCart = (from: NonNullable<Cart["store"]>, items: Omit<CartItem, "key">[]) => {
  store.set(EMPTY);
  for (const i of items) addToCart(from, i);
};

export function setQuantity(key: string, quantity: number) {
  const cart = store.get();
  save({
    store: cart.store,
    items: cart.items.flatMap((i) => (i.key !== key ? [i] : quantity > 0 ? [{ ...i, quantity: Math.min(50, quantity) }] : [])),
  });
}
