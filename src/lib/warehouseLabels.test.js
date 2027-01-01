import {describe,it,expect} from "vitest";
import jsQR from "jsqr";
import {drawWarehouseLabel,warehouseLabelCode,printableWarehouseItems,filterWarehouseLabels,warehouseLabelCsv,labelSize} from "./warehouseLabels";
import {findWarehouseItem} from "./warehouseCentral";
const screw={id:"s",sku:"INV-001",name:"TG-SK 4,5 × 60 A2 Terrassenschraube Senkkopf/D-Kopf",category:"Schrauben / TG-SK",stock:0};
const anchor={id:"a",sku:"INV-034",name:"Fischer Fixanker FBN II 16/180 GS verzinkt (ca. 300 mm)",category:"Nägel, Klammern, Dübel & Anker / Fixanker FBN",stock:null};
const wood={id:"w",sku:"INV-300",name:"Fichte KVH 6 × 14",category:"Holz",stock:10};
function fakeCanvas(){
 let pixels;const printed=[];
 const canvas={width:0,height:0,getContext(){
   pixels=new Uint8ClampedArray(canvas.width*canvas.height*4).fill(255);
   return {fillStyle:"#fff",fillRect(x,y,w,h){if(this.fillStyle==="#000")for(let j=y;j<y+h;j++)for(let k=x;k<x+w;k++){const p=(j*canvas.width+k)*4;pixels[p]=pixels[p+1]=pixels[p+2]=0;}},measureText(s){return {width:s.length*parseInt(this.font.match(/(\d+)px/)[1])*0.57};},fillText(s){printed.push(s);}};
 },pixels:()=>pixels,printed};
 return canvas;
}
describe("central warehouse labels",()=>{
 it("encodes the exact SKU, matching scanner lookup, even for zero or unknown stock",()=>{
   for(const i of [screw,anchor,wood]){
     const canvas=drawWarehouseLabel(fakeCanvas(),i);
     expect(canvas.height).toBe(127);
     expect(canvas.width).toBe(520);
     expect(labelSize.inkHeightMm).toBeLessThan(18);
     const result=jsQR(canvas.pixels(),canvas.width,canvas.height);
     expect(result?.data).toBe(i.sku);
     expect(canvas.printed.join(" ")).not.toContain(i.sku);
     expect(findWarehouseItem([screw,anchor,wood],result.data)).toBe(i);
   }
 });
 it("rejects ambiguous/archived articles and invalid codes",()=>{
   expect(printableWarehouseItems([screw,{...screw,id:"duplicate",sku:"inv-001"},anchor,{...wood,active:false},{id:"bad",sku:"https://bad",name:"bad",category:"bad"}])).toEqual([anchor]);
   expect(()=>warehouseLabelCode({sku:"https://outside.example"})).toThrow();
 });
 it("filters both screws and anchors together, while matching size and SKU",()=>{
   const all=printableWarehouseItems([screw,anchor,wood]);
   expect(filterWarehouseLabels(all,{group:"Schrauben & Befestigungsmaterial"}).map(i=>i.id).sort()).toEqual(["a","s"]);
   expect(filterWarehouseLabels(all,{query:"6x14"})).toEqual([wood]);
   expect(filterWarehouseLabels(all,{query:"FBN 16/180"})).toEqual([anchor]);
 });
 it("CSV exports exact QR codes, without prices or stock",()=>{
   const csv=warehouseLabelCsv([{...screw,current_rate:9.99,stock:88888}]);
   expect(csv).toContain('"INV-001","TG-SK');
   expect(csv).toContain(',"","INV-001"');
   expect(csv).not.toContain("9.99");
   expect(csv).not.toContain("88888");
   expect(warehouseLabelCsv([{...screw,name:"=malicious"}])).toContain('"\'=malicious"');
 });
});

import {warehouseLabelDescription,splitWarehouseStrips,warehouseStripWidth,warehouseStripMm,stripGap,drawWarehouseStrip} from "./warehouseLabels";
describe("multiple labels on a continuous 24 mm tape",()=>{
 it("describes known heads and threads without inventing unknown ones",()=>{
   expect(warehouseLabelDescription({name:"TG-TK 8 × 160",category:"Schrauben / TG-TK"})).toBe("Teilgewinde · Tellerkopf");
   expect(warehouseLabelDescription({name:"VG-ZK 8 × 300"})).toBe("Vollgewinde · Zylinderkopf");
   expect(warehouseLabelDescription(screw)).toBe("Teilgewinde");
   expect(warehouseLabelDescription({name:"TG-TK 8 × 50 Edelstahl A2",category:"Schrauben / TK - Gewinde offen"})).toBe("Gewinde offen · Tellerkopf");
   expect(warehouseLabelDescription({name:"Terrassenschraube Edelstahl T-Kopf 4 × 40"})).toContain("Terrassenkopf");
   expect(warehouseLabelDescription({name:"SFS WT-T 8,2 × 330"})).toBe("");
 });
 it("partitions without skipping or duplicating items and keeps every strip well below 500 mm",()=>{
   const all=Array.from({length:284},(_,i)=>({id:i}));
   for(const n of [2,3,4,5,6]){
     const strips=splitWarehouseStrips(all,n);
     expect(strips.flat()).toEqual(all);
     expect(strips.every(s=>s.length<=n)).toBe(true);
     expect(warehouseStripMm(n)).toBeLessThan(460);
   }
   expect(()=>splitWarehouseStrips(all,7)).toThrow();
 });
 it("places original-sized labels side by side and draws scissors marks only within the gap",()=>{
   const draws=[],marks=[];
   const canvas={width:0,height:0,getContext:()=>({fillStyle:"#fff",fillRect(...args){if(this.fillStyle==="#000")marks.push(args);},drawImage(source,x,y){draws.push([source,x,y]);}})};
   const make=i=>({sku:i.sku,width:520,height:127});
   drawWarehouseStrip(canvas,[screw,anchor,wood],make);
   expect(canvas.width).toBe(warehouseStripWidth(3));expect(canvas.height).toBe(127);
   expect(draws).toEqual([[make(screw),0,0],[make(anchor),520+stripGap,0],[make(wood),2*(520+stripGap),0]]);
   expect(marks.length).toBeGreaterThan(0);
   expect(marks.every(([x,y,w,h])=>[0,1].some(i=>x>=i*(520+stripGap)+520&&x+w<=(i+1)*(520+stripGap)))).toBe(true);
 });
});
