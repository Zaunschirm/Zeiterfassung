import {describe,it,expect} from 'vitest';
import {parsePhotoInventory} from './WarehousePhotoInventory.jsx';
const row={id:'INV-001',group:'Muster',name:'Test 4 × 50',quantity:'2x',packs:'2',qr:'WIM:TEST-001',label:'Test'};
const data=rows=>({schema:'hbz-inventur-vorschau-v1',rows});
describe('private photo inventory review import',()=>{
 it('retains the original quantity, excludes unrecognized price/stock fields',()=>{const r=parsePhotoInventory(data([{...row,price:8,stock:20}])).rows[0];expect(r.quantity).toBe('2x');expect(r.qr).toBe('WIM:TEST-001');expect(r.price).toBeUndefined();expect(r.stock).toBeUndefined();});
 it('preserves unknown counts and unmatched QR',()=>{const r=parsePhotoInventory(data([{...row,quantity:'unklar',qr:'',label:''}])).rows[0];expect(r.quantity).toBe('unklar');expect(r.qr).toBe('');});
 it('rejects duplicate IDs, codes and unsafe identifiers',()=>{expect(()=>parsePhotoInventory(data([row,row]))).toThrow();expect(()=>parsePhotoInventory(data([row,{...row,id:'INV-002'}]))).toThrow();expect(()=>parsePhotoInventory(data([{...row,qr:'<script>'}]))).toThrow();});
});
