// Municípios oficiais do IBGE (geo/municipios-ibge.json), usados para aceitar somente cidades reais por UF.
import {readFileSync} from 'node:fs';
import {dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';

const data=JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)),'geo','municipios-ibge.json'),'utf8'));
export const cityKey=value=>String(value??'').normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase().replace(/[’'`´]/g,"'").replace(/[^a-z0-9']+/g,' ').trim();
const index=new Map(Object.entries(data.states).map(([uf,list])=>[uf,new Map(list.map(([id,name])=>[cityKey(name),{id,name}]))]));

export const citiesOf=uf=>(data.states[String(uf||'').toUpperCase()]||[]).map(([,name])=>name);
// Devolve {id,name} com o nome oficial, ou null quando a cidade não existe naquela UF.
export const findCity=(uf,name)=>index.get(String(uf||'').toUpperCase())?.get(cityKey(name))||null;
export const geoSource=data.source;
