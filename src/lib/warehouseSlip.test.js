import {describe,it,expect} from "vitest";
import {parseWarehouseSlip} from "./warehouseSlip";
describe("warehouse slip OCR draft",()=>{
 const items=[{id:"a",sku:"WIM:TEST123",stock_unit:"piece",charge_unit:"piece",charge_factor:1,quantity_step:1},{id:"b",sku:"TEST-KG",stock_unit:"kg",charge_unit:"kg",charge_factor:1,quantity_step:.01},{id:"c",sku:"TEST-LATTE",stock_unit:"piece",charge_unit:"lfm",charge_factor:5,length_m:5,quantity_step:1}];
 it("joins a separated quantity line, excludes weight and HS code",()=>{const p=parseWarehouseSlip("Muster GmbH\nLIEFERSCHEIN LS-TEST\nAuftrag Datum Ausliefermethode Gewicht\nAB/TEST 24.12.2026 11,36 kg\n[TEST123] Klebeband\nHS Code: 39191080\nGesamtgewicht: 11,36 kg\n20,00 Stück 2,00 Geliefert",items);expect(p.ref).toBe("LS-TEST");expect(p.date).toBe("2026-12-24");expect(p.rows[0].qty).toBe(20)});
 it("does not confuse shipment header or package count with material kg",()=>{const p=parseWarehouseSlip("Muster GmbH\nLIEFERSCHEIN LS-TEST\nAB/TEST 24.12.2026 3.766,00 kg\n[TEST-KG] Dämmung 3.762,00 kg 198,00 Geliefert\nGesamtgewicht: 3.762,00 kg",items);expect(p.rows[0].qty).toBe(3762)});
 it("converts verified lfm to whole stock pieces; unknown and ambiguous remain review",()=>{const p=parseWarehouseSlip("[TEST-LATTE] 20 lfm\n[UNKNOWN] 5 Stk\n[TEST-LATTE] 5 Stk 20 lfm",items);expect(p.rows.map(x=>x.qty)).toEqual([4,null,null])});
 it("uses verified SKU or carton EAN to convert 500 ST to one 500-pack; dimensions alone are unresolved",()=>{
  const pack500={id:"pack500",sku:"DEMO:104491388",stock_unit:"pack",charge_unit:"piece",charge_factor:500,pack_size:500,quantity_step:1,supplier_articles:[{supplier_sku:"4019787601634"}]};
  const pack200={id:"pack200",sku:"DEMO:60162",stock_unit:"pack",charge_unit:"piece",charge_factor:200,pack_size:200,quantity_step:1};
  const p=parseWarehouseSlip("[104491388] HECO 3 × 45 TX10 500 ST\n[4019787601634] HECO 3 × 45 TX10 500 ST\nHECO 3 × 45 TX10 500 ST\n[60162] 500 ST",[pack500,pack200]);
  expect(p.rows.map(r=>[r.itemId,r.qty,r.native])).toEqual([["pack500",1,"500 ST"],["pack500",1,"500 ST"],["",null,"500 ST"],["pack200",null,"500 ST"]]);
 });
 it("rejects missing pack size, inconsistent pack/charge factor and ambiguous aliases",()=>{
  const i={id:"x",sku:"DEMO:PACK",stock_unit:"pack",charge_unit:"piece",charge_factor:500,quantity_step:1};
  expect(parseWarehouseSlip("[PACK] 500 ST",[i]).rows[0].qty).toBeNull();
  expect(parseWarehouseSlip("[PACK] 500 ST",[{...i,pack_size:200}]).rows[0].qty).toBeNull();
  const a={...i,pack_size:500,supplier_articles:[{supplier_sku:"DUP"}]};
  expect(parseWarehouseSlip("[DUP] 500 ST",[a,{...a,id:"y",sku:"OTHER"}]).rows[0].qty).toBeNull();
 });
 it("cross-checks exact KB7-64 piece and carton quantities, not the invoice price denominator",()=>{
  const item={id:"kb",sku:"WIM:KB7-64",stock_unit:"pack",charge_unit:"piece",charge_factor:10000,pack_size:10000,quantity_step:1,price_basis:1000};
  const header="Produkt Zusatzinfo Menge Einheit Pkg Status\n";
  const p=parseWarehouseSlip(header+"[KB7-64] Klammern (64 mm) 50.000,00 Stück 5,00 Geliefert\n[KB7-64] 50.000,00 Stück 4,00 Geliefert\n[KB7-64] 50.000,00 Stück 5,00 Rückstand\n[KB7-64] 50.000,00 Stück 5 Pkg\n[KB7-64] 50.000,00 Stück 4 Pkg\n[UNKNOWN] 50.000,00 Stück 5 Pkg",[item]);
  expect(p.rows.map(r=>r.qty)).toEqual([5,null,null,5,null,null]);
  expect(p.rows[0].native).toBe("50.000,00 Stück / 5,00 Pkg");
  expect(parseWarehouseSlip(header+"[KB7-64] 50.000,00 Stück 5,00 Geliefert",[{...item,pack_size:8000,charge_factor:8000}]).rows[0].qty).toBeNull();
  expect(parseWarehouseSlip(header+"[KB7-64] 50.000,00 Stück 5,00 Geliefert",[{...item,pack_size:undefined}]).rows[0].qty).toBeNull();
 });
 it("keeps BGN 35 mm and 50 mm exact identities distinct even with equal package sizes",()=>{
  const base={stock_unit:"pack",charge_unit:"piece",charge_factor:5000,pack_size:5000,quantity_step:1};
  const items=[{...base,id:"50",sku:"HZ:BGN-A2-50MM",supplier_articles:[{supplier_sku:"BGN-A2-50MM"}]},{...base,id:"35",sku:"HZ:BGN-A2-35MM"}];
  const p=parseWarehouseSlip("[BGN-A2-50MM] 5.000,00 Stück 1 Pkg\n[BGN-A2-35MM] 5.000,00 Stück 1 Pkg\nBGN A2 50 mm 5.000,00 Stück",items);
  expect(p.rows.map(r=>[r.itemId,r.qty])).toEqual([["50",1],["35",1],["",null]]);
 });
});
