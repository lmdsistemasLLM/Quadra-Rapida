// Previsão do tempo da arena pelo Open-Meteo (gratuito, sem chave): chuva, temperatura e condição por hora.
// Só informa: nenhuma reserva é cancelada ou alterada por causa da previsão (vale a regra da arena).
// Cache no banco mestre: cidade → coordenadas por 30 dias; previsão por 1 hora. Sem internet, a página segue sem clima.
const GEO='https://geocoding-api.open-meteo.com/v1/search',FORECAST='https://api.open-meteo.com/v1/forecast';
const HOUR=3600000,DAY=24*HOUR,MAX_DAYS=15;
const strip=value=>String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();

// Códigos WMO do Open-Meteo em português, com o ícone Phosphor e se o código é de chuva.
export function describeCode(code){
 const c=Number(code);
 if(c===0)return {text:'Céu limpo',icon:'sun',wetCode:false};
 if(c<=2)return {text:'Poucas nuvens',icon:'cloud-sun',wetCode:false};
 if(c===3)return {text:'Nublado',icon:'cloud',wetCode:false};
 if(c===45||c===48)return {text:'Neblina',icon:'cloud-fog',wetCode:false};
 if(c>=51&&c<=57)return {text:'Garoa',icon:'cloud-rain',wetCode:true};
 if((c>=61&&c<=67)||(c>=80&&c<=82))return {text:c>=65&&c<=67||c===82?'Chuva forte':'Chuva',icon:'cloud-rain',wetCode:true};
 if(c>=71&&c<=77||c===85||c===86)return {text:'Neve',icon:'snowflake',wetCode:true};
 if(c>=95)return {text:'Tempestade',icon:'cloud-lightning',wetCode:true};
 return {text:'Tempo instável',icon:'cloud',wetCode:false};
}

export function createWeather({db,fetchImpl=globalThis.fetch,now=()=>Date.now(),timeoutMs=6000}){
 db.exec('CREATE TABLE IF NOT EXISTS weather_cache(key TEXT PRIMARY KEY,data TEXT NOT NULL,fetched_at INTEGER NOT NULL)');
 const cached=(key,ttl)=>{const row=db.prepare('SELECT data,fetched_at FROM weather_cache WHERE key=?').get(key);return row&&now()-row.fetched_at<ttl?JSON.parse(row.data):undefined;};
 const keep=(key,data)=>{db.prepare('INSERT OR REPLACE INTO weather_cache VALUES(?,?,?)').run(key,JSON.stringify(data),now());return data;};
 async function get(url){
  const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),timeoutMs);
  try{const res=await fetchImpl(url,{signal:ctrl.signal,headers:{accept:'application/json'}});if(!res.ok)throw new Error('Open-Meteo '+res.status);return await res.json();}finally{clearTimeout(timer);}
 }
 // Coordenadas da cidade (IBGE) no estado informado; null quando não encontra.
 async function locate(city,state){
  const key='geo:'+strip(city)+'|'+strip(state);const hit=cached(key,30*DAY);if(hit!==undefined)return hit;
  const data=await get(`${GEO}?name=${encodeURIComponent(city)}&count=10&language=pt&countryCode=BR&format=json`);
  const states={AC:'acre',AL:'alagoas',AP:'amapa',AM:'amazonas',BA:'bahia',CE:'ceara',DF:'distrito federal',ES:'espirito santo',GO:'goias',MA:'maranhao',MT:'mato grosso',MS:'mato grosso do sul',MG:'minas gerais',PA:'para',PB:'paraiba',PR:'parana',PE:'pernambuco',PI:'piaui',RJ:'rio de janeiro',RN:'rio grande do norte',RS:'rio grande do sul',RO:'rondonia',RR:'roraima',SC:'santa catarina',SP:'sao paulo',SE:'sergipe',TO:'tocantins'};
  const wanted=states[String(state||'').toUpperCase()]||strip(state);
  const list=(data.results||[]).filter(r=>strip(r.name)===strip(city));
  const found=list.find(r=>strip(r.admin1)===wanted)||(list.length===1?list[0]:null);
  return keep(key,found?{lat:Number(found.latitude),lon:Number(found.longitude)}:null);
 }
 // Previsão por hora (HH:00) de uma data. null: cidade desconhecida, data fora do alcance ou serviço indisponível.
 async function day({city,state,date}){
  if(!city||!state||!/^\d{4}-\d{2}-\d{2}$/.test(String(date||'')))return null;
  const today=new Date(now()).toLocaleDateString('en-CA',{timeZone:'America/Sao_Paulo'}),ahead=(Date.parse(date+'T12:00:00Z')-Date.parse(today+'T12:00:00Z'))/DAY;
  if(ahead<0||ahead>MAX_DAYS)return null;
  try{
   const where=await locate(city,state);if(!where)return null;
   const key=`fc:${where.lat.toFixed(2)},${where.lon.toFixed(2)}:${date}`;const hit=cached(key,HOUR);if(hit!==undefined)return hit;
   const data=await get(`${FORECAST}?latitude=${where.lat}&longitude=${where.lon}&hourly=temperature_2m,precipitation_probability,weather_code&timezone=America%2FSao_Paulo&start_date=${date}&end_date=${date}`);
   const h=data.hourly||{},hours={};
   (h.time||[]).forEach((time,i)=>{const code=h.weather_code?.[i];hours[String(time).slice(11,16)]={temp:Math.round(Number(h.temperature_2m?.[i])),rain:Number(h.precipitation_probability?.[i])||0,code,...describeCode(code)};});
   return keep(key,Object.keys(hours).length?{date,hours}:null);
  }catch{return null;}
 }
 // Resumo para um horário (início–fim): pior chance de chuva, temperatura no início e a condição mais séria.
 function slot(forecast,start,end){
  if(!forecast)return null;const from=Number(start.slice(0,2)),to=Math.max(from,Number(end.slice(0,2))-(end.slice(3)==='00'?1:0));
  const list=[];for(let h=from;h<=to;h++){const x=forecast.hours[String(h).padStart(2,'0')+':00'];if(x)list.push(x);}if(!list.length)return null;
  const worst=list.reduce((a,b)=>(b.rain>a.rain||(b.rain===a.rain&&b.code>a.code))?b:a);
  return {temp:list[0].temp,rain:worst.rain,text:worst.text,icon:worst.icon,wet:worst.rain>=50||(worst.wetCode&&worst.rain>=30)};
 }
 return {day,slot,locate};
}
