import { describe,it,expect,vi } from 'vitest';
import crypto from 'node:crypto';
import { issueDataSession,verifyAppToken } from './dataAuth.js';
describe('server data identities',()=>{
 it('rejects forged, expired and malformed app tokens',()=>{
  const secret='test-secret';const payload=Buffer.from(JSON.stringify({id:15,exp:Math.floor(Date.now()/1000)+60})).toString('base64url');
  const token=payload+'.'+crypto.createHmac('sha256',secret).update(payload).digest('base64url');
  expect(verifyAppToken(token,secret).id).toBe(15);
  expect(verifyAppToken(token+'x',secret)).toBeNull();
  expect(verifyAppToken(token,'other')).toBeNull();
  expect(verifyAppToken('bad','test')).toBeNull();
 });
 it('issues only sessions whose server metadata matches the employee',async()=>{
  const fetchImpl=vi.fn().mockResolvedValue({ok:true,json:async()=>({access_token:'access',refresh_token:'refresh',user:{app_metadata:{application:'hbz-time',employee_id:'15'}}})});
  expect(await issueDataSession({id:15},{url:'https://test',key:'service',secret:'test',fetchImpl})).toEqual({access_token:'access',refresh_token:'refresh'});
  await expect(issueDataSession({id:16},{url:'https://test',key:'service',secret:'test',fetchImpl})).rejects.toThrow('Datenidentität');
 });
});
