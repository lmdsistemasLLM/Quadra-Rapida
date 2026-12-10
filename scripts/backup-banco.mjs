// Backup dos bancos SQLite do Quadra Rápida, seguro com o sistema no ar (VACUUM INTO gera uma
// cópia consistente mesmo com WAL). Copia também a chave local (platform.key): sem ela as
// credenciais criptografadas (SMTP, Mercado Pago, WhatsApp) não podem ser lidas.
// Uso: node --env-file-if-exists=.env scripts/backup-banco.mjs <pasta-de-backups> [quantos-manter]
// Chamado pelo Painel do Servidor (scripts\backup.ps1 e scripts\atualizar.ps1).
import {DatabaseSync} from 'node:sqlite';
import {mkdir,readdir,copyFile,rm,stat,access} from 'node:fs/promises';
import {join,resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const dataDirectory=resolve(root,process.env.PLATFORM_DATA_DIR||join('data','platform'));
const backupRoot=process.argv[2]&&resolve(process.argv[2]);
const keep=Math.max(1,Number(process.argv[3]||15));
if(!backupRoot){console.error('Informe a pasta de backups.');process.exit(1);}
try{await access(join(dataDirectory,'platform.sqlite'));}catch{console.error(`Banco não encontrado em ${dataDirectory}. Nada para copiar.`);process.exit(1);}

const stamp=new Date().toLocaleString('sv-SE',{timeZone:'America/Sao_Paulo'}).replace(/[-:]/g,'').replace(' ','-');
const destination=join(backupRoot,'quadra-rapida-'+stamp);
await mkdir(join(destination,'tenants'),{recursive:true});

const databases=[];
for(const name of await readdir(dataDirectory))if(name.endsWith('.sqlite'))databases.push(name);
try{for(const name of await readdir(join(dataDirectory,'tenants')))if(name.endsWith('.sqlite'))databases.push(join('tenants',name));}catch(error){if(error.code!=='ENOENT')throw error;}

let total=0;
for(const name of databases){
 const db=new DatabaseSync(join(dataDirectory,name));
 try{db.exec('PRAGMA busy_timeout=10000');db.prepare('VACUUM INTO ?').run(join(destination,name));}finally{db.close();}
 total+=(await stat(join(destination,name))).size;
}
try{await copyFile(join(dataDirectory,'platform.key'),join(destination,'platform.key'));console.log('Chave local (platform.key) copiada.');}
catch(error){if(error.code!=='ENOENT')throw error;console.log('Sem platform.key na pasta de dados (a chave vem de PLATFORM_ENCRYPTION_KEY). Guarde essa variável junto com o backup.');}
console.log(`Backup concluído: ${destination} (${databases.length} banco(s), ${(total/1024).toFixed(1)} KB)`);

// Mantém só os mais recentes.
const old=(await readdir(backupRoot)).filter(name=>/^quadra-rapida-\d{8}-\d{6}$/.test(name)).sort().reverse().slice(keep);
for(const name of old){await rm(join(backupRoot,name),{recursive:true,force:true});console.log('Backup antigo removido: '+name);}
