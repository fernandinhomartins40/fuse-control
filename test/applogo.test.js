const test = require('node:test');
const assert = require('node:assert');
const { candidates } = require('../src/applogo');

test('ícone do app: prefere apple-touch-icon e svg, ignora http e data, cai no favicon.ico', () => {
  const html = '<link rel="icon" href="/a.png" sizes="32x32"><link rel="icon" href="b.svg"><link rel="apple-touch-icon" href="/t.png"><link rel=icon href=/q.ico><link rel="icon" href="http://x.com/i.png"><link rel="icon" href="data:image/png;base64,AA"><link rel="stylesheet" href="/icon.css">';
  assert.deepStrictEqual(candidates(html, 'https://x.com/p/'), ['https://x.com/t.png', 'https://x.com/p/b.svg', 'https://x.com/a.png', 'https://x.com/q.ico', 'https://x.com/favicon.ico']);
});
