// Gera public/fonts-google.json (catálogo do editor de artes) a partir da lista pública do Google Fonts.
// Rodar de vez em quando: node scripts/fontes-google.js
// Formato: [família, estilo (s sem serifa, r serifa, d destaque, h manuscrita, m monoespaçada), "pesos"], da mais usada para a menos.
const fs = require('fs');
const path = require('path');

(async () => {
  const meta = await (await fetch('https://fonts.google.com/metadata/fonts')).json();
  const cat = { 'Sans Serif': 's', Serif: 'r', Display: 'd', Handwriting: 'h', Monospace: 'm' };
  const list = meta.familyMetadataList
    .filter((f) => f.isOpenSource !== false && !f.isBrandFont && f.subsets.includes('latin'))
    .sort((a, b) => a.popularity - b.popularity)
    .map((f) => [f.family, cat[f.category] || 's', Object.keys(f.fonts).join(',')]);
  fs.writeFileSync(path.join(__dirname, '..', 'public', 'fonts-google.json'), JSON.stringify(list).replace(/\],\[/g, '],\n['));
  console.log(`${list.length} famílias`);
})();
