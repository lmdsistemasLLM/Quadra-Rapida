// Documento de pessoas e empresas: CPF (11 dígitos), CNPJ numérico e CNPJ alfanumérico (Receita Federal, julho de 2026).
// Compartilhado entre servidor e navegador (servido em /document.mjs). Mesmas regras do License Control.

// Remove tudo que não for letra ou número e converte para maiúsculas. Não apaga as letras do CNPJ alfanumérico.
export const normalizarDocumento=valor=>String(valor??'').normalize('NFD').replace(/[^0-9A-Za-z]/g,'').toUpperCase();

const CNPJ_FORMATO=/^[0-9A-Z]{12}[0-9]{2}$/;

export function cpfValido(valor){
 const n=normalizarDocumento(valor);if(!/^\d{11}$/.test(n)||/^(\d)\1{10}$/.test(n))return false;
 const digito=tamanho=>{let soma=0;for(let i=0;i<tamanho;i++)soma+=Number(n[i])*(tamanho+1-i);const resto=(soma*10)%11;return resto===10?0:resto;};
 return digito(9)===Number(n[9])&&digito(10)===Number(n[10]);
}

// Cálculo oficial, igual para o numérico e o alfanumérico: cada caractere vale (código ASCII - 48);
// pesos de 2 a 9 da direita para a esquerda, recomeçando em 2; dígito = resto < 2 ? 0 : 11 - resto.
export function cnpjValido(valor){
 const n=normalizarDocumento(valor);if(!CNPJ_FORMATO.test(n)||/^(.)\1{13}$/.test(n))return false;
 const digito=tamanho=>{let soma=0,peso=2;for(let i=tamanho-1;i>=0;i--){soma+=(n.charCodeAt(i)-48)*peso;peso=peso===9?2:peso+1;}const resto=soma%11;return resto<2?0:11-resto;};
 return digito(12)===Number(n[12])&&digito(13)===Number(n[13]);
}

// 'cpf' | 'cnpj' pelo formato (sem conferir dígitos); '' quando não é nenhum dos dois.
export function tipoDocumento(valor){const n=normalizarDocumento(valor);return /^\d{11}$/.test(n)?'cpf':CNPJ_FORMATO.test(n)?'cnpj':'';}
export const documentoValido=valor=>{const tipo=tipoDocumento(valor);return tipo==='cpf'?cpfValido(valor):tipo==='cnpj'?cnpjValido(valor):false;};
export const rotuloDocumento=valor=>({cpf:'CPF',cnpj:'CNPJ'})[tipoDocumento(valor)]||'CPF/CNPJ';

// Formato de exibição: 000.000.000-00 (CPF) ou XX.XXX.XXX/XXXX-00 (CNPJ). Outros valores voltam como estão.
export function formatarDocumento(valor){
 const n=normalizarDocumento(valor),tipo=tipoDocumento(n);
 if(tipo==='cpf')return n.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/,'$1.$2.$3-$4');
 if(tipo==='cnpj')return `${n.slice(0,2)}.${n.slice(2,5)}.${n.slice(5,8)}/${n.slice(8,12)}-${n.slice(12)}`;
 return String(valor??'').trim();
}

// Máscara enquanto digita: até 11 números vira CPF; acima disso ou com letra vira CNPJ. No máximo 18 caracteres.
export function mascararDocumento(valor){
 const n=normalizarDocumento(valor).slice(0,14);
 if(/^\d{0,11}$/.test(n))return n.replace(/^(\d{3})(\d)/,'$1.$2').replace(/^(\d{3})\.(\d{3})(\d)/,'$1.$2.$3').replace(/\.(\d{3})(\d{1,2})$/,'.$1-$2');
 let out='';for(let i=0;i<n.length;i++){out+=(i===2||i===5?'.':i===8?'/':i===12?'-':'')+n[i];}return out;
}
