// CPF fictício e válido, sempre o mesmo para o mesmo texto (ex.: o e-mail do jogador de teste).
export function cpfFor(seed){
 let h=0;for(const c of String(seed))h=(h*31+c.charCodeAt(0))>>>0;
 const d=String(100000000+h%800000000).slice(0,9).split('').map(Number);
 const dv=n=>{const s=n.reduce((a,x,i)=>a+x*(n.length+1-i),0)%11;return s<2?0:11-s;};
 d.push(dv(d));d.push(dv(d));return d.join('');
}
