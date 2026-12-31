import {asWarehouseQty,normalizeWarehouseCode} from "./warehouseCentral";
const unit=s=>({m2:"m2","m²":"m2",m3:"m3","m³":"m3",lfm:"lfm",lm:"lfm",st:"piece",stk:"piece","stück":"piece",kg:"kg",packung:"pack",packungen:"pack",pkg:"pack",pck:"pack",rolle:"roll",rollen:"roll",kartusche:"cartridge",kartuschen:"cartridge",eimer:"bucket"})[String(s).toLowerCase().replace(/\./g,"")]||null;
const number=s=>{if(/^\d+\.\d{3}$/.test(s))return null;const n=Number(s.includes(",")?s.replaceAll(".","").replace(",","."):s);return Number.isFinite(n)&&n>0?n:null};
function matching(items,code){
 const key=normalizeWarehouseCode(code);if(!key)return null;const a=items.filter(i=>i.active!==false&&(normalizeWarehouseCode(i.sku)===key||normalizeWarehouseCode(i.sku).split(":").at(-1)===key||(i.supplier_articles||[]).some(x=>normalizeWarehouseCode(x.supplier_sku)===key)));
 return a.length===1?a[0]:null;
}
function qtyConvert(raw,u,i){if(!i||raw==null)return null;let q=null;if(u===i.stock_unit)q=raw;else if(u==="piece"&&i.stock_unit==="pack"){const size=Number(i.pack_size);if(!Number.isSafeInteger(size)||size<=0||(i.charge_unit==="piece"&&Number(i.charge_factor)!==size))return null;q=raw/size;}else if(u===i.charge_unit)q=raw/Number(i.charge_factor);else if(u==="lfm"&&i.length_m&&i.stock_unit==="piece")q=raw/Number(i.length_m);if(q==null||!Number.isFinite(q))return null;const rounded=Math.round(q*1e6)/1e6;return Math.abs(q-rounded)<1e-8?asWarehouseQty(rounded,i):null;}
export function parseWarehouseSlip(text,items=[]){
 const lines=String(text||"").split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
 const supplier=lines.find(x=>/^Lieferant\s*[:\-]/i.test(x))?.replace(/^Lieferant\s*[:\-]\s*/i,"")||lines.slice(0,4).find(x=>/\b(GmbH|KG|AG)\b/i.test(x))||"";
 const ref=lines.map(x=>x.match(/^LIEFERSCHEIN\s*(?:(?:[- ]?Nr\.?|nummer)\s*)?[:#]?\s*(\S+(?:\/\S+)*)\s*$/i)).find(Boolean)?.[1]||"";
 const d=lines.map(x=>x.match(/(?:Lieferdatum|Lieferscheindatum|\bAB\/\S+)\s*[:\-]?\s*(\d{1,2})[./](\d{1,2})[./](\d{4})/i)).find(Boolean);
 const date=d?d[3]+"-"+d[2].padStart(2,"0")+"-"+d[1].padStart(2,"0"):"";
 const packColumn=lines.some(line=>/^Produkt\b.*\bMenge\s+Einheit\s+Pkg\s+Status\b/i.test(line));
 const blocks=[];let current=null;
 for(const line of lines){
  if(/^(?:Gesamtgewicht|Gewicht|HS\s*Code|AB\/|Lieferschein|Lieferadresse|Rechnungsadresse|Auftrag\s+Datum|Produkt\s+Zusatzinfo|Die Ware|Tel\.|UID|IBAN)/i.test(line))continue;
  const bracket=line.match(/^\[([^\]]+)\]/);
  const known=!bracket&&line.split(/\s+/).slice(0,3).find(token=>matching(items,token));
  if(bracket||known){current={sku:bracket?bracket[1]:known,lines:[line]};blocks.push(current)}
  else if(current&&/^\d[\d.,]*\s*(m²|m2|m³|m3|lfm|lm|Stück|Stk\.?|ST\.?|kg|Packungen?|Pkg|Pck|Rollen?|Kartuschen?|Eimer)(?![A-Za-zÄÖÜäöüß0-9])/i.test(line))current.lines.push(line);
  else if(/\b\d+(?:[.,]\d+)*\s*(m²|m2|m³|m3|lfm|lm|Stück|Stk\.?|ST\.?|kg|Packungen?|Pkg|Pck|Rollen?|Kartuschen?|Eimer)(?![A-Za-zÄÖÜäöüß0-9])/i.test(line)){current={sku:"",lines:[line]};blocks.push(current)}
 }
 return {supplier,ref,date,rows:blocks.map(b=>{
  const raw=b.lines.join(" "),i=matching(items,b.sku);
  const matches=[...raw.matchAll(/\b(\d+(?:[.,]\d+)*)\s*(m²|m2|m³|m3|lfm|lm|Stück|Stk\.?|ST\.?|kg|Packungen?|Pkg|Pck|Rollen?|Kartuschen?|Eimer)(?![A-Za-zÄÖÜäöüß0-9])/gi)];
  const native=matches.length===1?{qty:number(matches[0][1]),unit:unit(matches[0][2])}:null;
  // A supplier may show both Stück and Pkg. Check both against the verified
  // carton size; a price denominator (e.g. 1,000 pieces) is never that size.
  const pieces=matches.filter(m=>unit(m[2])==="piece"), packs=matches.filter(m=>unit(m[2])==="pack");
  const columnPack=packColumn&&native?.unit==="piece"?raw.slice(matches[0].index+matches[0][0].length).match(/^\s+(\d+(?:[.,]\d+)*)\s+Geliefert\s*$/i):null;
  const notDelivered=/\b(?:Rückstand|Nicht geliefert|Offen|Storniert)\s*$/i.test(raw);
  if ((pieces.length===1&&packs.length===1&&matches.length===2)||columnPack){
   const stated=number(columnPack?columnPack[1]:packs[0][1]);
   const converted=qtyConvert(number(pieces[0][1]),"piece",i);
   const consistent=!notDelivered&&i?.stock_unit==="pack"&&Number.isSafeInteger(stated)&&converted===stated;
   const source=pieces[0][0]+" / "+(columnPack?columnPack[1]+" Pkg":packs[0][0]);
   return {raw,sku:b.sku,itemId:i?.id||"",qty:consistent?converted:null,native:source,ambiguous:!consistent};
  }
  // A visible delivery status other than delivered, or an unparsed Pkg
  // column on a piece-to-pack line, must be checked manually.
  const unclearPackColumn=packColumn&&native?.unit==="piece"&&i?.stock_unit==="pack";
  return {raw,sku:b.sku,itemId:i?.id||"",qty:native&&!unclearPackColumn&&!notDelivered?qtyConvert(native.qty,native.unit,i):null,native:native?matches[0][0]:"",ambiguous:matches.length!==1||unclearPackColumn||notDelivered};
 })};
}
