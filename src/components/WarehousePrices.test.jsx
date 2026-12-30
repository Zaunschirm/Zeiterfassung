import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {describe,it,expect} from 'vitest';
import {WarehousePriceTable,priceFor,stockValue,priceSummary,mergePriceRows,displayPrice,priceTableCsv,rateMoney} from './WarehousePrices.jsx';
const base={id:'a',sku:'A',name:'Test',category:'Test',stock:10,stock_unit:'piece',charge_factor:4,charge_unit:'lfm',current_rate:2,rate_source:'TEST-BELEG'};
describe('Admin warehouse purchase and sale prices',()=>{
 it('applies exactly a 30% net markup, converting stock to billing unit',()=>{expect(priceFor(base,'sale')).toBeCloseTo(2.6);expect(stockValue(base)).toBe(80);expect(stockValue(base,'sale')).toBeCloseTo(104);});
 it('preserves empty prices and unconfirmed stock rather than claiming zero',()=>{expect(priceFor({...base,current_rate:null},'sale')).toBeNull();expect(stockValue({...base,stock:null})).toBeNull();expect(priceSummary([base,{...base,id:'b',current_rate:null},{...base,id:'c',stock:null}])).toEqual({known:80,priced:2,unpriced:1,open:1,missingPositive:1});});
 it('uses zero only as explicit confirmed value',()=>{expect(priceFor({...base,current_rate:0},'sale')).toBe(0);expect(stockValue({...base,stock:0})).toBe(0);});
 it('does not replace open public catalogue count with owner underlying zero',()=>{expect(mergePriceRows([{...base,stock:null}],[{...base,stock:0}])[0].stock).toBeNull();});
 it('separates the two tables and shows the invoice reference',()=>{const html=renderToStaticMarkup(<WarehousePriceTable rows={[base]} allRows={[base]} kind="sale"/>);expect(html).toContain('Verkaufspreistabelle');expect(html).toContain('VK = EK × 1,30');expect(html).toContain('TEST-BELEG');});
 it('displays two decimals without rounding the stored rates or values',()=>{const item={...base,current_rate:3.456789};expect(rateMoney(priceFor(item))).toContain('3,46');expect(priceFor(item)).toBe(3.456789);expect(stockValue(item)).toBeCloseTo(138.27156);});
 it('labels low-value piece pricing per 100 or 1000 in both tables and export',()=>{const item={...base,charge_unit:'piece',charge_factor:1,current_rate:0.00126,stock:75000};expect(displayPrice(item)).toEqual({amount:1.26,unit:'1000 Stk'});expect(displayPrice(item,'sale').amount).toBeCloseTo(1.638);expect(displayPrice({...item,current_rate:0.04})).toEqual({amount:4,unit:'100 Stk'});const html=renderToStaticMarkup(<WarehousePriceTable rows={[item]} allRows={[item]} kind="purchase"/>);expect(html).toContain('1,26');expect(html).toContain('1000 Stk');expect(priceTableCsv([item],'sale')).toContain('"1000 Stk";"1,64";"122,85"');expect(priceTableCsv([{...item,current_rate:null}])).toContain('"Stk";"";""');});
});
