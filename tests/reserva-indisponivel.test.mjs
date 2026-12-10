import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createPlatform} from '../platform.mjs';

// Página de reservas fechada mostra uma tela amigável, não o JSON de erro.
test('reserva indisponível mostra tela amigável',async t=>{
 const directory=await mkdtemp(join(tmpdir(),'quadra-indisp-'));
 const server=await createPlatform({dataDirectory:directory,mode:'test'});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 t.after(async()=>{await new Promise(r=>server.close(r));await rm(directory,{recursive:true,force:true});});
 const base='http://127.0.0.1:'+server.address().port;
 const page=await fetch(base+'/reservar/arena-que-nao-existe');
 assert.equal(page.status,404);assert.match(page.headers.get('content-type'),/text\/html/);
 const html=await page.text();assert.match(html,/Reservas indisponíveis/);assert.ok(!html.includes('{"error"'));
 const api=await fetch(base+'/reservar/arena-que-nao-existe/api/session');
 assert.equal(api.status,404);assert.equal((await api.json()).error,'Página de reservas indisponível.');
});
