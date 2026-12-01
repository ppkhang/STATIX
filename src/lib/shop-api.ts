// The read-only shop API that UCP's STATIX adapter reads (/api/shop). A product's id is its slug; a variant's id is
// the edition id, because price and stock belong to the edition. Relative imports, so the test runs outside Next.
import type { DropSnapshot } from "./catalogue";
import { editionState } from "./drop-status";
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
        const available = editionState(drop.state, e.left) === "closed" ? 0 : e.left;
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
