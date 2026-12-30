import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {HELP,helpFor,helpHref,helpKey} from '../public/help-content.mjs';
import {navigation} from '../public/reference-ui.mjs';

const routes=(items,out=[])=>{for(const x of items){if(!x.route.startsWith('javascript:')&&x.route!=='sair')out.push(x.route);if(x.children)routes(x.children,out);}return out;};
// Fora do menu das arenas da plataforma.
const HIDDEN=['enviar-sms','configuracao-nota-fiscal'];

test('toda página do menu tem tutorial',()=>{
 const missing=[...new Set(routes(navigation))].filter(route=>!HIDDEN.includes(route)&&!helpKey({route}));
 assert.deepEqual(missing,[],'escreva o tutorial em public/help-content.mjs');
});

test('telas próprias e abas têm o seu tutorial',async()=>{
 const app=await readFile(new URL('../public/app.js',import.meta.url),'utf8');
 const tabs=[...app.match(/items=\[\['Professores'.*?\]\];/)[0].matchAll(/','([a-z-]+)'\]/g)].map(x=>x[1]);assert.equal(tabs.length,9);
 for(const tab of tabs)assert.equal(helpKey({route:'escolinha',tab}),'escolinha?'+tab);
 for(const [,route,view] of app.matchAll(/state\.route==='([a-z-]+)'&&state\.view==='([a-z-]+)'\)\{/g))assert.equal(helpKey({route,view}),`${route}/${view}`,`${route}/${view} sem tutorial`);
 assert.equal(helpFor({route:'escolinha'}).title,'Professores');assert.equal(helpFor({route:'quadras',view:'cadastrar'}).title,'Quadras');assert.equal(helpFor({route:'nao-existe'}).title,'Ajuda');
});

test('textos completos e links válidos',()=>{
 for(const [key,h] of Object.entries(HELP)){
  assert.ok(h.title&&h.what.length>20&&h.steps.length,key);
  for(const x of [h.what,...h.steps,...h.tips]){assert.equal((x.match(/\*\*/g)||[]).length%2,0,`${key}: negrito aberto`);assert.match(x,/[.?]$/,`${key}: ${x}`);assert.doesNotMatch(x,/[—→]/,key);}
  for(const link of h.links)assert.ok(HELP[link],`${key}: link ${link} não existe`);
 }
 assert.equal(helpHref('escolinha?aulas'),'#escolinha/listar?tab=aulas');assert.equal(helpHref('quadras/bloqueios'),'#quadras/bloqueios');
});
