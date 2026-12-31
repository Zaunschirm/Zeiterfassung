import {describe,it,expect} from 'vitest';
import {asWarehouseQty,buildIssueLines,retryRequest,findWarehouseItem,chargeText} from './warehouseCentral';
describe('warehouse central',()=>{
 it('whole packs or bars; fractional running meters',()=>{expect(asWarehouseQty('1,5',{quantity_step:1})).toBeNull();expect(asWarehouseQty('2,35',{quantity_step:.01})).toBe(2.35);expect(asWarehouseQty('0',{quantity_step:1})).toBeNull()});
 it('stable basket ordering and retry id',()=>{const p=buildIssueLines({b:2,a:1});expect(p).toEqual([{item_id:'a',qty:1},{item_id:'b',qty:2}]);const x=retryRequest(null,'issue',p,()=> 'ID1');expect(retryRequest(x,'issue',p,()=> 'ID2').id).toBe('ID1');expect(retryRequest(x,'issue',[{item_id:'a',qty:2}],()=> 'ID2').id).toBe('ID2')});
 it('only exact unambiguous scanned code',()=>{const items=[{sku:'WIM:123'},{sku:'WIM:456'}];expect(findWarehouseItem(items,'wim:123')).toBe(items[0]);expect(findWarehouseItem(items,'123')).toBeNull();expect(findWarehouseItem([items[0],items[0]],'WIM:123')).toBeNull()});
 it('charge amount separate from stock unit',()=>{expect(chargeText({charge_factor:.024,charge_unit:'m3'},10)).toBe('0,24 m³')});
});


import {previewWarehouseStock} from "./warehouseCentral";
describe("Materiallistenvorschau",()=>{
 it("zeigt Rest und Fehlmenge ohne Reservierung",()=>{
  const item={stock:5,quantity_step:1};
  expect(previewWarehouseStock(item,3)).toEqual({valid:true,rest:2,missing:0});
  expect(previewWarehouseStock(item,3)).toEqual({valid:true,rest:2,missing:0});
  expect(item.stock).toBe(5);
  expect(previewWarehouseStock({...item,stock:2},3)).toEqual({valid:true,rest:-1,missing:1});
  expect(previewWarehouseStock({...item,stock:2},2)).toEqual({valid:true,rest:0,missing:0});
 });
 it("erhält Einheiten und null, lehnt ungültige Mengen ab",()=>{
  expect(previewWarehouseStock({stock:20.25,quantity_step:.01},8.25).rest).toBe(12);
  expect(previewWarehouseStock({stock:0,quantity_step:1},0).rest).toBe(0);
  expect(previewWarehouseStock({stock:5,quantity_step:1},1.5).valid).toBe(false);
  expect(previewWarehouseStock({stock:5,quantity_step:1},"").valid).toBe(false);
  expect(previewWarehouseStock(null,1).valid).toBe(false);
 });
});
import {buildReturnLine} from "./warehouseCentral";
describe("QR return to explicit original issue",()=>{
 it("requires selection, exact item and stock unit; partial amount only",()=>{
  const item={id:"a",stock_unit:"pack",quantity_step:1}, first={id:"x",item_id:"a",stock_unit:"pack",remaining:2,center_id:"job-a"},second={...first,id:"y",center_id:"job-b"};
  expect(buildReturnLine(null,1,item)).toBeNull();
  expect(buildReturnLine(first,1,item)).toEqual({movement_id:"x",qty:1});
  expect(buildReturnLine(second,1,item)).toEqual({movement_id:"y",qty:1});
  expect(buildReturnLine(first,3,item)).toBeNull();
  expect(buildReturnLine({...first,item_id:"b"},1,item)).toBeNull();
  expect(buildReturnLine({...first,stock_unit:"piece"},1,item)).toBeNull();
  expect(buildReturnLine(first,1.5,item)).toBeNull();
 });
 it("does not mistake unknown stock for zero",()=>{
  expect(previewWarehouseStock({stock:null,quantity_step:1},1).valid).toBe(false)
 });
});
import qr from "qrcode-generator";
import jsQR from "jsqr";
describe("QR label image round trip",()=>{
 it("decodes the two exact test labels without changing their content",()=>{
  for(const payload of ["WIM:71000-4550","QA-SECOND-LABEL"]){
   const code=qr(0,"M");code.addData(payload);code.make();
   const modules=code.getModuleCount(),scale=8,margin=4,size=(modules+2*margin)*scale;
   const pixels=new Uint8ClampedArray(size*size*4).fill(255);
   for(let y=0;y<modules;y++)for(let x=0;x<modules;x++)if(code.isDark(y,x))
    for(let j=0;j<scale;j++)for(let k=0;k<scale;k++){const i=4*((y+margin)*scale+j)*size+4*((x+margin)*scale+k);pixels[i]=pixels[i+1]=pixels[i+2]=0;}
   expect(jsQR(pixels,size,size)?.data).toBe(payload);
  }
 });
});
