import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';

// .env salvo pelo Bloco de Notas começa com BOM: a primeira variável não pode se perder.
test('.env com BOM do Bloco de Notas mantém APP_PUBLIC_URL',async t=>{
 const directory=await mkdtemp(join(tmpdir(),'quadra-bom-'));t.after(()=>rm(directory,{recursive:true,force:true}));
 const env=join(directory,'.env');await writeFile(env,'﻿APP_PUBLIC_URL=https://quadra.example.com\r\nPORT=1\r\n');
 const out=execFileSync(process.execPath,['--no-warnings','--env-file='+env,'--input-type=module','-e',`await import(${JSON.stringify(new URL('../platform.mjs',import.meta.url).href)}).catch(()=>{});console.log(JSON.stringify(process.env.APP_PUBLIC_URL||''))`],{env:{PATH:process.env.PATH},encoding:'utf8'});
 assert.equal(out.trim().split('\n').pop(),'"https://quadra.example.com"');
});
