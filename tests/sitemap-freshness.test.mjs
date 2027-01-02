import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { test } from 'node:test';
import assert from 'node:assert/strict';

test('only the affected sections get a fresh date', () => {
  const source = readFileSync(new URL('../app/sitemap.ts', import.meta.url), 'utf8');
  const mocks = {
    instagramHistory: {published:[{publishedAt:'2025-03-14T10:00:00Z'},{publishedAt:'2025-03-12T10:00:00Z'}]},
    publishedDeals: [{id:'a', verifiedDate:'2025-03-01'}, {id:'b', verifiedDate:'2025-05-01'}, {id:'c'}],
    publishedPosts: [{publishedAt:'2025-01-01', modifiedAt:'2025-02-01'}],
    isProductSelection:()=>true, postIsIndexable:()=>false, dealIsIndexable:()=>true,
    categoryPages:{hogar:{}}, categoryIsIndexable:()=>true, categoryDeals:(_, deals)=>deals.slice(0,1),
    guides:{}, indexableProducts:[], dealHref:id=>'/oferta/'+id+'/',
    teslaLastModified:()=>undefined, TESLA_SEO_UPDATED:'2025-01-01'
  };
  const code = stripTypeScriptTypes(source).replace(/^import .*$/gm, '').replace('export default function sitemap', 'function sitemap');
  const pages = new Function(...Object.keys(mocks), code + '\nreturn sitemap();')(...Object.values(mocks));
  const date = path => pages.find(page=>page.url === 'https://chollosaldia.com'+path).lastModified?.toISOString().slice(0,10);
  assert.equal(date(''),'2025-05-01');
  assert.equal(date('/blog/'),'2025-02-01');
  assert.equal(date('/instagram/'),'2025-03-14');
  assert.equal(date('/chollos/hogar/'),'2025-03-01');
  assert.equal(date('/oferta/c/'),undefined);
});
