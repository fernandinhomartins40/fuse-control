const test = require('node:test');
const assert = require('node:assert');
const { atender } = require('../desktop/pc/agente');

// O controle de verdade só existe no Windows com tela: aqui, o que nunca pode chegar até ele.
test('janelas do computador: id, posição, toque, tecla e texto inválidos são recusados antes de chegar ao Windows', async () => {
  const erro = async (metodo, args) => { const r = await atender({ id: 1, metodo, args }); assert.strictEqual(r.ok, false, metodo); return r.erro; };
  for (const id of ['', 'x', '1; calc', -1, null, undefined]) assert.match(await erro('verJanela', { id }), /Janela inválida/);
  assert.match(await erro('janela', { id: '1', acao: 'desligar' }), /Ação desconhecida/);
  for (const x of [-0.1, 1.1, 'a', undefined]) assert.match(await erro('tocarJanela', { id: '1', x, y: 0.5 }), /Posição inválida/);
  assert.match(await erro('tocarJanela', { id: '1', x: 0, y: 0, como: 'triplo' }), /Toque inválido/);
  for (const tecla of ['alt+f4', 'win+l', 'ctrl+alt+delete']) assert.match(await erro('escreverJanela', { id: '1', tecla }), /Tecla desconhecida/);
  assert.match(await erro('escreverJanela', { id: '1', texto: 'x'.repeat(5001) }), /Escreva o texto/);
});
