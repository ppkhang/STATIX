import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { parseDropNumber, polledDrop } from "@/lib/catalogue";
import { dropPath, unitNumber } from "@/lib/format";
import { productMedia } from "@/lib/product-media";
import DropView from "@/components/DropView";

export const dynamic = "force-dynamic"; // stock and drop state are live

/** From the address alone: no count is read for it. */
export async function generateMetadata({ params }: PageProps<"/drop/[number]">): Promise<Metadata> {
  const number = parseDropNumber((await params).number);
  if (number === null) return {};
  const title = `Drop ${unitNumber(number)} | STATIX`;
  const description = `STATIX Drop ${unitNumber(number)}, numbered run.`;
  const url = dropPath(number);
  return {
    title, description, alternates: { canonical: url },
    openGraph: { type: "website", siteName: "STATIX", title, description, url, images: "/assets/speaker.jpg" },
  };
}

export default async function Drop({ params }: PageProps<"/drop/[number]">) {
  const { number: raw } = await params;
  const number = parseDropNumber(raw);
  const drop = number === null ? null : await polledDrop(number);
  if (!drop) notFound();
  const media = drop.editions.map((e) => [e.slug, productMedia(e.slug)] as const);
  const art = Object.fromEntries(media.map(([slug, found]) => [slug, found.art]));
  const models = Object.fromEntries(media.map(([slug, found]) => [slug, found.model]));
  return <DropView initial={drop} art={art} models={models} />;
}
