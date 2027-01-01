import qrCode from "qrcode-generator";
import {normalizeWarehouseCode} from "./warehouseCentral.js";

// PT-P710BT: 180 dpi, maximum 18 mm print height on 24 mm tape.
export const labelSize={width:520,height:127,tapeMm:24,inkWidthMm:520*25.4/180,inkHeightMm:127*25.4/180};
export const warehouseLabelGroups=["Schrauben & Befestigungsmaterial","Holz","Kleber, Bänder & Bahnen","Weitere Materialien"];
export function labelGroup(i){
  const c=String(i.category||""),n=String(i.name||"");
  if(/^(kvh|bsh|holz|schnittholz|latten?|staffel[n]?|glattkantbretter|nut.?und.?feder|n\+f|rauschalung|rauhschalung|platten?)\b/i.test(c)||(/^Ergänzungen \/ Holz, Baustoffe und Zubehör$/i.test(c)&&/^(OSB\b|Nut-und-Feder-Schalung\b|Lärchenlatten\b|Fichten-Dachlatten\b|Fichtenstaffel\b|Fichte-Glattkantbretter\b|Fichten-Rauschalung\b)/i.test(n)))return "Holz";
  if(/^(Schrauben|Nägel, Klammern, Dübel & Anker|Verbinder, Gewindestangen & Zubehör)/i.test(c))return "Schrauben & Befestigungsmaterial";
  if(/^Kleber, Bänder & Bahnen/i.test(c))return "Kleber, Bänder & Bahnen";
  return "Weitere Materialien";
}
export function warehouseLabelCode(item){
  const code=normalizeWarehouseCode(item?.sku);
  // Only article IDs; never encode prices, stock, URLs or supplier guesses.
  if(!/^[A-Z0-9][A-Z0-9_.:/-]{0,40}$/.test(code)||code.includes("://")) throw new Error("Ungültige Artikelnummer.");
  return code;
}
export function printableWarehouseItems(rows){
  const active=rows.filter(i=>i.active!==false), counts=new Map();
  for(const i of active){const code=normalizeWarehouseCode(i.sku);counts.set(code,(counts.get(code)||0)+1);}
  return active.filter(i=>{try{return !!i.name&&counts.get(warehouseLabelCode(i))===1;}catch{return false;}})
    .sort((a,b)=>String(a.category||"").localeCompare(String(b.category||""),"de")||a.sku.localeCompare(b.sku,"de",{numeric:true}));
}
const searchKey=s=>String(s??"").toLocaleLowerCase("de-AT").replace(/\s*[x×]\s*/g,"x");
// Expand only established catalogue abbreviations, without replacing the name or
// guessing missing characteristics of specialty screws.
export function warehouseLabelDescription(item){
  const name=String(item?.name||"").trim(),category=String(item?.category||"");
  const match=name.match(/^(TG|VG)\s*[-–]\s*(SK|TK|ZK)\b/i);
  if(match){
    const head={SK:"Senkkopf",TK:"Tellerkopf",ZK:"Zylinderkopf"}[match[2].toUpperCase()];
    const thread=/Gewinde offen/i.test(category)?"Gewinde offen":match[1].toUpperCase()==="TG"?"Teilgewinde":"Vollgewinde";
    return [head,thread].filter(word=>!name.toLowerCase().includes(word.toLowerCase())).join(" · ");
  }
  if(/Terrassenschraube/i.test(name)&&/\bT-Kopf\b/i.test(name))return "Terrassenkopf (T-Kopf)";
  return "";
}
export function warehouseLabelTitle(item){
  const name=String(item.name||"").trim(), dimensions=String(item.dimensions||"").trim();
  return dimensions&&!searchKey(name).includes(searchKey(dimensions))?name+" · "+dimensions:name;
}

export function filterWarehouseLabels(items,{query="",group="",category=""}={}){
  const tokens=searchKey(query).trim().split(/\s+/).filter(Boolean);
  return items.filter(i=>(!group||labelGroup(i)===group)&&(!category||i.category===category)&&tokens.every(t=>searchKey([i.name,i.sku,i.dimensions,i.category,warehouseLabelDescription(i)].join(" ")).includes(t)));
}
export function drawWarehouseLabel(canvas,item){
  const code=warehouseLabelCode(item);
  canvas.width=labelSize.width;canvas.height=labelSize.height;
  const ctx=canvas.getContext("2d");
  if(!ctx)throw new Error("Etikett konnte nicht erstellt werden.");
  ctx.fillStyle="#fff";ctx.fillRect(0,0,canvas.width,canvas.height);ctx.fillStyle="#000";
  const qr=qrCode(0,"M");qr.addData(code);qr.make();
  const modules=qr.getModuleCount(), dot=Math.floor(canvas.height/(modules+8));
  if(dot<3)throw new Error("Der Artikelcode ist zu lang für ein gut lesbares 24-mm-Etikett.");
  const size=(modules+8)*dot, top=Math.floor((canvas.height-size)/2), left=4;
  for(let r=0;r<modules;r++)for(let c=0;c<modules;c++)if(qr.isDark(r,c))ctx.fillRect(left+(c+4)*dot,top+(r+4)*dot,dot,dot);
  const x=left+size+9, width=canvas.width-x-8;
  const title=warehouseLabelTitle(item),description=warehouseLabelDescription(item);
  function wrap(text){
    const lines=[];let line="";
    for(const word of text.split(/\s+/u)){
      if(line&&ctx.measureText(line+" "+word).width>width){lines.push(line);line="";}
      if(ctx.measureText(word).width>width){
        for(const char of word){if(ctx.measureText(line+char).width>width){lines.push(line);line="";}line+=char;}
      }else line+=line?" "+word:word;
    }
    if(line)lines.push(line);
    return lines;
  }
  let px=26, lines=[];
  for(;px>=15;px--){ctx.font="700 "+px+"px Arial, sans-serif";lines=[...wrap(title),...wrap(description)];if(lines.length*(px+2)<=94)break;}
  if(lines.length*(Math.max(px,15)+2)>94)throw new Error("Artikelbezeichnung ist zu lang. Bitte Artikelnummer "+code+" im Lager prüfen.");
  px=Math.max(px,15);ctx.font="700 "+px+"px Arial, sans-serif";ctx.textBaseline="top";
  const step=px+2, start=Math.max(2,Math.floor((canvas.height-lines.length*step-24)/2));
  lines.forEach((s,i)=>ctx.fillText(s,x,start+i*step));
  ctx.font="600 20px Arial, sans-serif";ctx.fillText(code,x,start+lines.length*step+4,width);
  return canvas;
}
export function warehouseLabelCsv(items){
  const field=s=>'"'+String(s??"").replace(/^[\s]*[=+@-]/,"'$&").replace(/"/g,'""')+'"';
  return "\ufeff"+[["Artikelnummer","Bezeichnung","Abmessung","QR-Code"],...items.map(i=>[warehouseLabelCode(i),[i.name,warehouseLabelDescription(i)].filter(Boolean).join(" · "),i.dimensions||"",warehouseLabelCode(i)])].map(row=>row.map(field).join(",")).join("\r\n");
}
export function warehouseLabelFilename(item){return "Etikett-"+warehouseLabelCode(item).replace(/[^A-Z0-9_.-]/g,"_")+".png";}
export function makeLabelCanvas(item){return drawWarehouseLabel(document.createElement("canvas"),item);}
export function canvasBlob(canvas){return new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(new Error("Etikett konnte nicht gespeichert werden.")),"image/png"));}
export function downloadLabelFile(blob,name){
  const url=URL.createObjectURL(blob),link=document.createElement("a");
  link.href=url;link.download=name;document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
}
export async function makeLabelZip(items){
  const {default:JSZip}=await import("jszip");
  const zip=new JSZip();
  for(const [index,i] of items.entries()){
    // Use the ordinal as well; punctuation in two distinct SKUs must never overwrite a file.
    const filename=String(index+1).padStart(3,"0")+"-"+warehouseLabelFilename(i);
    zip.file(filename,new Uint8Array(await (await canvasBlob(makeLabelCanvas(i))).arrayBuffer()));
  }
  return zip.generateAsync({type:"blob"});
}
export async function makeLabelPdf(items){
  const {jsPDF}=await import("jspdf");
  const doc=new jsPDF({orientation:"portrait",unit:"mm",format:"a4",compress:true});
  // 2 columns x 10 rows: each outlined cell is 88 x 24 mm, the ink area is
  // 73.38 x 17.92 mm. Print at actual size, not scale-to-fit.
  const cellW=88,cellH=24;
  items.forEach((item,index)=>{
    const at=index%20;if(index&&at===0)doc.addPage();
    if(at===0){doc.setFontSize(11);doc.setTextColor(0);doc.text("Holzbau Zaunschirm | Lageretiketten | 100 % / Tatsächliche Größe",13,12);}
    const x=13+(at%2)*94,y=19+Math.floor(at/2)*26;
    doc.setDrawColor(180);doc.setLineWidth(0.15);doc.rect(x,y,cellW,cellH);
    doc.addImage(makeLabelCanvas(item).toDataURL("image/png"),"PNG",x+(cellW-labelSize.inkWidthMm)/2,y+(cellH-labelSize.inkHeightMm)/2,labelSize.inkWidthMm,labelSize.inkHeightMm);
  });
  return doc.output("blob");
}

// Keep each printed code at the same dot size as the verified single label.
// Six labels plus gaps use at most 452 mm ink length, safely below 500 mm.
export const stripGap=16;
export function splitWarehouseStrips(items,perStrip=4){
  if(!Number.isInteger(perStrip)||perStrip<2||perStrip>6)throw new Error("Bitte 2 bis 6 Etiketten pro Streifen wählen.");
  const strips=[];
  for(let i=0;i<items.length;i+=perStrip)strips.push(items.slice(i,i+perStrip));
  return strips;
}
export function warehouseStripWidth(count){
  if(!Number.isInteger(count)||count<1||count>6)throw new Error("Ein Druckstreifen enthält 1 bis 6 Etiketten.");
  return count*labelSize.width+(count-1)*stripGap;
}
export function warehouseStripMm(count){return warehouseStripWidth(count)*25.4/180;}
export function drawWarehouseStrip(canvas,items,makeCanvas=makeLabelCanvas){
  canvas.width=warehouseStripWidth(items.length);canvas.height=labelSize.height;
  const ctx=canvas.getContext("2d");if(!ctx)throw new Error("Druckstreifen konnte nicht erstellt werden.");
  ctx.fillStyle="#fff";ctx.fillRect(0,0,canvas.width,canvas.height);ctx.imageSmoothingEnabled=false;
  items.forEach((item,index)=>{
    const x=index*(labelSize.width+stripGap);
    ctx.drawImage(makeCanvas(item),x,0);
    if(index<items.length-1){
      // Dotted scissors line only in the blank inter-label gap.
      ctx.fillStyle="#000";
      for(let y=4;y<canvas.height-4;y+=12)ctx.fillRect(x+labelSize.width+Math.floor(stripGap/2),y,2,6);
    }
  });
  return canvas;
}
export function warehouseStripFilename(index,total){return "Lager-QR-Streifen-"+String(index+1).padStart(3,"0")+"-von-"+String(total).padStart(3,"0")+".png";}
export async function makeStripZip(items,perStrip){
  const {default:JSZip}=await import("jszip");
  const zip=new JSZip(),strips=splitWarehouseStrips(items,perStrip);
  for(const [index,strip] of strips.entries()){
    const data=await canvasBlob(drawWarehouseStrip(document.createElement("canvas"),strip));
    zip.file(warehouseStripFilename(index,strips.length),new Uint8Array(await data.arrayBuffer()));
  }
  return zip.generateAsync({type:"blob"});
}
