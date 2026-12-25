import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import InventoryLauncher, {canSeeWarehousePreview} from './InventoryLauncher.jsx';
const owner={id:1,role:'admin',name:'Stefan Zaunschirm',disabled:true,active:false,permissions:{}};
describe('owner-only isolated warehouse preview',()=>{
 it('opens preview for the admin owner even when excluded from active employees',()=>{
   const markup=renderToStaticMarkup(<InventoryLauncher currentUser={owner} role="admin"/>);
   expect(markup).toContain('Neue Lagerverwaltung – Testversion');
   expect(markup).toContain('sandbox="allow-scripts allow-downloads allow-modals"');
   expect(markup).toContain('Keine echten Buchungen');
   expect(markup).toContain('Zur bisherigen Lagerverwaltung');
   expect(markup).not.toContain('src="/lagerverwaltung/index.html');
 });
 it('keeps existing view for employees, unrelated admin, and read-only identity',()=>{
   for(const user of [{id:2,role:'mitarbeiter',name:'Test Employee'},{id:3,role:'admin',name:'Other Admin'},{...owner,permissions:{readOnly:true}},{...owner,role:"mitarbeiter"},null]){
     expect(canSeeWarehousePreview(user,user?.role)).toBe(false);
     const markup=renderToStaticMarkup(<InventoryLauncher currentUser={user} role={user?.role}/>);
     expect(markup).toContain('src="/lagerverwaltung/index.html');
     expect(markup).not.toContain('Neue Lagerverwaltung – Testversion');
   }
 });
});
