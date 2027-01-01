import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import InventoryLauncher, {canSeeWarehousePreview} from './InventoryLauncher.jsx';
import {CentralStockLabel} from './WarehouseCentralCatalog.jsx';
const owner={id:1,role:'admin',name:'Stefan Zaunschirm',disabled:true,active:false,permissions:{}};
describe('central warehouse and private backup',()=>{
 it('starts on direct warehouse dashboard and preserves private review and backup',()=>{
   const markup=renderToStaticMarkup(<InventoryLauncher currentUser={owner} role="admin"/>);
   expect(canSeeWarehousePreview(owner,'admin')).toBe(true);
   expect(markup).toContain('Gemeinsamer Lagerbestand');
   expect(markup).toContain('Private Prüf- und Testansicht');
   for(const label of ['Entnahme','Rückgabe','Lagerbestand','Buchungen'])expect(markup).toContain(label);
   expect(markup).toContain('Admin · Verwaltung');
   expect(markup).toContain('QR-Etiketten drucken');
   expect(markup).not.toContain('<b>Holz</b>');
   expect(markup).toContain('Lokale Altdaten sichern');
   expect(markup).not.toContain('src="/lagerverwaltung/index.html');
   expect(markup).not.toContain('Neue Lagerverwaltung – Testversion');
 });
 it('never exposes private review or legacy data export to other identities',()=>{
   for(const user of [{id:2,role:'mitarbeiter',name:'Test Employee'},{id:3,role:'admin',name:'Other Admin'},{...owner,permissions:{readOnly:true}},{...owner,role:"mitarbeiter"},null]){
     expect(canSeeWarehousePreview(user,user?.role)).toBe(false);
     const markup=renderToStaticMarkup(<InventoryLauncher currentUser={user} role={user?.role}/>);
     expect(markup).toContain('Gemeinsamer Lagerbestand');
     expect(markup).not.toContain('Lokale Altdaten sichern');
     expect(markup).not.toContain('Private Prüf- und Testansicht');
     expect(markup).not.toContain('QR-Etiketten drucken');
   }
 });
 it('gives employees exactly the two booking shortcuts, hiding prices and history',()=>{
   const markup=renderToStaticMarkup(<InventoryLauncher currentUser={{id:2,role:'mitarbeiter',name:'Mitarbeiter'}} role="mitarbeiter"/>);
   expect(markup.match(/class="inventory-shortcut /g)).toHaveLength(2);
   expect(markup).toContain('<b>Entnahme</b>');expect(markup).toContain('<b>Rückgabe</b>');
   expect(markup).not.toContain('<b>Holz</b>');expect(markup).not.toContain('<b>Buchungen</b>');expect(markup).not.toContain('Admin · Verwaltung');
 });
 it('distinguishes open counts from confirmed zero and uses correct unit',()=>{
   expect(renderToStaticMarkup(<CentralStockLabel item={{stock:null,stock_unit:"piece"}}/>)).toContain('Offen');
   expect(renderToStaticMarkup(<CentralStockLabel item={{stock:0,stock_unit:"piece"}}/>)).toContain('0 Stk');
   expect(renderToStaticMarkup(<CentralStockLabel item={{stock:25,stock_unit:"piece"}}/>)).toContain('25 Stk');
   expect(renderToStaticMarkup(<CentralStockLabel item={{stock:375,stock_unit:"m2"}}/>)).toContain('375 m²');
 });
});
