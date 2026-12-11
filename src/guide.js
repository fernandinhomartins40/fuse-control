// Formato do lote, em texto, para a IA (ferramenta guia_formato do MCP). A página /guia.html explica o mesmo para pessoas.
const FORMAT_GUIDE = `# Formato do lote de envios (JSON)

{
  "lote": "Fuse à Prova - semana 50",          // nome livre, para achar/cancelar depois (opcional)
  "padrao": { "grupo": "Fuse à Prova" },        // vale para todos os envios que não disserem outro destino (opcional)
  "envios": [
    { "quando": "2026-12-09 08:00", "texto": "Questão do dia: ...", "midias": ["questao-09.mp4"],
      "enquete": { "pergunta": "Qual é a alternativa certa?", "opcoes": ["A", "B", "C", "D"], "resposta_certa": 3 } },
    { "quando": "2026-12-09 20:00", "texto": "Resposta: ...", "midias": ["resposta-09.jpg"] },
    { "quando": "2026-12-10 08:00", "para": "11999998888", "texto": "Oi {nome}! Lembrete da aula." }
  ]
}

Campos de cada envio:
- quando (obrigatório): "AAAA-MM-DD HH:MM" no horário de Brasília. Também aceita "09/12/2026 08:00". Não pode estar no passado.
- grupo: nome do grupo (sem diferenciar maiúsculas/acentos; parte do nome serve se só um grupo bater) ou o id "...@g.us".
- para: telefone com DDD (o 55 é colocado sozinho). Use grupo OU para.
- texto: a mensagem. Aceita {periodo} (Bom dia/Boa tarde/Boa noite) e, para pessoas, {nome}.
- midias: lista de arquivos. Cada item é o nome de um arquivo enviado junto com o lote, o nome de um arquivo da biblioteca, "#id" da biblioteca ou um link http(s) público (é baixado para a biblioteca).
- midia_primeiro: true para mandar as mídias antes do texto (padrão: texto primeiro).
- enquete (só WhatsApp): enquete nativa, enviada logo depois do texto e das mídias. { "pergunta", "opcoes": [2 a 12 alternativas, até 100 caracteres cada], "varias_respostas": true para poder marcar mais de uma, "resposta_certa": número da alternativa (1 = primeira) ou o texto dela }. Com resposta_certa vira quiz: quem vota vê se acertou. Pode ir sozinha, sem texto.
Precisa de texto, de mídias, de enquete, ou de uma combinação.

Instagram e Facebook (contas conectadas em Ajustes > Instagram e Facebook):
- rede: "instagram" ou "facebook" no lugar de grupo/para. "redes": ["instagram", "facebook"] cria um post em cada.
- conta: "@usuario" do Instagram ou o nome da Página, só se houver mais de uma conectada.
- formato: "story" para story do Instagram (uma mídia só). Sem formato: 1 foto = post, 1 vídeo = Reels, 2 a 10 mídias = carrossel.
- texto vira a legenda (Instagram: até 2200 caracteres; aceita {periodo}).
- Instagram: precisa de mídia; fotos só JPG, vídeos MP4/MOV. Facebook: texto sozinho, 1 a 10 fotos ou 1 vídeo (sem fotos junto).
- Exemplo: { "quando": "2026-12-09 18:00", "redes": ["instagram", "facebook"], "texto": "Questão do dia!", "midias": ["questao-09.mp4"] }

Mídias aceitas (até 100 MB cada): fotos jpg/png/webp/gif, vídeos mp4/mov/3gp/webm, áudios mp3/ogg/opus/m4a/aac, documentos pdf/doc(x)/xls(x)/ppt(x)/txt/zip.
O lote inteiro é validado antes: se um envio tiver erro, nada é gravado e a resposta diz qual corrigir. Envios iguais já programados são ignorados (com aviso).
Na hora marcada o sistema envia; se o WhatsApp estiver desconectado, envia assim que voltar (até 6 h de atraso; depois disso marca falha).
Uma lista simples [ {...}, {...} ] também é aceita no lugar de { "envios": [...] }.`;

module.exports = { FORMAT_GUIDE };
