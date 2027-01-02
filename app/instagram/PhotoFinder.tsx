"use client";

import { Children, useState, type ReactNode } from "react";

type Entry = { words: string; store: string; active: boolean; hasCode: boolean };

export function normalizeSearch(text: string) {
  return text.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/gu,"").replace(/[^a-z0-9]+/gu," ").trim();
}

export function matchesPhoto(entry: Entry, query: string, shop: string, mode: string) {
  if (shop && entry.store !== shop) return false;
  if (mode === "active" && !entry.active) return false;
  if (mode === "coupon" && !(entry.active && entry.hasCode)) return false;
  const words = normalizeSearch(entry.words);
  return normalizeSearch(query).split(" ").every(part => words.includes(part));
}

export default function PhotoFinder({ entries, children }: { entries: Entry[]; children: ReactNode }) {
  const [query, setQuery] = useState("");
  const [shop, setShop] = useState("");
  const [mode, setMode] = useState("all");
  const cards = Children.toArray(children);
  const visible = cards.filter((_, i) => matchesPhoto(entries[i],query,shop,mode));
  const reset = () => { setQuery(""); setShop(""); setMode("all"); };
  return <>
    <div className="igFinder" role="search" aria-label="Buscar en las publicaciones de Instagram">
      <input type="search" aria-label="Referencia, modelo o cupón" placeholder="Busca referencia, modelo o cupón" value={query} onChange={e=>setQuery(e.target.value)} />
      <select aria-label="Tienda" value={shop} onChange={e=>setShop(e.target.value)}>
        <option value="">Todas las tiendas</option>
        {[...new Set(entries.map(e=>e.store))].sort().map(store=><option key={store} value={store}>{store}</option>)}
      </select>
      <select aria-label="Tipo de oferta" value={mode} onChange={e=>setMode(e.target.value)}>
        <option value="all">Todas las ofertas</option>
        <option value="active">Solo activas</option>
        <option value="coupon">Activas con código</option>
      </select>
    </div>
    <div className="igResults">
      <span role="status">{visible.length ? visible.length + (visible.length === 1 ? " producto" : " productos") : "Sin resultados. Prueba otra marca o modelo."}</span>
      {(query || shop || mode!=="all") && <button type="button" onClick={reset}>Limpiar filtros</button>}
    </div>
    <ul className="igGrid">{visible}</ul>
  </>;
}
