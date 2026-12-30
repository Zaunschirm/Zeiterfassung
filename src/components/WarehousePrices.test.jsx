import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {describe,it,expect} from 'vitest';
import {WarehousePriceTable,priceFor,stockValue,priceSummary,mergePriceRows} from './WarehousePrices.jsx';
const base={id:'a',sku:'A',name:'Test',category:'Test',stock:10,stock_unit:'piece',charge_factor:4,charge_unit:'lfm',current_rate:2,rate_source:'TEST-BELEG'};
describe('Admin warehouse purchase and sale prices',()=>{
 it('applies exactly a 30% net markup, converting stock to billing unit',()=>{expect(priceFor(base,'sale')).toBeCloseTo(2.6);expect(stockValue(base)).toBe(80);expect(stockValue(base,'sale')).toBeCloseTo(104);});
 it('preserves empty prices and unconfirmed stock rather than claiming zero',()=>{expect(priceFor({...base,current_rate:null},'sale')).toBeNull();expect(stockValue({...base,stock:null})).toBeNull();expect(priceSummary([base,{...base,id:'b',current_rate:null},{...base,id:'c',stock:null}])).toEqual({known:80,priced:2,unpriced:1,open:1,missingPositive:1});});
 it('uses zero only as explicit confirmed value',()=>{expect(priceFor({...base,current_rate:0},'sale')).toBe(0);expect(stockValue({...base,stock:0})).toBe(0);});
 it('does not replace open public catalogue count with owner underlying zero',()=>{expect(mergePriceRows([{...base,stock:null}],[{...base,stock:0}])[0].stock).toBeNull();});
 it('separates the two tables and shows the invoice reference',()=>{const html=renderToStaticMarkup(<WarehousePriceTable rows={[base]} allRows={[base]} kind="sale"/>);expect(html).toContain('Verkaufspreistabelle');expect(html).toContain('VK = EK × 1,30');expect(html).toContain('TEST-BELEG');});
});
