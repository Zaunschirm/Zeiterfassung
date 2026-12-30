import {describe, expect, it, vi, beforeEach} from 'vitest';
import {normalizeWarehouseCenters,buildWarehouseBookingPreview,fetchWarehouseCenters} from './WarehouseBookingPreview.jsx';
import {ensureDataSession,supabase} from '../lib/supabase';

vi.mock('../lib/supabase',()=>({ensureDataSession:vi.fn(),supabase:{rpc:vi.fn()}}));
const pId='P:11111111-2222-4333-a444-555555555555';
const centers=[{id:pId,label:'Projekt 2027 · Baustelle A',current_rate:67},{id:'I-WERK',label:'unused wrong ID'}];
const goodCenters=[centers[0],{id:'I:WERK',label:'Werkstatt'}];
beforeEach(()=>vi.clearAllMocks());
describe('live cost centers in isolated booking preview',()=>{
 it('loads authenticated centers using read-only RPC only',async()=>{
   supabase.rpc.mockResolvedValue({data:goodCenters,error:null});
   const user={id:1};
   expect(await fetchWarehouseCenters(user)).toEqual(goodCenters.map(({id,label})=>({id,label})));
   expect(ensureDataSession).toHaveBeenLastCalledWith(user);
   expect(supabase.rpc).toHaveBeenCalledExactlyOnceWith('hbz_wh_centers');
 });
 it('rejects auth and loading failures without fake fallback',async()=>{
   await expect(fetchWarehouseCenters(null)).rejects.toThrow('Bitte anmelden');
   expect(supabase.rpc).not.toHaveBeenCalled();
   supabase.rpc.mockResolvedValue({data:null,error:new Error('Access denied')});
   await expect(fetchWarehouseCenters({id:1})).rejects.toThrow('Access denied');
 });
 it('does not silently accept malformed or duplicate center identifiers',()=>{
   expect(()=>normalizeWarehouseCenters(centers)).toThrow('Ungültige Kostenstellendaten');
   expect(()=>normalizeWarehouseCenters([...goodCenters,goodCenters[0]])).toThrow('Ungültige Kostenstellendaten');
   expect(()=>normalizeWarehouseCenters(null)).toThrow('Ungültige Kostenstellendaten');
 });
 it('shows actual names with stable IDs, no sample choices or rate data',()=>{
   const doc=buildWarehouseBookingPreview(goodCenters);
   expect(doc).toContain(`<optgroup label="Aktive Baustellen"><option value="${pId}">Projekt 2027 · Baustelle A</option>`);
   expect(doc).toContain('<optgroup label="Interne Kostenstellen"><option value="I:WERK">Werkstatt</option>');
   expect(doc).not.toContain('Musterbaustelle');expect(doc).not.toContain('current_rate');
   expect(doc).toContain('Keine echten Buchungen oder Bestandsänderungen.');
   expect(doc).not.toContain('hbz_wh_issue');expect(doc).not.toContain('hbz_wh_return');expect(doc).not.toContain('localStorage');
 });
 it('escapes untrusted project labels even in srcDoc',()=>{
   const doc=buildWarehouseBookingPreview([{id:pId,label:'A & B "<script>alert(123)</script>"' }]);
   expect(doc).toContain('A &amp; B &quot;&lt;script&gt;alert(123)&lt;/script&gt;&quot;');
   expect(doc).not.toContain('<script>alert(123)</script>');
 });
 it('keeps selection empty when the server returns no active centers',()=>{
   const doc=buildWarehouseBookingPreview([]);
   expect(doc).toContain('<select id="center"><option value="">Baustelle / Kostenstelle wählen …</option></select>');
   expect(doc).not.toContain('Musterbaustelle');
 });
});
