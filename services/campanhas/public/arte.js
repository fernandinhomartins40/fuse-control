// Arte em camadas ("zapfuse-arte" v1, ver docs/arte-em-camadas.md) <-> Fabric.js.
// O mesmo arquivo roda no editor (app.js) e no render do servidor (src/arte.js abre uma página headless com ele).
(function () {
  const F = window.fabric;
  const n = (v, d = 0) => (v !== null && v !== '' && Number.isFinite(+v) ? +v : d);
  const r2 = (v) => Math.round(v * 100) / 100;
  const SYSTEM = new Set(['Arial', 'Helvetica', 'Georgia', 'Impact', 'Times New Roman', 'Courier New', 'Verdana', 'Tahoma', 'sans-serif', 'serif', 'monospace']);

  // ---- Fontes: as enviadas pelo usuário entram por FontFace; o resto vem do Google Fonts na hora em que é usado ----
  const jobs = {};
  function loadFont(family, weight = 400, italic = false, own = {}) {
    if (!family || SYSTEM.has(family)) return Promise.resolve();
    if (own[family]) {
      return (jobs['own:' + family] ||= new FontFace(family, `url(${own[family]})`).load().then((f) => { document.fonts.add(f); F.cache.clearFontCache(family); }).catch(() => {}));
    }
    const w = Math.round(n(weight, 400) / 100) * 100 || 400;
    return (jobs[`${family}|${w}|${italic ? 1 : 0}`] ||= (async () => {
      const fam = encodeURIComponent(family).replace(/%20/g, '+');
      const get = (q) => fetch(`https://fonts.googleapis.com/css2?family=${q}&display=block`).then((r) => (r.ok ? r.text() : '')).catch(() => '');
      const css = (await get(`${fam}:ital,wght@${italic ? 1 : 0},${w}`)) || (await get(fam));
      if (!css) return; // fonte que o Google não tem: fica a do sistema
      const st = document.createElement('style');
      st.textContent = css;
      document.head.append(st);
      await document.fonts.load(`${italic ? 'italic ' : ''}${w} 40px "${family}"`).catch(() => {});
      F.cache.clearFontCache(family);
    })());
  }

  // ---- Cor: "#hex", "rgba(...)" ou degradê { tipo: linear|radial, angulo (como no CSS), cores: [{ pos 0..1, cor }] } ----
  function gradient(g, w = 1, h = 1, units = 'percentage') {
    const colorStops = (Array.isArray(g.cores) && g.cores.length ? g.cores : [{ pos: 0, cor: '#000' }, { pos: 1, cor: '#fff' }])
      .map((c) => ({ offset: Math.min(1, Math.max(0, n(c.pos))), color: String(c.cor || '#000000') }));
    if (g.tipo === 'radial') return new F.Gradient({ type: 'radial', gradientUnits: units, coords: { x1: w / 2, y1: h / 2, r1: 0, x2: w / 2, y2: h / 2, r2: Math.max(w, h) / 2 }, colorStops });
    const a = (n(g.angulo, 180) * Math.PI) / 180;
    const dx = Math.sin(a);
    const dy = -Math.cos(a);
    const len = (Math.abs(w * dx) + Math.abs(h * dy)) / 2;
    return new F.Gradient({ type: 'linear', gradientUnits: units, coords: { x1: w / 2 - dx * len, y1: h / 2 - dy * len, x2: w / 2 + dx * len, y2: h / 2 + dy * len }, colorStops });
  }
  const paint = (v, fallback) => (v && typeof v === 'object' ? gradient(v) : v || fallback);
  function setFill(o, v) {
    o.zf.cor = v;
    o.set('fill', paint(v, '#000000'));
    o.dirty = true;
  }

  // ---- Formas desenhadas por pontos (cabem certinho na caixa largura × altura) ----
  function points(tipo, w, h, z = {}) {
    let pts = [];
    if (tipo === 'seta') {
      const hw = Math.min(w * 0.45, h * 0.9);
      pts = [[0, 0.3 * h], [w - hw, 0.3 * h], [w - hw, 0], [w, h / 2], [w - hw, h], [w - hw, 0.7 * h], [0, 0.7 * h]];
    } else {
      const poly = tipo === 'poligono';
      const k = poly ? Math.max(3, Math.min(40, Math.round(n(z.lados, 6)))) : Math.max(3, Math.min(60, Math.round(n(z.pontas, tipo === 'selo' ? 20 : 5)))) * 2;
      const inner = n(z.interno, tipo === 'selo' ? 0.84 : 0.45);
      for (let i = 0; i < k; i++) {
        const ang = -Math.PI / 2 + (i * 2 * Math.PI) / k;
        const r = poly || i % 2 === 0 ? 1 : inner;
        pts.push([Math.cos(ang) * r, Math.sin(ang) * r]);
      }
      const xs = pts.map((p) => p[0]);
      const ys = pts.map((p) => p[1]);
      const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
      pts = pts.map(([x, y]) => [((x - x0) / (x1 - x0)) * w, ((y - y0) / (y1 - y0)) * h]);
    }
    return pts.map(([x, y]) => ({ x, y }));
  }
  const POLY = ['seta', 'estrela', 'poligono', 'selo'];
  const MASKS = ['circulo', 'cantos', 'estrela', 'poligono', 'selo'];

  function applyMask(img) {
    const m = img.zf.mascara;
    const w = img.width;
    const h = img.height;
    const r = n(img.zf.raio, 40);
    img.clipPath = !MASKS.includes(m) ? undefined
      : m === 'circulo' ? new F.Ellipse({ rx: w / 2, ry: h / 2 })
        : m === 'cantos' ? new F.Rect({ width: w, height: h, rx: r / Math.abs(img.scaleX || 1), ry: r / Math.abs(img.scaleY || 1) })
          : new F.Polygon(points(m, w, h, img.zf));
    img.dirty = true;
  }
  function applyFilters(img) {
    const f = img.zf.filtros || {};
    const L = [];
    if (n(f.brilho)) L.push(new F.filters.Brightness({ brightness: n(f.brilho) }));
    if (n(f.contraste)) L.push(new F.filters.Contrast({ contrast: n(f.contraste) }));
    if (n(f.saturacao)) L.push(new F.filters.Saturation({ saturation: n(f.saturacao) }));
    if (n(f.desfoque)) L.push(new F.filters.Blur({ blur: n(f.desfoque) }));
    if (f.pb) L.push(new F.filters.Grayscale());
    if (f.tinta?.cor) L.push(new F.filters.BlendColor({ color: f.tinta.cor, mode: 'tint', alpha: n(f.tinta.forca, 0.5) }));
    img.filters = L;
    img.applyFilters();
    img.dirty = true;
  }
  const shadow = (s) => (s && typeof s === 'object' ? new F.Shadow({ color: s.cor || 'rgba(0,0,0,0.45)', blur: n(s.desfoque, 16), offsetX: n(s.x), offsetY: n(s.y, 6) }) : null);
  function lock(o, on) {
    o.zf.travada = !!on;
    o.set({ lockMovementX: !!on, lockMovementY: !!on, lockScalingX: !!on, lockScalingY: !!on, lockRotation: !!on, hasControls: !on });
  }

  // Camada do formato -> objeto do Fabric. x, y = canto de cima à esquerda da caixa (antes de girar); o giro é pelo centro.
  async function make(l, o = {}) {
    if (!l || typeof l !== 'object') throw new Error('Camada inválida');
    const t = String(l.tipo || '');
    const w = Math.max(1, n(l.largura, 300));
    const h = Math.max(1, n(l.altura, t === 'linha' ? 8 : 300));
    const z = { tipo: t, nome: String(l.nome || '').slice(0, 80) };
    let obj;
    if (t === 'texto') {
      const font = String(l.fonte || 'Arial');
      await loadFont(font, l.peso, l.italico, o.fonts);
      const sb = l.contorno && n(l.contorno.espessura) > 0;
      obj = new F.Textbox(String(l.texto ?? ''), {
        width: w, fontFamily: font, fontSize: Math.max(4, n(l.tamanho, 64)), fontWeight: String(n(l.peso, 400)), fontStyle: l.italico ? 'italic' : 'normal',
        textAlign: { esquerda: 'left', centro: 'center', direita: 'right', justificado: 'justify' }[l.alinhamento] || 'left',
        charSpacing: n(l.espacamento), lineHeight: n(l.entrelinhas, 1.16), underline: !!l.sublinhado,
        stroke: sb ? l.contorno.cor || '#000000' : null, strokeWidth: sb ? n(l.contorno.espessura) : 0, paintFirst: 'stroke',
        textBackgroundColor: l.destaque || '',
      });
    } else if (t === 'imagem') {
      if (!l.src) throw new Error('Imagem sem "src"');
      obj = await F.FabricImage.fromURL(o.src ? o.src(l.src) : l.src, { crossOrigin: 'anonymous' }).catch(() => { throw new Error(`Não consegui abrir a imagem ${l.src}`); });
      const r = l.recorte;
      if (r) obj.set({ cropX: Math.max(0, n(r.x)), cropY: Math.max(0, n(r.y)), width: Math.max(1, n(r.largura, obj.width)), height: Math.max(1, n(r.altura, obj.height)) });
      const sx = l.largura ? w / obj.width : l.altura ? h / obj.height : 1;
      const sy = l.altura ? h / obj.height : sx;
      obj.set({ scaleX: sx, scaleY: sy, flipX: !!l.espelharH, flipY: !!l.espelharV });
      Object.assign(z, { src: String(l.src), mascara: l.mascara || '', raio: l.raio, pontas: l.pontas, lados: l.lados, filtros: l.filtros || {} });
    } else if (t === 'grupo') {
      const kids = [];
      for (const c of Array.isArray(l.camadas) ? l.camadas : []) kids.push(await make(c, o));
      obj = new F.Group(kids);
    } else if (t === 'retangulo' || t === 'linha') {
      obj = new F.Rect({ width: w, height: h, rx: t === 'retangulo' ? n(l.cantos) : 0, ry: t === 'retangulo' ? n(l.cantos) : 0 });
    } else if (t === 'elipse') {
      obj = new F.Ellipse({ rx: w / 2, ry: h / 2 });
    } else if (POLY.includes(t)) {
      Object.assign(z, { pontas: l.pontas, lados: l.lados, interno: l.interno });
      obj = new F.Polygon(points(t, w, h, z));
    } else throw new Error(`Tipo de camada desconhecido: "${t}"`);
    obj.zf = Object.assign(obj.zf || {}, z);
    if (t !== 'imagem' && t !== 'grupo') setFill(obj, l.cor ?? (t === 'texto' ? '#000000' : '#cccccc'));
    if (t !== 'texto' && t !== 'imagem' && t !== 'grupo' && l.borda && n(l.borda.espessura) > 0) obj.set({ stroke: l.borda.cor || '#000000', strokeWidth: n(l.borda.espessura), strokeUniform: true });
    if (t === 'imagem') { applyFilters(obj); applyMask(obj); }
    obj.set({ opacity: Math.min(1, Math.max(0, n(l.opacidade, 1))), visible: !l.oculta, shadow: shadow(l.sombra) });
    lock(obj, l.travada);
    if (t !== 'grupo') {
      const bw = obj.width * obj.scaleX;
      const bh = obj.height * obj.scaleY;
      obj.set({ left: n(l.x) + bw / 2, top: n(l.y) + bh / 2, angle: n(l.angulo) });
    }
    obj.setCoords();
    return obj;
  }

  // Centro, escala e giro na arte (também para quem está dentro de grupo ou de uma seleção).
  function place(o) {
    let m = F.util.composeMatrix({ translateX: o.left, translateY: o.top, angle: o.angle, scaleX: o.scaleX, scaleY: o.scaleY });
    if (o.group) m = F.util.multiplyTransformMatrices(o.group.calcTransformMatrix(), m);
    const d = F.util.qrDecompose(m);
    return { cx: d.translateX, cy: d.translateY, sx: Math.abs(d.scaleX), sy: Math.abs(d.scaleY), ang: d.angle };
  }
  const fillOut = (o) => (o.zf.cor !== undefined ? o.zf.cor : typeof o.fill === 'string' ? o.fill : '#000000');

  // Objeto do Fabric -> camada do formato.
  function toLayer(o) {
    const z = o.zf || {};
    const t = z.tipo || (o.type === 'textbox' ? 'texto' : o.type === 'image' ? 'imagem' : o.type === 'group' ? 'grupo' : 'retangulo');
    const L = { tipo: t };
    if (z.nome) L.nome = z.nome;
    if (t === 'grupo') {
      L.camadas = o.getObjects().map(toLayer);
    } else {
      const p = place(o);
      const w = o.width * p.sx;
      const h = o.height * p.sy;
      Object.assign(L, { x: r2(p.cx - w / 2), y: r2(p.cy - h / 2), largura: r2(w) });
      if (t !== 'texto') L.altura = r2(h);
      if (r2(p.ang) % 360) L.angulo = r2(p.ang);
      if (t === 'texto') {
        Object.assign(L, { texto: o.text, fonte: o.fontFamily, tamanho: r2(o.fontSize * p.sy), peso: n(o.fontWeight, 400), cor: fillOut(o) });
        if (o.fontStyle === 'italic') L.italico = true;
        if (o.underline) L.sublinhado = true;
        L.alinhamento = { left: 'esquerda', center: 'centro', right: 'direita', justify: 'justificado' }[o.textAlign] || 'esquerda';
        if (o.charSpacing) L.espacamento = r2(o.charSpacing);
        if (o.lineHeight !== 1.16) L.entrelinhas = r2(o.lineHeight);
        if (o.stroke && o.strokeWidth) L.contorno = { cor: o.stroke, espessura: r2(o.strokeWidth) };
        if (o.textBackgroundColor) L.destaque = o.textBackgroundColor;
      } else if (t === 'imagem') {
        L.src = z.src;
        const el = o.getOriginalSize();
        if (o.cropX || o.cropY || o.width < el.width || o.height < el.height) L.recorte = { x: r2(o.cropX), y: r2(o.cropY), largura: r2(o.width), altura: r2(o.height) };
        if (MASKS.includes(z.mascara)) {
          L.mascara = z.mascara;
          if (z.mascara === 'cantos') L.raio = n(z.raio, 40);
          if (z.pontas) L.pontas = z.pontas;
          if (z.lados) L.lados = z.lados;
        }
        const f = Object.fromEntries(Object.entries(z.filtros || {}).filter(([, v]) => v && (typeof v !== 'object' || v.cor)));
        if (Object.keys(f).length) L.filtros = f;
        if (o.flipX) L.espelharH = true;
        if (o.flipY) L.espelharV = true;
      } else {
        L.cor = fillOut(o);
        if (t === 'retangulo' && o.rx) L.cantos = r2(o.rx);
        if (POLY.includes(t)) ['pontas', 'lados', 'interno'].forEach((k) => { if (z[k] !== undefined && z[k] !== null) L[k] = z[k]; });
        if (o.stroke && o.strokeWidth) L.borda = { cor: o.stroke, espessura: r2(o.strokeWidth) };
      }
    }
    if (o.opacity !== 1) L.opacidade = r2(o.opacity);
    if (o.shadow) L.sombra = { cor: o.shadow.color, desfoque: r2(o.shadow.blur), x: r2(o.shadow.offsetX), y: r2(o.shadow.offsetY) };
    if (!o.visible) L.oculta = true;
    if (z.travada) L.travada = true;
    return L;
  }

  async function setFundo(c, f, o = {}) {
    f = f && typeof f === 'object' ? f : { cor: '#ffffff' };
    c.zfFundo = f;
    const W = c.zfW;
    const H = c.zfH;
    c.backgroundColor = f.degrade ? gradient(f.degrade, W, H, 'pixels') : f.cor || (f.imagem ? '#000000' : '#ffffff');
    c.backgroundImage = undefined;
    if (f.imagem) {
      const img = await F.FabricImage.fromURL(o.src ? o.src(f.imagem) : f.imagem, { crossOrigin: 'anonymous' }).catch(() => { throw new Error(`Não consegui abrir a imagem de fundo ${f.imagem}`); });
      const s = Math.max(W / img.width, H / img.height);
      img.set({ left: W / 2, top: H / 2, scaleX: s, scaleY: s });
      c.backgroundImage = img;
    }
  }

  function check(doc) {
    if (typeof doc === 'string') doc = JSON.parse(doc);
    if (!doc || doc.formato !== 'zapfuse-arte') throw new Error('Não é uma arte do ZapFuse (falta "formato": "zapfuse-arte")');
    if (![1, 2].includes(n(doc.versao))) throw new Error('Versão da arte não suportada (use "versao": 1, ou 2 para carrossel)');
    const W = n(doc.largura);
    const H = n(doc.altura);
    if (!(W >= 16 && W <= 5000 && H >= 16 && H <= 5000)) throw new Error('"largura" e "altura" vão de 16 a 5000');
    if (doc.paginas !== undefined && !(Array.isArray(doc.paginas) && doc.paginas.length >= 1 && doc.paginas.length <= 20)) throw new Error('"paginas" precisa ser uma lista de 1 a 20 páginas');
    if (!pages(doc).every((p) => p && Array.isArray(p.camadas))) throw new Error('"camadas" precisa ser uma lista');
    return doc;
  }
  // Carrossel (versão 2): "paginas": [{ fundo, camadas }, ...]. A versão 1 é uma página só.
  const pages = (doc) => (Array.isArray(doc.paginas) ? doc.paginas : [{ fundo: doc.fundo, camadas: doc.camadas }]);
  const page = (doc, i = 0) => { const p = pages(doc)[i] || pages(doc)[0]; return { formato: 'zapfuse-arte', versao: 1, largura: doc.largura, altura: doc.altura, fundo: p.fundo, camadas: p.camadas }; };
  // Junta páginas num documento: uma página = versão 1 (abre em qualquer lugar); várias = versão 2.
  const join = (W, H, list) => (list.length === 1
    ? { formato: 'zapfuse-arte', versao: 1, largura: W, altura: H, fundo: list[0].fundo || { cor: '#ffffff' }, camadas: list[0].camadas }
    : { formato: 'zapfuse-arte', versao: 2, largura: W, altura: H, paginas: list.map((p) => ({ fundo: p.fundo || { cor: '#ffffff' }, camadas: p.camadas })) });

  // Põe uma página da arte num canvas do Fabric (o tamanho de exibição fica com quem chama).
  async function load(c, doc, o = {}, i = 0) {
    doc = page(check(doc), i);
    const objs = [];
    for (const l of doc.camadas) objs.push(await make(l, o));
    c.zfLoading = true;
    c.clear();
    c.zfW = Math.round(n(doc.largura));
    c.zfH = Math.round(n(doc.altura));
    await setFundo(c, doc.fundo, o);
    if (objs.length) c.add(...objs);
    c.zfLoading = false;
    c.requestRenderAll();
    return c;
  }
  const save = (c) => ({ formato: 'zapfuse-arte', versao: 1, largura: c.zfW, altura: c.zfH, fundo: c.zfFundo || { cor: '#ffffff' }, camadas: c.getObjects().map(toLayer) });

  // Desenha uma página (o.pagina, padrão a 1ª) no tamanho real (ou × o.escala) e devolve "data:image/png;base64,..." (ou jpeg).
  async function render(doc, o = {}, format = 'png', quality = 0.92) {
    doc = page(check(doc), n(o.pagina));
    const sc = new F.StaticCanvas(null, { width: Math.round(doc.largura), height: Math.round(doc.altura), enableRetinaScaling: false });
    await load(sc, doc, o);
    if (format === 'jpeg' && !doc.fundo?.cor && !doc.fundo?.degrade && !doc.fundo?.imagem) sc.backgroundColor = '#ffffff';
    sc.renderAll();
    const url = sc.toDataURL({ format, quality, multiplier: Math.min(1, Math.max(0.05, n(o.escala, 1))) });
    sc.dispose();
    return url;
  }

  // Referência de mídia no navegador: "midia:12" ou "#12" vira o endereço do arquivo na biblioteca.
  const mediaUrl = (src) => { const m = String(src).match(/^(?:midia:|#)(\d+)$/); return m ? `/api/media/${m[1]}/file` : src; };

  window.Arte = { load, save, render, make, toLayer, setFill, setFundo, gradient, points, applyMask, applyFilters, lock, loadFont, check, pages, page, join, mediaUrl, place, SYSTEM, POLY, MASKS };
})();
