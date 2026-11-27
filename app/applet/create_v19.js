const fs = require('fs');
const vm = require('vm');

let code = fs.readFileSync('public/mirror/assets/index-areavip-v18.js', 'utf8');

// 1. Update subtitle in Ft
const oldSub = 'c===`forgot`?`Recuperar acesso da sua conta`:`Entre com seu e-mail ou telefone e senha`';
const newSub = 'c===`forgot`?`Recuperar acesso da sua conta`:c===`recovered`?`Senha provisória gerada com sucesso!`:`Entre com seu e-mail ou telefone e senha`';

if (!code.includes(oldSub)) {
  console.error("oldSub not found!");
  process.exit(1);
}
code = code.replace(oldSub, newSub);

// 2. Replace c === 'forgot' form in Ft with enhanced forgot form + c === 'recovered' view
const targetForgot = `c===\`forgot\`&&(0,R.jsxs)(\`form\`,{onSubmit:e=>{if(e.preventDefault(),!u){a(\`Informe seu e-mail ou telefone cadastrado.\`,\`error\`);return}a(\`Instruções de recuperação enviadas para \${u}!\`,\`success\`),l(\`login\`)},className:\`space-y-4\`,children:[(0,R.jsxs)(\`div\`,{children:[(0,R.jsxs)(\`label\`,{className:\`block text-xs font-semibold text-slate-300 mb-1.5 flex items-center gap-1.5\`,children:[(0,R.jsx)(Je,{className:\`w-3.5 h-3.5 text-slate-400\`}),(0,R.jsx)(\`span\`,{children:\`E-mail ou Telefone Cadastrado\`})]}),(0,R.jsx)(\`input\`,{type:\`text\`,value:u,onChange:e=>d(e.target.value),placeholder:\`Digite seu e-mail ou telefone\`,className:\`w-full bg-[#050505] border border-[#3A2A0A] rounded-xl px-3.5 py-3 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-[#D4AF37]\`})]}),(0,R.jsx)(\`button\`,{type:\`submit\`,className:\`w-full py-3.5 rounded-xl bg-[#D4AF37] hover:bg-amber-500 text-white font-extrabold text-sm shadow-lg shadow-amber-950/40 transition-all cursor-pointer\`,children:\`Enviar Instruções de Recuperação\`}),(0,R.jsx)(\`button\`,{type:\`button\`,onClick:()=>l(\`login\`),className:\`w-full py-2.5 rounded-xl bg-white/5 hover:bg-white/10 text-xs text-slate-300 transition-colors cursor-pointer\`,children:\`Voltar ao Login\`})]})`;

const replacementForgot = `c===\`forgot\`&&(0,R.jsxs)(\`form\`,{onSubmit:e=>{if(e.preventDefault(),!u.trim()){a(\`Informe seu e-mail ou telefone cadastrado.\`,\`error\`);return}C(!0);try{let res=I.resetPassword(u.trim());a(res.message||\`Conta localizada! Use a senha temporária [REDACTED]\`,\`success\`),l(\`recovered\`)}catch(t){a(t.message||\`Nenhuma conta encontrada com este e-mail ou telefone. Verifique os dados ou fale conosco no WhatsApp.\`,\`error\`)}finally{C(!1)}},className:\`space-y-4\`,children:[(0,R.jsxs)(\`div\`,{className:\`p-3 rounded-xl bg-amber-950/30 border border-[#D4AF37]/40 text-xs text-amber-200 leading-relaxed\`,children:[(0,R.jsx)(\`span\`,{className:\`font-bold text-amber-300\`,children:\`💡 Recuperação Imediata: \`}),\`Digite seu e-mail ou WhatsApp cadastrado. O sistema gerará sua senha temporária na hora para entrar imediatamente.\`]}),(0,R.jsxs)(\`div\`,{children:[(0,R.jsxs)(\`label\`,{className:\`block text-xs font-semibold text-slate-300 mb-1.5 flex items-center gap-1.5\`,children:[(0,R.jsx)(Je,{className:\`w-3.5 h-3.5 text-slate-400\`}),(0,R.jsx)(\`span\`,{children:\`E-mail ou Telefone / WhatsApp\`})]}),(0,R.jsx)(\`input\`,{type:\`text\`,value:u,onChange:e=>d(e.target.value),placeholder:\`seu@email.com ou (27) 99999-9999\`,required:!0,className:\`w-full bg-[#050505] border border-[#3A2A0A] rounded-xl px-3.5 py-3 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-[#D4AF37]\`})]}),(0,R.jsxs)(\`button\`,{type:\`submit\`,disabled:x,className:\`w-full py-3.5 rounded-xl bg-[#D4AF37] hover:bg-amber-500 active:scale-[0.99] text-white font-extrabold text-sm shadow-lg shadow-amber-950/40 transition-all cursor-pointer flex items-center justify-center gap-2\`,children:[x?\`Localizando conta...\`:\`⚡ Gerar Senha Provisória e Recuperar\`,(0,R.jsx)(V,{className:\`w-4 h-4 stroke-[2.5]\`})]}),(0,R.jsxs)(\`a\`,{href:\`https://wa.me/5527992835138?text=\${encodeURIComponent(\`Olá Thaylam e Gustavo! Esqueci minha senha no app Área VIP e preciso de ajuda com minha conta (\`+(u||\`meu cadastro\`)+\`).\`)}\`,target:\`_blank\`,rel:\`noopener noreferrer\`,className:\`w-full py-3 rounded-xl bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/40 text-xs font-bold text-emerald-300 transition-colors flex items-center justify-center gap-2 text-center\`,children:[(0,R.jsx)(\`span\`,{children:\`💬\`}),(0,R.jsx)(\`span\`,{children:\`Falar com a Barbearia no WhatsApp: (27) 99283-5138\`})]}),(0,R.jsx)(\`button\`,{type:\`button\`,onClick:()=>l(\`login\`),className:\`w-full py-2.5 rounded-xl bg-white/5 hover:bg-white/10 text-xs text-slate-300 transition-colors cursor-pointer\`,children:\`Voltar ao Login\`})]}),c===\`recovered\`&&(0,R.jsxs)(\`div\`,{className:\`space-y-4 animate-in fade-in\`,children:[(0,R.jsxs)(\`div\`,{className:\`p-4 rounded-2xl bg-[#050505] border-2 border-[#D4AF37] text-center shadow-[0_0_20px_rgba(212,175,55,0.2)]\`,children:[(0,R.jsx)(\`p\`,{className:\`text-xs font-semibold text-amber-300 uppercase tracking-wider mb-1\`,children:\`Sua [REDACTED]\`}),(0,R.jsx)(\`div\`,{className:\`text-3xl font-black tracking-widest py-1 font-mono text-[#D4AF37]\`,children:\`[REDACTED]\`}),(0,R.jsx)(\`p\`,{className:\`text-[11px] text-slate-400 mt-1\`,children:\`Identificador da conta: \`+u})]}),(0,R.jsxs)(\`div\`,{className:\`p-3 rounded-xl bg-amber-950/30 border border-amber-500/30 text-xs text-amber-200 text-center leading-relaxed\`,children:[\`💡 \`,\`Entre agora com a senha provisória e depois altere para sua senha pessoal em \`,\`Perfil > Editar Meus Dados\`,\`.\`]}),(0,R.jsxs)(\`button\`,{type:\`button\`,disabled:x,onClick:()=>{C(!0);try{r(u,\`[REDACTED]\`),a(\`Bem-vindo de volta! Lembre-se de definir sua nova senha em Meu Perfil.\`,\`success\`),n()}catch(e){a(e.message||\`Erro ao entrar com a senha provisória\`,\`error\`)}finally{C(!1)}},className:\`w-full py-3.5 rounded-xl bg-[#D4AF37] hover:bg-amber-500 active:scale-[0.99] text-white font-extrabold text-sm shadow-lg shadow-amber-950/40 transition-all cursor-pointer flex items-center justify-center gap-2\`,children:[x?\`Entrando...\`:\`⚡ Entrar Agora com Esta Senha\`,(0,R.jsx)(V,{className:\`w-4 h-4 stroke-[2.5]\`})]}),(0,R.jsxs)(\`a\`,{href:\`https://wa.me/5527992835138?text=\${encodeURIComponent(\`Olá Thaylam e Gustavo! Recuperei minha senha no app Área VIP com a senha provisória [REDACTED] para o contato: \`+u)}\`,target:\`_blank\`,rel:\`noopener noreferrer\`,className:\`w-full py-3 rounded-xl bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/40 text-xs font-bold text-emerald-300 transition-colors flex items-center justify-center gap-2 text-center\`,children:[(0,R.jsx)(\`span\`,{children:\`💬\`}),(0,R.jsx)(\`span\`,{children:\`Confirmar com Barbeiros no WhatsApp\`})]}),(0,R.jsx)(\`button\`,{type:\`button\`,onClick:()=>l(\`login\`),className:\`w-full py-2.5 rounded-xl bg-white/5 hover:bg-white/10 text-xs text-slate-300 transition-colors cursor-pointer\`,children:\`Voltar ao Login\`})]})`;

if (!code.includes(targetForgot)) {
  console.error("targetForgot not found in v18!");
  process.exit(1);
}
code = code.replace(targetForgot, replacementForgot);

// 3. In Profile component Dn: add new password state and update
const targetDnState = '[N,P]=(0,v.useState)(!1),[F,ee]=(0,v.useState)(!1)';
const replacementDnState = '[N,P]=(0,v.useState)(!1),[F,ee]=(0,v.useState)(!1),[G,K]=(0,v.useState)(``)';

if (!code.includes(targetDnState)) {
  console.error("targetDnState not found!");
  process.exit(1);
}
code = code.replace(targetDnState, replacementDnState);

const targetDnSubmit = 'I.updateUserProfile(e.id,{name:T,phone:D,email:k},e),p(),M(!1),f(`Perfil atualizado com sucesso!`,`success`)';
const replacementDnSubmit = 'if(G.trim()&&G.trim().length<6){f(`A nova senha deve ter no mínimo 6 caracteres.`,`error`);P(!1);return}let _upPayload={name:T,phone:D,email:k};if(G.trim()){_upPayload.passwordHash=G.trim()}I.updateUserProfile(e.id,_upPayload,e),K(``),p(),M(!1),f(G.trim()?`Perfil e nova senha atualizados com sucesso! 🎉`:`Perfil atualizado com sucesso!`,`success`)';

if (!code.includes(targetDnSubmit)) {
  console.error("targetDnSubmit not found!");
  process.exit(1);
}
code = code.replace(targetDnSubmit, replacementDnSubmit);

// 4. In Profile edit form: add the Nova Senha input
const targetDnInput = `(0,R.jsxs)(\`div\`,{children:[(0,R.jsx)(\`label\`,{className:\`block text-xs font-semibold text-slate-300 mb-1\`,children:\`E-mail\`}),(0,R.jsx)(\`input\`,{type:\`email\`,value:k,onChange:e=>A(e.target.value),className:\`w-full bg-[#050505] border border-[#3A2A0A] rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-amber-500\`})]})`;
const replacementDnInput = targetDnInput + `,(0,R.jsxs)(\`div\`,{children:[(0,R.jsx)(\`label\`,{className:\`block text-xs font-semibold text-slate-300 mb-1\`,children:\`Nova Senha Pessoal (opcional)\`}),(0,R.jsx)(\`input\`,{type:\`password\`,value:G,onChange:e=>K(e.target.value),placeholder:\`Digite apenas se quiser alterar sua senha atual\`,className:\`w-full bg-[#050505] border border-[#3A2A0A] rounded-xl px-3 py-2 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-amber-500\`})]})`;

if (!code.includes(targetDnInput)) {
  console.error("targetDnInput not found!");
  process.exit(1);
}
code = code.replace(targetDnInput, replacementDnInput);

// Test compile with VM
try {
  new vm.Script(code);
  console.log("Successfully compiled v19 in VM!");
  fs.writeFileSync('public/mirror/assets/index-areavip-v19.js', code, 'utf8');
  console.log("Written index-areavip-v19.js!");
} catch (err) {
  console.error("VM compilation error:", err);
  process.exit(1);
}
