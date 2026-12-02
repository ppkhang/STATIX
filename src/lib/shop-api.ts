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

export function shopProducts(drop: DropSnapshot | null) {
  if (!drop) return [];
  const opens = drop.publicAt ? ` Public opening ${formatDateTime(drop.publicAt)} (Vietnam time).` : "";
  return [...Map.groupBy(drop.editions, (e) => e.slug)].map(([slug, editions]) => {
    const kind = productContent[slug]?.kind;
    return {
      id: slug,
      name: editions[0].name,
      // the agent only has this text to learn that stock on show may not be buyable yet
      description: `${kind ? `${kind}. ` : ""}${drop.name}: ${SAYS[drop.state]}.${opens} Numbered units, VAT included.`,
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
