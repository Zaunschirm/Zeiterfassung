export function normalizeWarehouseCode(value){return String(value??'').trim().toUpperCase()}
export function findWarehouseItem(items,code){
 const key=normalizeWarehouseCode(code), found=items.filter(i=>normalizeWarehouseCode(i.sku)===key);
 return found.length===1?found[0]:null;
}
export function asWarehouseQty(value,item){
 const q=Number(String(value??'').replace(',','.')),step=Number(item.quantity_step);
 if(!Number.isFinite(q)||q<=0||!Number.isFinite(step)||step<=0||Math.abs(q/step-Math.round(q/step))>1e-7)return null;
 return q;
}
export function buildIssueLines(cart){
 return Object.entries(cart).map(([item_id,qty])=>({item_id,qty:Number(qty)})).sort((a,b)=>a.item_id.localeCompare(b.item_id))
}
export function retryRequest(previous,action,payload,uuid=()=>crypto.randomUUID()){
 const fingerprint=JSON.stringify([action,payload]);
 return previous?.fingerprint===fingerprint?previous:{fingerprint,id:uuid()};
}
export const unitLabel=u=>({pack:'Packungen',piece:'Stk',roll:'Rollen',cartridge:'Kartuschen',lfm:'lfm',m2:'m²',m3:'m³',kg:'kg',bucket:'Eimer'})[u]||u;
export const chargeText=(item,qty)=>`${(Number(qty)*Number(item.charge_factor)).toLocaleString('de-AT',{maximumFractionDigits:6})} ${unitLabel(item.charge_unit)}`;

// A material plan is a forecast, not a reservation. Only actual stock is counted.
export function previewWarehouseStock(item,quantity){
 const q=Number(quantity), stock=Number(item?.stock);
 if(!item||item.stock==null||!Number.isFinite(stock)||quantity===''||!Number.isFinite(q)||q<0||(q!==0&&asWarehouseQty(q,item)==null))return {valid:false,rest:null,missing:null};
 const rest=Number((stock-q).toFixed(6));
 return {valid:true,rest,missing:Math.max(0,-rest)};
}

// A return must reference an explicit original issue, even if a single article matches.
export function buildReturnLine(candidate,quantity,item){
 if(!candidate||!item||candidate.item_id!==item.id||candidate.stock_unit!==item.stock_unit)return null;
 const qty=asWarehouseQty(quantity,item);
 return qty!==null&&qty<=Number(candidate.remaining)?{movement_id:candidate.id,qty}:null;
}
