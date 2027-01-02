import sharp from "sharp";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { assetName } from './instagram-publication.mjs';
import { publicOfferId, selectInstagramOffer } from "./instagram-publication.mjs";
import { coverTitle, shownPrice, saving, photoRef, tidy } from "./instagram-design.mjs";

const face=fileURLToPath(new URL('../public/fonts/BarlowCondensed-ExtraBold.ttf',import.meta.url));
const safe=s=>tidy(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const ink='#073e39', orange='#ff6938', ivory='#fff8e9';
const svg=(w,h,body)=>Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="'+w+'" height="'+h+'">'+body+'</svg>');



async function label(text,width,height,color,left,top,align="left") {
  const {data,info}=await sharp({text:{text:safe(text),font:'Barlow Condensed ExtraBold 190',fontfile:face,rgba:true}}).png().toBuffer({resolveWithObject:true});
  const k=Math.min(width/info.width,height/info.height);
  const w=Math.max(1,Math.round(info.width*k));
  const h=Math.max(1,Math.round(info.height*k));
  const input=await sharp(data).resize(w,h).composite([{input:svg(w,h,'<rect width="100%" height="100%" fill="'+color+'"/>'),blend:'in'}]).png().toBuffer();
  return {input,left:Math.round(left+(align==='center'?(width-w)/2:align==='right'?width-w:0)),top:Math.round(top+(height-h)/2)};
}

export async function makeCover(o,photo) {
  const title=coverTitle(o.title), price=shownPrice(o.price), ref=photoRef(publicOfferId(o));
  if(!price || !title || !publicOfferId(o)) throw Error('Sin precio o título válido');
  const img=sharp(photo,{limitInputPixels:24000000});
  const {width,height}=await img.metadata();
  if(Math.min(width,height)<320) throw Error('Foto demasiado pequeña');
  const square=width===height && [1080,1200,1280].includes(width);
  const prev=saving(o);
  const sale=prev?.percent;
  const logo='<g transform="translate(81 66) scale(.152)"><rect width="512" height="512" rx="120" fill="'+ivory+'"/><path d="M324 154a128 128 0 1 0 0 204" fill="none" stroke="'+ink+'" stroke-width="54" stroke-linecap="round"/><path d="m290 267 45 45 85-97" fill="none" stroke="'+orange+'" stroke-width="44" stroke-linecap="round"/></g>';
  const base=svg(1080,1350,'<rect width="1080" height="1350" fill="'+ink+'"/><rect x="44" y="188" width="992" height="1050" fill="white" rx="54"/><path fill="'+ivory+'" d="M44 974H1036V1184Q1036 1238 982 1238H98Q44 1238 44 1184Z"/><rect x="80" y="1010" width="'+(prev?575:920)+'" height="190" rx="40" fill="'+orange+'"/>'+logo+'<rect x="672" y="68" width="326" height="76" rx="38" fill="#18574e"/>');
  // Las plantillas ya rotuladas se conservan íntegras si no se identifica la zona de producto.
  const source=await img.rotate().flatten({background:'white'}).png().toBuffer();
  let picture=sharp(source);
  if(square){
    const row=await sharp(source).resize(60,60,{fit:'fill'}).removeAlpha().raw().toBuffer();
    const theme=(y)=>Array.from({length:60},(_,x)=>{const a=(y*60+x)*3;return row[a]<58&&row[a+1]>row[a]+15&&row[a+1]<110&&row[a+2]<105}).filter(Boolean).length>34;
    if(theme(2)&&theme(59)){
      const flat=await sharp(source).resize(180,1200,{fit:'fill'}).toColourspace('srgb').removeAlpha().raw().toBuffer();
      let top=0, gap=0;
      for(let y=148;y<375;y++){
        const white=flat.subarray(y*540,(y+1)*540).every(v=>v>235);
        gap=white?gap+1:0;
        if(gap>=9)top=y-5;
      }
      if(!top)throw Error('Plantilla con título sin separar');
      picture = sharp(await picture.extract({left:0,top,width,height:908-top}).png().toBuffer()).trim({threshold:8});
    }
  }
  const {data,info}=await picture.resize(902,506,{fit:'inside'}).png().toBuffer({resolveWithObject:true});
  const words=title.split(' ');
  let lines=[title];
  if(title.length>22 && words.length>1){
    const breaks=words.slice(1).map((_,i)=>[words.slice(0,i+1).join(' '),words.slice(i+1).join(' ')]);
    lines=breaks.sort((a,b)=>Math.max(...a.map(s=>s.length))-Math.max(...b.map(s=>s.length)))[0];
  }
  const layers=[
    await label("CHOLLOS AL DÍA",437,54,ivory,181,77),
    await label(o.store||"OFERTA",264,41,'#ffffff',703,84,"center"),
    {input:data,left:Math.round((1080-info.width)/2),top:Math.round(235+(506-info.height)/2)},
    ...await Promise.all(lines.map((line,i)=>label(line,890,lines.length===1?101:69,ink,95,lines.length===1?800:780+82*i,"center"))),
    await label(price,prev?509:830,126,'#112620',prev?113:125,1040,"center"),
    await label("BUSCA  "+ref,417,34,ivory,91,1270),
    await label("PUBLICIDAD",230,27,'#bdd6cd',752,1275,"right")
  ];
  if(prev) {
    layers.push(await label("ANTES  "+prev.before,284,43,ink,691,sale?1036:1080,"center"));
    if(sale)layers.push(await label("−"+sale+" %",260,67,'#b63c0b',703,1101,"center"));
  }
  return sharp(base).composite(layers).jpeg({quality:91,mozjpeg:true}).toBuffer();
}

export async function exportCovers(output) {
  const offers=JSON.parse(await readFile('data/offers.json','utf8'));
  const published=JSON.parse(await readFile('data/instagram-publications.json','utf8'));
  const state={published:[...published.published]};
  const dir=path.join(output,"ig-covers");
  await mkdir(dir,{recursive:true});
  let count=0;
  for(let i=0;i<32 && count<12;i++){
    const o=selectInstagramOffer(offers,state);
    if(!o)break;
    state.published.push({offerId:publicOfferId(o)});
    if(!/^\/tg\/[\w.-]+\.jpe?g$/iu.test(o.image))continue;
    try{
      const cover=await makeCover(o,await readFile(path.join(output,o.image)));
      await writeFile(path.join(dir,assetName(o)),cover);
      count++;
    }catch{console.warn("Sin portada para",publicOfferId(o));}
  }
  console.log("Portadas de Instagram preparadas:",count);
}
