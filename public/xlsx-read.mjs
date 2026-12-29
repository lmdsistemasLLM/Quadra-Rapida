// Lê uma planilha do Excel (.xlsx) no navegador, sem biblioteca: devolve [{name, rows:[[texto]]}] por aba visível.
const text=bytes=>new TextDecoder().decode(bytes);
async function unzip(buffer){
 const view=new DataView(buffer),bytes=new Uint8Array(buffer);let end=bytes.length-22;
 while(end>=0&&view.getUint32(end,true)!==0x06054b50)end--;
 if(end<0)throw new Error('Este arquivo não é uma planilha do Excel (.xlsx).');
 const files=new Map();let at=view.getUint32(end+16,true);
 for(let n=view.getUint16(end+10,true);n>0;n--){
  const method=view.getUint16(at+10,true),size=view.getUint32(at+20,true),nameLength=view.getUint16(at+28,true),local=view.getUint32(at+42,true);
  files.set(text(bytes.subarray(at+46,at+46+nameLength)),{method,size,local});
  at+=46+nameLength+view.getUint16(at+30,true)+view.getUint16(at+32,true);
 }
 return async name=>{
  const f=files.get(name);if(!f)return '';
  const start=f.local+30+view.getUint16(f.local+26,true)+view.getUint16(f.local+28,true),data=bytes.subarray(start,start+f.size);
  if(f.method===0)return text(data);
  return new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
 };
}
const xml=s=>new DOMParser().parseFromString(s||'<x/>','application/xml');
const tags=(node,name)=>[...node.getElementsByTagNameNS('*',name)];
// Texto da célula, sem a leitura fonética (rPh) que algumas planilhas guardam junto.
const plain=node=>tags(node,'t').filter(t=>t.parentNode.localName!=='rPh').map(t=>t.textContent).join('');
const column=ref=>[...ref.replace(/\d+/g,'')].reduce((n,c)=>n*26+c.charCodeAt(0)-64,0)-1;

export async function readXlsx(buffer){
 const file=await unzip(buffer),book=xml(await file('xl/workbook.xml')),shared=tags(xml(await file('xl/sharedStrings.xml')),'si').map(plain);
 const links=new Map(tags(xml(await file('xl/_rels/workbook.xml.rels')),'Relationship').map(r=>[r.getAttribute('Id'),r.getAttribute('Target')]));
 const sheets=[];
 for(const s of tags(book,'sheet')){
  if(/hidden/i.test(s.getAttribute('state')||''))continue;// aba oculta
  const target=links.get(s.getAttribute('r:id')||s.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships','id'));if(!target)continue;
  const doc=xml(await file(target.startsWith('/')?target.slice(1):'xl/'+target)),rows=[];
  for(const r of tags(doc,'row')){
   const row=[];let next=0;
   for(const c of tags(r,'c')){
    const i=c.getAttribute('r')?column(c.getAttribute('r')):next;next=i+1;if(i>200)continue;
    const type=c.getAttribute('t'),raw=tags(c,'v')[0]?.textContent??'';
    row[i]=type==='s'?shared[Number(raw)]??'':type==='inlineStr'?plain(c):type==='e'?'':type==='b'?(raw==='1'?'Sim':'Não'):type==='str'||raw===''?raw:String(Number(Number(raw).toPrecision(15)));
   }
   const index=Number(r.getAttribute('r'))||rows.length+1;if(index>20000)break;
   rows[index-1]=Array.from(row,v=>v??'');
  }
  // Linhas vazias ficam como [] para o número da linha bater com o do Excel.
  sheets.push({name:s.getAttribute('name')||'',rows:Array.from(rows,r=>r??[])});
 }
 return sheets;
}
