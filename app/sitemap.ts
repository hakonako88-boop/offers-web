import type { MetadataRoute } from "next";
import instagramHistory from "../data/instagram-publications.json";
import { categoryDeals, categoryIsIndexable, categoryPages } from "./lib/categories";
import { dealHref, dealIsIndexable, publishedDeals } from "./lib/deals";
import { isProductSelection, postHref, postIsIndexable, publishedPosts } from "./lib/posts";
import { indexableProducts, productHref } from "./lib/products";
import { guides } from "./lib/guides";
import { teslaLastModified, TESLA_SEO_UPDATED } from './lib/tesla-seo';

const siteUrl = "https://chollosaldia.com";
function latest(values: (string | undefined)[]) {
  const now = Date.now();
  const dates = values.map(value => Date.parse(value || "")).filter(time => time <= now);
  return dates.length ? new Date(Math.max(...dates)) : undefined;
}

const blogDates = publishedPosts.filter(post => isProductSelection(post) || post.id === "aliexpress-11-11-2026-cupones-ofertas")
  .slice(0, 13).map(post => post.modifiedAt || post.publishedAt);
const homepageLastModified = latest([...publishedDeals.map(deal => deal.verifiedDate), ...blogDates]);
function storeLastModified(store: string) {
  return latest(publishedDeals.filter(deal => deal.store === store).map(deal => deal.verifiedDate));
}

export default function sitemap(): MetadataRoute.Sitemap {
  const staticPages: MetadataRoute.Sitemap = [
    { url: siteUrl, lastModified: homepageLastModified, changeFrequency: "daily", priority: 1 },
    { url: `${siteUrl}/tesla/`, lastModified: teslaLastModified(), changeFrequency: "daily", priority: 0.7 },
    ...['model-y', 'model-3', 'alfombrillas', 'organizadores'].map(slug => ({ url: `${siteUrl}/tesla/guias/${slug}/`, lastModified: new Date(TESLA_SEO_UPDATED), changeFrequency: 'monthly' as const, priority: 0.65 })),
    ...([["amazon", "Amazon"], ["aliexpress", "AliExpress"], ["miravia", "Miravia"], ["xiaomi", "Xiaomi"], ["pccomponentes", "PcComponentes"], ["el-corte-ingles", "El Corte Inglés"], ["mediamarkt", "MediaMarkt"]] as const)
      .filter(([slug]) => slug !== "miravia" || publishedDeals.some(deal => deal.store === "Miravia"))
      .map(([slug, store]) => ({ url: `${siteUrl}/ofertas/${slug}/`, lastModified: storeLastModified(store), changeFrequency: "daily" as const, priority: 0.8 })),
    ...Object.entries(guides).map(([slug, guide]) => ({ url: `${siteUrl}/guias/${slug}/`, lastModified: new Date(`${"updatedAt" in guide ? guide.updatedAt : "2026-08-25"}T00:00:00.000Z`), changeFrequency: "monthly" as const, priority: 0.72 })),
    { url: `${siteUrl}/blog/`, lastModified: latest(blogDates), changeFrequency: "weekly", priority: 0.74 },
    { url: `${siteUrl}/black-friday-2026/`, changeFrequency: "daily", priority: 0.88 },
    { url: `${siteUrl}/telegram/`, lastModified: new Date("2026-08-26T00:00:00.000Z"), changeFrequency: "weekly", priority: 0.82 },
    ...(instagramHistory.published.length ? [{ url: `${siteUrl}/instagram/`, lastModified: latest(instagramHistory.published.map(p => p.publishedAt)), changeFrequency: "daily" as const, priority: 0.75 }] : []),
    { url: `${siteUrl}/gta-vi-mas-barato-ps5/`, lastModified: new Date("2026-11-18T00:00:00+01:00"), changeFrequency: "daily", priority: 0.95 },
    { url: `${siteUrl}/como-verificamos-ofertas/`, lastModified: new Date("2026-08-12T00:00:00.000Z"), changeFrequency: "monthly", priority: 0.65 },
    ...Object.keys(categoryPages)
      .filter((category) => categoryIsIndexable(category, publishedDeals))
      .map((category) => ({ url: `${siteUrl}/chollos/${category}/`, lastModified: latest(categoryDeals(category, publishedDeals).map(deal => deal.verifiedDate)), changeFrequency: "daily" as const, priority: 0.75 })),
    { url: `${siteUrl}/aviso-legal/`, lastModified: new Date("2026-08-11T00:00:00.000Z"), changeFrequency: "yearly", priority: 0.3 },
    { url: `${siteUrl}/privacidad/`, lastModified: new Date("2026-08-11T00:00:00.000Z"), changeFrequency: "yearly", priority: 0.3 },
    { url: `${siteUrl}/terminos/`, lastModified: new Date("2026-08-28T00:00:00.000Z"), changeFrequency: "yearly", priority: 0.3 },
    { url: `${siteUrl}/afiliacion/`, lastModified: new Date("2026-08-11T00:00:00.000Z"), changeFrequency: "yearly", priority: 0.3 },
    { url: `${siteUrl}/contacto/`, lastModified: new Date("2026-08-12T00:00:00.000Z"), changeFrequency: "monthly", priority: 0.4 },
  ];
  return [
    ...staticPages,
    ...publishedDeals.filter((deal) => dealIsIndexable(deal.id)).map((deal) => ({
      url: `${siteUrl}${dealHref(deal.id)}`,
      lastModified: latest([deal.verifiedDate]),
      changeFrequency: "weekly" as const,
      priority: 0.6,
    })),
    ...indexableProducts.map((product) => ({
      url: `${siteUrl}${productHref(product)}`,
      lastModified: latest([product.bestOffer?.verifiedDate]),
      changeFrequency: "daily" as const,
      priority: 0.72,
    })),
    ...publishedPosts.filter((post) => postIsIndexable(post)).map((post) => ({
      url: `${siteUrl}${postHref(post.id)}`,
      lastModified: new Date(post.modifiedAt || post.publishedAt),
      changeFrequency: "monthly" as const,
      priority: 0.55,
    })),
  ];
}
