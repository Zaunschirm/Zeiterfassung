import React from 'react';

export const SELL_FACTOR = 1.30;
export const warehouseUnitLabels={piece:'Stk',roll:'Rolle',cartridge:'Kartusche',pack:'Pkg',lfm:'lfm',m2:'m²',m3:'m³',kg:'kg',bucket:'Eimer'};
const euro = new Intl.NumberFormat('de-AT',{style:'currency',currency:'EUR',minimumFractionDigits:2,maximumFractionDigits:2});
const decimalEuro = new Intl.NumberFormat('de-AT',{useGrouping:false,minimumFractionDigits:2,maximumFractionDigits:2});
export const money = n=>euro.format(n);
export const rateMoney = money;
export function numeric(value){if(value===null||value===undefined||value==='')return null;const n=Number(value);return Number.isFinite(n)&&n>=0?n:null;}
export function priceFor(item,kind='purchase'){
 const p=numeric(item.current_rate);return p===null?null:kind==='sale'?p*SELL_FACTOR:p;
}
// Use a labelled bulk price for inexpensive individually counted articles,
 // so cent rounding cannot turn a nonzero price into a displayed zero.
 // Select the basis from EK for both tables; never round the underlying rate.
export function displayPrice(item,kind='purchase'){
 const ek=priceFor(item),price=priceFor(item,kind),unit=warehouseUnitLabels[item.charge_unit]||item.charge_unit;
 const basis=ek!==null&&ek>0&&item.charge_unit==='piece'?(ek<0.01?1000:ek<1?100:1):1;
 return {amount:price===null?null:price*basis,unit:basis===1?unit:`${basis} ${unit}`};
}
export function stockValue(item,kind='purchase'){
 const p=priceFor(item,kind),quantity=numeric(item.stock),factor=numeric(item.charge_factor);
 return p===null||quantity===null||factor===null||factor===0?null:p*quantity*factor;
}
export function priceSummary(rows,kind='purchase'){
 const totals={known:0,priced:0,unpriced:0,open:0,missingPositive:0};
 for(const row of rows){const price=priceFor(row,kind),value=stockValue(row,kind);if(price===null)totals.unpriced++;else totals.priced++;if(row.stock==null)totals.open++;if(numeric(row.stock)>0&&value===null)totals.missingPositive++;if(value!==null)totals.known+=value;}
 return totals;
}
// All stock is from the public authenticated catalogue, which represents unconfirmed counts as null.
// Only the server-authorised owner catalogue can contribute price fields.
export function mergePriceRows(catalog,ownerCatalog){
 const index=new Map((ownerCatalog||[]).filter(row=>row.active!==false).map(row=>[row.id,row]));
 return catalog.map(item=>{const owner=index.get(item.id);return {...item,current_rate:owner?.current_rate??null,rate_source:owner?.rate_source??null,rate_updated_at:owner?.rate_updated_at??null};});
}
export function priceTableCsv(rows,kind='purchase'){
 const clean=v=>'"'+String(v??'').replace(/"/g,'""').replace(/^[=+@-]/,"'$&")+'"';
 const d=n=>n===null?'':decimalEuro.format(n);
 const fields=['Artikelnummer','Artikel','Kategorie','Bestand','Lagereinheit','Abrechnungseinheit','Preiseinheit',kind==='sale'?'VK netto je Preiseinheit':'EK netto je Preiseinheit','Lagerwert netto','Preisquelle'];
 return '\ufeff'+[fields,...rows.map(item=>[item.sku,item.name,item.category,item.stock??'',warehouseUnitLabels[item.stock_unit]||item.stock_unit,warehouseUnitLabels[item.charge_unit]||item.charge_unit,displayPrice(item,kind).unit,d(displayPrice(item,kind).amount),d(stockValue(item,kind)),item.rate_source??''])].map(row=>row.map(clean).join(';')).join('\r\n');
}
function downloadPrices(rows,kind){const url=URL.createObjectURL(new Blob([priceTableCsv(rows,kind)],{type:'text/csv;charset=utf-8'})),a=document.createElement('a');a.href=url;a.download=kind==='sale'?'Lager_Verkaufspreise_netto.csv':'Lager_Einkaufspreise_netto.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
export function WarehousePriceTable({rows,allRows,kind}){
 const totals=priceSummary(allRows,kind), isSale=kind==='sale';
 return <section aria-label={isSale?'Verkaufspreistabelle':'Einkaufspreistabelle'}>
   <div style={{background:'#f7f1e7',padding:12,borderRadius:8,margin:'12px 0'}}>
    <div style={{fontWeight:600}}>{isSale?'Bekannter Lagerwert zum VK (netto)':'Bekannter Lagerwert zum EK (netto)'}: {totals.priced?money(totals.known):"Noch nicht bewertbar"}</div>
    <small>{totals.priced} Preise hinterlegt · {totals.unpriced} Preise offen · {totals.open} Bestände offen{totals.missingPositive>0?` · ${totals.missingPositive} Artikel mit Bestand ohne bewertbaren Preis`:''}</small>
    <div><small>{isSale?'VK = EK × 1,30. Kein Umsatzsteueraufschlag.':'Netto-Einkaufspreise nach Rabatt; offene Preise und Bestände sind nicht enthalten.'}</small></div>
    <div><small>Preise auf zwei Nachkommastellen angezeigt; günstige Stückartikel je 100 oder 1000 Stück. Berechnung mit exakten Preisen.</small></div>
   </div>
   <button type="button" className="hbz-btn" onClick={()=>downloadPrices(rows,kind)}>Preistabelle als CSV exportieren</button>
   <div style={{overflowX:'auto'}}><table style={{width:'100%',borderCollapse:'collapse',textAlign:'left',fontSize:14}}>
      <thead><tr style={{borderBottom:'1px solid #d5ccc3'}}><th style={{padding:8}}>Artikel</th><th style={{padding:8,textAlign:'right'}}>Bestand</th><th style={{padding:8,textAlign:'right'}}>{isSale?'VK':'EK'} netto / Einheit</th><th style={{padding:8,textAlign:'right'}}>Lagerwert netto</th><th style={{padding:8}}>Beleg / Quelle</th></tr></thead>
      <tbody>{rows.map(item=>{const p=displayPrice(item,kind),v=stockValue(item,kind);return <tr key={item.id} style={{borderBottom:'1px solid #e8e1da'}}><td style={{padding:8,minWidth:160}}><small>{item.sku} · {item.category}</small><div style={{fontWeight:600}}>{item.name}</div></td><td style={{padding:8,textAlign:'right',whiteSpace:'nowrap'}}>{item.stock==null?'Offen':`${new Intl.NumberFormat('de-AT',{maximumFractionDigits:6}).format(item.stock)} ${item.stock_label||warehouseUnitLabels[item.stock_unit]||item.stock_unit}`}</td><td style={{padding:8,textAlign:'right',whiteSpace:'nowrap'}}>{p.amount===null?<span style={{color:'#9a650f'}}>Offen</span>:<>{rateMoney(p.amount)} / {p.unit}</>}</td><td style={{padding:8,textAlign:'right',whiteSpace:'nowrap'}}>{v===null?'Offen':money(v)}</td><td style={{padding:8,minWidth:120}}><small>{item.rate_source||'Kein bestätigter Beleg'}</small></td></tr>;})}</tbody>
   </table></div>
   {!rows.length&&<p>Keine passenden Artikel gefunden.</p>}
 </section>;
}
