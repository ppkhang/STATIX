// The read-only shop API that UCP's STATIX adapter reads (/api/shop). A product's id is its slug; a variant's id is
// the edition id, because price and stock belong to the edition. Relative imports, so the test runs outside Next.
import type { DropSnapshot } from "./catalogue";
import { editionState } from "./drop-status";
import { shippingEstimateVnd } from "./checkout-rules";
import { formatDateTime } from "./format";
import { productContent } from "./product-content";

const SAYS = {
  scheduled: "not open yet", early_access: "open to invited members", public: "open", sold_out: "sold out", closed: "closed",
} as const;

/** The drop's products, then the catalog's (null when there is none, or CATALOG isn't on). */
export function shopProducts(drop: DropSnapshot | null, catalog: DropSnapshot | null = null) {
  return [...listProducts(drop, false), ...listProducts(catalog, true)];
}

function listProducts(drop: DropSnapshot | null, catalog: boolean) {
  if (!drop) return [];
  const opens = drop.publicAt ? ` Public opening ${formatDateTime(drop.publicAt)} (Vietnam time).` : "";
  return [...Map.groupBy(drop.editions, (e) => e.slug)].map(([slug, editions]) => {
    const kind = productContent[slug]?.kind;
    return {
      id: slug,
      name: editions[0].name,
      // the agent only has this text to learn that stock on show may not be buyable yet
      description: catalog
        ? `${kind ? `${kind}. ` : ""}Catalog item, on sale any day while stock lasts. Ships in about 3 days, VAT included.`
        : `${kind ? `${kind}. ` : ""}${drop.name}: ${SAYS[drop.state]}.${opens} Numbered units, VAT included.`,
      variants: editions.map((e) => {
        // nothing can be bought before the opening, or after the close
        const open = drop.state === "early_access" || drop.state === "public";
        const available = open && editionState(drop.state, e.left) !== "sold_out" ? e.left : 0;
        return { id: e.id, name: e.colour, price: e.priceVnd, available, in_stock: available > 0 };
      }),
    };
  });
}

/** Every word of the search has to appear in the name or description. An empty search lists everything. */
export function searchProducts(products: ReturnType<typeof shopProducts>, q: string) {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  return products.filter((p) => words.every((word) => `${p.name} ${p.description}`.toLowerCase().includes(word)));
}

// One shipping method, priced by the fallback table. The mock shop's region codes (HCM, HN) are accepted as province names.
const PLACES: Record<string, string> = { HCM: "Ho Chi Minh", HN: "Ha Noi" };
const feeFor = (region: string) => shippingEstimateVnd(PLACES[region.toUpperCase()] ?? region);
const METHOD = { id: "standard", name: "Standard", eta_days: 3 }; // [ASSUMPTION] eta is a placeholder like the fees

export const shippingOptions = (region: string) => [{ ...METHOD, fee: feeFor(region) }];

export type QuoteBody = { items?: unknown; region?: unknown; shipping_method_id?: unknown; promo_code?: unknown };

/** Prices a basket the way checkout would. A promo code is refused: STATIX has none. */
export function quote(products: ReturnType<typeof shopProducts>, body: QuoteBody) {
  const bad = (message: string) => ({ error: { code: "INVALID_REQUEST", message } });
  const { items, region, shipping_method_id: method, promo_code: promo } = body;
  if (!Array.isArray(items) || items.length === 0 || items.length > 20) return bad("items must hold 1 to 20 lines");
  if (typeof region !== "string" || !region.trim() || region.length > 120) return bad("region is required");
  if (method != null && method !== METHOD.id) return bad(`unknown shipping method ${String(method)}`);
  if (promo != null) return bad("STATIX has no promotion codes");
  const variants = new Map(products.flatMap((p) => p.variants.map((v) => [v.id, { ...v, product: p.id }] as const)));
  const wanted = new Map<string, number>();
  for (const item of items) {
    const { variant_id: id, quantity: qty } = (item ?? {}) as { variant_id?: unknown; quantity?: unknown };
    if (typeof id !== "string" || !Number.isInteger(qty) || (qty as number) < 1) return bad("each line needs a variant_id and a whole quantity of 1 or more");
    if (!variants.has(id)) return { error: { code: "NOT_FOUND", message: `variant ${id} not found` } };
    wanted.set(id, (wanted.get(id) ?? 0) + (qty as number));
  }
  // one unit of each product per buyer (the same rule checkout holds to)
  const perProduct = new Set<string>();
  for (const id of wanted.keys()) {
    const { product } = variants.get(id)!;
    if (perProduct.has(product) || wanted.get(id)! > 1) return bad("only one unit of each product can be bought");
    perProduct.add(product);
  }
  const lines = [...wanted].map(([id, quantity]) => {
    const v = variants.get(id)!;
    return { variant_id: id, name: v.name, unit_price: v.price, quantity, amount: v.price * quantity, available: v.available };
  });
  const subtotal = lines.reduce((sum, l) => sum + l.amount, 0);
  const shipping_fee = feeFor(region);
  return {
    lines, subtotal, shipping_fee, discount: 0, total: subtotal + shipping_fee,
    shipping_method_id: METHOD.id, promo_code: null, in_stock: lines.every((l) => l.available >= l.quantity),
  };
}

// -- checkouts: holds taken for a UCP buyer (slice B) --

export type ShopError = { code: string; status: number; message: string };

/** What a refused hold means to UCP. The messages are shown to the buyer, so they say what to do. */
const HOLD_ERRORS: Record<string, ShopError> = {
  soldOut: { code: "OUT_OF_STOCK", status: 409, message: "no unit is left" },
  cap: { code: "CAP_REACHED", status: 409, message: "one unit of each product per buyer, and this buyer already has one held or bought" },
  notOpen: { code: "NOT_OPEN", status: 409, message: "the drop has not opened yet" },
  closed: { code: "NOT_OPEN", status: 409, message: "the drop is closed" },
  needEmail: { code: "NOT_ELIGIBLE", status: 403, message: "verify your email on the STATIX website first" },
  needPhone: { code: "NOT_ELIGIBLE", status: 403, message: "verify your phone number on the STATIX website first" },
  needInvite: { code: "NOT_ELIGIBLE", status: 403, message: "this drop is open to invited members only; accept your invite on the STATIX website" },
  unknown: { code: "NOT_FOUND", status: 404, message: "this product is not on sale" },
};
export const holdError = (error: string): ShopError => HOLD_ERRORS[error] ?? HOLD_ERRORS.unknown;
export const NO_ADDRESS: ShopError = { code: "NOT_ELIGIBLE", status: 403, message: "add a default shipping address on the STATIX website first" };

export type HeldLine = { editionId: string; colour: string; priceVnd: number; number: number; expiresAt: Date; live: boolean };

/** The mock shop's checkout view. A checkout is open while any of its holds runs; once they all have ended it reads "expired". */
export function checkoutView(co: { id: string; status: string; region: string }, held: HeldLine[]) {
  const lines = held.map((h) => ({
    variant_id: h.editionId, name: h.colour, unit_price: h.priceVnd, quantity: 1, amount: h.priceVnd, available: 1, unit_number: h.number,
  }));
  const subtotal = lines.reduce((sum, l) => sum + l.amount, 0);
  const shipping_fee = feeFor(co.region);
  const live = held.filter((h) => h.live);
  const status = co.status === "open" && live.length === 0 ? "expired" : co.status;
  const earliest = (live.length ? live : held).map((h) => h.expiresAt.getTime()).sort((a, b) => a - b)[0];
  return {
    id: co.id, status, lines, subtotal, shipping_fee, discount: 0, total: subtotal + shipping_fee, region: co.region,
    shipping_method_id: METHOD.id, promo_code: null, address_id: null,
    hold: { held: status === "open", expires_at: earliest ? new Date(earliest).toISOString() : null },
  };
}

// -- orders (slice C) --

/** STATIX's order status as UCP knows it. A refund after delivery has no UCP status yet (UCP refuses delivered -> cancelled). */
const ORDER_STATUS: Record<string, string> = {
  pending: "pending_payment", paid: "placed", confirmed: "placed", packing: "processing", shipped: "shipped",
  delivered: "delivered", completed: "delivered", cancelled: "cancelled", refunded: "cancelled",
};
export const ucpOrderStatus = (status: string) => ORDER_STATUS[status] ?? "pending_payment";

/** The latest payment's status; "created" has not been tried yet, and a cancelled try failed. */
export const ucpPaymentStatus = (status: string | null | undefined) =>
  status === "succeeded" ? "succeeded" : status === "failed" || status === "cancelled" ? "failed" : "pending";
