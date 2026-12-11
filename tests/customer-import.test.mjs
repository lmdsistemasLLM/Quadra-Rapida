import test from 'node:test';
import assert from 'node:assert/strict';
import {importCustomers,normalizeCustomer} from '../customer-import.mjs';
import {guessMapping,parseTable} from '../public/import-view.mjs';

test('importação reconhece colunas de outros sistemas e lê CSV com ; , ou tabulação',()=>{
 assert.deepEqual(guessMapping(['Nome Completo','CPF/CNPJ','E-mail','Celular','Data de Nascimento','Município','UF','Código']),['name','document','email','phone','birth','city','state','']);
 assert.deepEqual(parseTable('nome;cpf\r\n"Silva; Ana";529.982.247-25\r\n'),[['nome','cpf'],['Silva; Ana','529.982.247-25']]);
 assert.deepEqual(parseTable('nome\tcpf\nAna\t1\n'),[['nome','cpf'],['Ana','1']]);
});

test('normaliza documento, telefone, CEP e nascimento; recusa CPF inválido',()=>{
 const {data}=normalizeCustomer({name:' Ana  Lima ',document:'529.982.247-25',phone:'+55 11 98765-4321',zip:'1310100',birth:'5/3/1990',state:'sp',email:'ANA@EX.COM'});
 assert.deepEqual(data,{name:'Ana Lima',kind:'Pessoa física',document:'529.982.247-25',email:'ana@ex.com',phone:'(11) 98765-4321',birth:'1990-03-05',zip:'01310-100',state:'SP'});
 assert.equal(normalizeCustomer({name:'Empresa',document:'11.222.333/0001-81'}).data.kind,'Pessoa jurídica');
 assert.match(normalizeCustomer({name:'X',document:'123.456.789-00'}).error,/CPF\/CNPJ inválido/);
 assert.match(normalizeCustomer({name:'',email:'a@b.com'}).error,/Nome/);
});

test('não duplica: casa por CPF/CNPJ (com ou sem pontuação) e por e-mail; completar só preenche campos vazios',()=>{
 const existing=[{id:'c1',name:'Ana Lima',document:'529.982.247-25',email:'',phone:'(11) 90000-0000'},{id:'c2',name:'Bruno',email:'bruno@ex.com'}];
 const saved=[];let n=0;const save=(data,id)=>{saved.push({id,data});return{...data,id:id||'novo'+(++n)};};
 const rows=[
  {name:'Ana L.',document:'52998224725',email:'ana@ex.com',phone:'(11) 91111-1111'},// mesmo CPF: completa e-mail, não troca telefone
  {name:'Bruno Souza',email:'BRUNO@ex.com',city:'Santos'},// mesmo e-mail
  {name:'Carla',document:'111.444.777-35'},
  {name:'Carla de novo',document:'11144477735'},// repetida no próprio arquivo
  {name:'Erro',document:'000.000.000-00'}];
 const preview=importCustomers({rows,existing:structuredClone(existing),save,update:true,dryRun:true});
 assert.deepEqual(preview.totals,{novo:1,completado:2,existente:1,erro:1});
 assert.equal(saved.length,0,'conferência não grava nada');
 const done=importCustomers({rows,existing:structuredClone(existing),save,update:true});
 assert.deepEqual(done.totals,preview.totals);
 const ana=saved.find(s=>s.id==='c1').data;
 assert.equal(ana.email,'ana@ex.com');assert.equal(ana.phone,'(11) 90000-0000');assert.equal(ana.name,'Ana Lima');
 assert.equal(saved.find(s=>s.id==='c2').data.city,'Santos');
 assert.equal(saved.filter(s=>!s.id).length,1);
 const keep=importCustomers({rows:rows.slice(0,2),existing:structuredClone(existing),save:()=>{throw new Error('não deveria gravar');},update:false});
 assert.deepEqual(keep.totals,{novo:0,completado:0,existente:2,erro:0});
});
