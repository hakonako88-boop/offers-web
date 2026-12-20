'use client';
import {useState} from 'react';
export default function TeslaCompare(){
 const [a,setA]=useState(''),[b,setB]=useState(''),[same,setSame]=useState(false);
 const cents=(s:string)=>/^\d{1,6}([.,]\d{1,2})?$/.test(s)?Math.round(Number(s.replace(',','.'))*100):0;
 const diff=cents(a)-cents(b);
 return <section className="teslaSection" id="comparar">
   <h2>Accesorios Tesla: ¿Amazon o AliExpress?</h2>
   <p>Para un Model 3 Highland o un Model Y Juniper, compara la referencia, la forma de los anclajes y el número de piezas. Una alfombrilla del conductor no equivale a un juego completo.</p>
   <p><a href="/ofertas/amazon/">Ofertas de Amazon España</a> · <a href="/ofertas/aliexpress/">Cupones de AliExpress</a></p>
   <details><summary>Comparar el precio final de dos cestas</summary>
    <p>Introduce ambos totales en euros con envío, impuestos y descuentos ya aplicados. No vuelvas a restar el cupón.</p>
    <div className="teslaTotals">{['Amazon','AliExpress'].map((name,i)=><label key={name}>{name} (€)
      <input inputMode="decimal" maxLength={9} value={i?b:a} onChange={e=>(i?setB:setA)(e.target.value.trim())}/></label>)}</div>
    <label><input type="checkbox" checked={same} onChange={e=>setSame(e.target.checked)}/> He comprobado que son la misma referencia, variante y cantidad.</label>
    <p role="status">{same&&cents(a)>0&&cents(b)>0?diff===0?'Ambas cestas cuestan lo mismo.':(diff>0?'AliExpress':'Amazon')+' sale '+(Math.abs(diff)/100).toFixed(2).replace('.',',')+' € más barato con estos importes.':'Comprueba que los productos coinciden e introduce dos importes válidos.'}</p>
   </details>
 </section>
}
