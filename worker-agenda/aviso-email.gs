/* aviso por e-mail de cada call marcada. roda no Google Apps Script da conta principal (script.google.com),
   implantado como "App da Web": executar como você, acesso de qualquer pessoa.
   o endereço gerado é secreto e fica no Worker:  npx wrangler@4.172.1 secret put AVISO_EMAIL_URL */
const PARA = ''; // vazio = a própria conta. para receber em outro e-mail, escreva entre as aspas

function doPost(e) {
  const d = JSON.parse(e.postData.contents);
  MailApp.sendEmail({
    to: PARA || Session.getEffectiveUser().getEmail(),
    replyTo: String(d.email),
    name: 'agenda do site',
    subject: String(d.titulo).slice(0, 200),
    body: String(d.texto).slice(0, 5000)
  });
  return ContentService.createTextOutput('ok');
}

// rode esta função uma vez para autorizar e receber um e-mail de teste
function testar() {
  const eu = Session.getEffectiveUser().getEmail();
  doPost({ postData: { contents: JSON.stringify({ email: eu, titulo: 'teste: aviso de call', texto: 'se você recebeu isto, o aviso por e-mail funciona.' }) } });
}
