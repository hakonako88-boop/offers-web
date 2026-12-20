import sharp from 'sharp';
import {brickModel} from './chollosbrick.mjs';

const yellow='#ffcf21';
function label(value,size,color='#ffffff'){
  const escaped=value.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
  return sharp({text:{text:'<span foreground="'+color+'">'+escaped+'</span>',font:'Arial, Liberation Sans, sans-serif Bold '+size,rgba:true}});
}

export async function brickLayout(o,items,verified){
  const model=verified||brickModel(o,items);
  if(!model)return null;
  const series=model.name.match(/^[^:]{1,16}:/)?.[0]||'';
  const words=model.name.slice(series.length).trim().split(/\s+/);
  for(let size=83;size>=26;size-=3){
    const lines=[];
    let line='';
    for(const word of words){
      const next=line?line+' '+word:word;
      if((await label(next,size).metadata()).width>493){
        if(!line || (await label(word,size).metadata()).width>493){line='';break}
        lines.push(line);
        line=word;
      }else line=next;
    }
    if(line && (lines.length+1)*size*1.13<=466){
      if(size>50&&lines.some(l=>l.length<4))continue;
      return {...model,series,lines:[...lines,line],size};
    }
  }
  return null;
}

export async function renderBrickCard(o,items,verified,buffer){
  if(!Buffer.isBuffer(buffer)&&!/^\/tg\/[\w-]+\.(?:jpe?g|png|webp)$/i.test(o.image))return null;
  try{
    const layout=await brickLayout(o,items,verified);
    if(!layout)return null;
    const {series,ref,pieces,lines,size}=layout;
    const image=sharp(buffer||'public'+o.image,{limitInputPixels:24000000});
    const {width,height}=await image.metadata();
    // Only crop tall, centred towers; fit wider sets in full.
    const tower=/rascacielos|torre de los vengadores/i.test(o.title+' '+layout.name);
    const fit=tower && width<=height?'cover':'contain';
    const photo=fit==='cover'?await image.resize(475,1080).png().toBuffer():
      await image.clone().resize(475,1080).blur(26).modulate({brightness:0.68})
        .composite([{input:await image.resize(475,1080,{fit:'inside'}).png().toBuffer()}]).png().toBuffer();
    const logo=await sharp('assets/brick-logo.png').resize(84,84).png().toBuffer();
    const layers=[
      {input:photo,left:605,top:0},
      {input:Buffer.from('<svg width="1080" height="1080"><path fill="#ff6814" d="M605 554V1080H424Z"/><path fill="#ffd123" d="M605 758V1080H494Z"/></svg>'),left:0,top:0},
      {input:logo,left:48,top:48}
    ];
    async function add(text,top,font,color,max=495,left=48){
      const input=await label(text,font,color).resize({width:max,withoutEnlargement:true}).png().toBuffer();
      layers.push({input,top,left});
    }
    await add('ChollosBrick',68,49,undefined,398,151);
    await add(verified?[series.slice(0,-1),verified.store].filter(Boolean).join(' / ').toUpperCase():(series?series.slice(0,-1).toUpperCase()+' / ':'REF. ')+ref,201,34,yellow);
    const start=490-lines.length*size*.55;
    for(const [i,line] of lines.entries())await add(line,Math.round(start+i*size*1.13),size);
    await add(o.price,805,106,yellow,403);
    if(pieces)await add(pieces.toLocaleString('de-DE')+' piezas',943,38,undefined,300);
    return await sharp({create:{width:1080,height:1080,channels:3,background:'#16191c'}})
      .composite(layers).jpeg({quality:93}).toBuffer();
  }catch{return null}
}
