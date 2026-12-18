// Zip simples (sem compressão) para o download do robô de impressão. Sem dependências.
import {crc32} from 'node:zlib';

export function makeZip(files){
 const parts=[],central=[];let offset=0;
 const d=new Date(),time=(d.getHours()<<11)|(d.getMinutes()<<5)|(d.getSeconds()>>1),date=((d.getFullYear()-1980)<<9)|((d.getMonth()+1)<<5)|d.getDate();
 for(const {name,data} of files){
  const body=Buffer.isBuffer(data)?data:Buffer.from(String(data),'utf8'),file=Buffer.from(name,'utf8'),crc=crc32(body)>>>0;
  const local=Buffer.alloc(30);local.writeUInt32LE(0x04034b50,0);local.writeUInt16LE(20,4);local.writeUInt16LE(0x0800,6);local.writeUInt16LE(0,8);local.writeUInt16LE(time,10);local.writeUInt16LE(date,12);local.writeUInt32LE(crc,14);local.writeUInt32LE(body.length,18);local.writeUInt32LE(body.length,22);local.writeUInt16LE(file.length,26);local.writeUInt16LE(0,28);
  const head=Buffer.alloc(46);head.writeUInt32LE(0x02014b50,0);head.writeUInt16LE(20,4);head.writeUInt16LE(20,6);head.writeUInt16LE(0x0800,8);head.writeUInt16LE(0,10);head.writeUInt16LE(time,12);head.writeUInt16LE(date,14);head.writeUInt32LE(crc,16);head.writeUInt32LE(body.length,20);head.writeUInt32LE(body.length,24);head.writeUInt16LE(file.length,28);head.writeUInt32LE(offset,42);
  parts.push(local,file,body);central.push(head,file);offset+=30+file.length+body.length;
 }
 const dir=Buffer.concat(central),end=Buffer.alloc(22);end.writeUInt32LE(0x06054b50,0);end.writeUInt16LE(files.length,8);end.writeUInt16LE(files.length,10);end.writeUInt32LE(dir.length,12);end.writeUInt32LE(offset,16);
 return Buffer.concat([...parts,dir,end]);
}
