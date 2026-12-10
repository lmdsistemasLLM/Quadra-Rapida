import test from 'node:test';
import assert from 'node:assert/strict';
import {accessMail,memberAddedMail,renderMail} from '../mail-templates.mjs';

const link='https://quadra.example.com/acesso?token=abc123&purpose=verify';

test('e-mail de confirmação tem botão, link de reserva e texto puro', () => {
 const mail=accessMail({purpose:'verify',name:'Maria Souza',link,entry:'https://quadra.example.com/conta'});
 assert.match(mail.subject,/Confirme seu e-mail/);
 assert.match(mail.html,/Olá, Maria!/);
 assert.ok(mail.html.includes('href="https://quadra.example.com/acesso?token=abc123&amp;purpose=verify"'));
 assert.match(mail.html,/Confirmar meu e-mail/);
 assert.ok(mail.text.includes(link));
 assert.match(mail.text,/24 horas/);
 assert.ok(!/<[a-z]/i.test(mail.text),'versão texto sem HTML');
});

test('e-mail do jogador cita a arena, convite cita a empresa', () => {
 assert.match(accessMail({purpose:'verify',name:'João',link,entry:'x',arena:'Arena Sol'}).subject,/Arena Sol/);
 const invite=accessMail({purpose:'invite',name:'Ana',link,entry:'x',company:'Vila Esportes'});
 assert.match(invite.html,/Criar minha senha/);assert.match(invite.subject,/Vila Esportes/);
 assert.match(accessMail({purpose:'reset',name:'',link,entry:'x'}).html,/Olá!/);
 assert.match(accessMail({purpose:'verify',name:'VILA ESPORTES DE AREIA LTDA',link,entry:'x'}).text,/Olá, VILA ESPORTES DE AREIA LTDA!/);
 assert.match(memberAddedMail({name:'Ana',company:'Vila',link}).html,/Abrir minhas arenas/);
});

test('nomes com HTML são escapados', () => {
 const {html}=renderMail({title:'<b>x</b>',greeting:'Olá, <script>alert(1)</script>',button:{label:'Ir',url:'https://a.example/"onmouseover="x'}});
 assert.ok(!html.includes('<script>'));assert.ok(!html.includes('<b>x</b>'));assert.ok(!html.includes('"onmouseover="'));
});
