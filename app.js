// Gerador de vídeo 3D (EG). Profundidade por IA no próprio navegador (Depth Anything V2 small,
// via transformers.js) + câmera 3D em WebGL2 sobre a foto deformada pela profundidade.
import { pipeline, env } from 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2/dist/transformers.min.js';

const $ = s => document.querySelector(s);
const W = 1080, H = 1920, ASP = W / H;
const NAVY = '#1F2A3C', OURO = '#C4A56A', SANS = 'Jost, system-ui, sans-serif', SERIF = '"Cormorant Garamond", Georgia, serif';
const CONTATO = { fone: '(11) 94076-2912', insta: '@ewerton.godoi', creci: 'CRECI 322963-F', nome: 'Ewerton Godoi' };
const TESTE = new URLSearchParams(location.search).has('teste');
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const MOVS = { auto: 'Movimento automático', aproximar: 'Aproximar', afastar: 'Afastar', esquerda: 'Deslizar p/ esquerda', direita: 'Deslizar p/ direita', subir: 'Subir', descer: 'Descer' };

// ---------- configurações (lembradas no aparelho) ----------
const CFG = Object.assign({ tempo: '2.5', forca: '1', transicao: 'corte', musica: 'tranquilo', selo: true, final: true },
  JSON.parse(localStorage.getItem('eg3dCfg') || '{}'));
const salvarCfg = () => localStorage.setItem('eg3dCfg', JSON.stringify(CFG));

// ---------- fotos ----------
let FOTOS = [], seq = 0;
const carregarImg = src => new Promise((ok, erro) => { const i = new Image(); i.onload = () => ok(i); i.onerror = erro; i.src = src });
function reduzir(img, lado) {
  const k = Math.min(1, lado / Math.max(img.naturalWidth, img.naturalHeight));
  const c = document.createElement('canvas'); c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); return c;
}
async function adicionar(files) {
  for (const f of files) {
    if (!f.type.startsWith('image/')) continue;
    const url = URL.createObjectURL(f);
    let img; try { img = await carregarImg(url) } catch (e) { URL.revokeObjectURL(url); continue }
    const ft = { id: ++seq, url, w: img.naturalWidth, h: img.naturalHeight, mov: 'auto', prof: null, st: 'fila',
      mini: reduzir(img, 360).toDataURL('image/jpeg', .8), entrada: reduzir(img, 640) };
    FOTOS.push(ft);
  }
  render(); fila();
}
function render() {
  $('#fotos').innerHTML = FOTOS.map((f, i) => `
    <div class="ft" data-id="${f.id}">
      <div class="im"><img src="${f.mini}" alt=""><span class="n">${i + 1}</span>
        <span class="st ${f.st === 'ok' ? 'ok' : ''}">${{ fila: 'na fila…', analisando: 'lendo profundidade…', ok: '3D pronto ✓', aprox: '3D aproximado' }[f.st]}</span></div>
      <select>${Object.entries(MOVS).map(([k, v]) => `<option value="${k}"${k === f.mov ? ' selected' : ''}>${v}</option>`).join('')}</select>
      <div class="bar"><button data-a="esq" title="Mover para antes">◀</button><button data-a="dir" title="Mover para depois">▶</button><button data-a="del" title="Remover">✕</button></div>
    </div>`).join('');
  FOTOS.forEach(f => { if (f.prof) mostrarMapa(f) });
  const pronto = FOTOS.length > 0;
  $('#btPrev').disabled = $('#btGerar').disabled = !pronto || gravando;
}
function mostrarMapa(f) {
  const el = document.querySelector(`.ft[data-id="${f.id}"] .im`); if (!el || el.querySelector('canvas')) return;
  const { w, h, d } = f.prof, c = document.createElement('canvas'); c.width = w; c.height = h;
  const cx = c.getContext('2d'), im = cx.createImageData(w, h);
  for (let i = 0; i < w * h; i++) { const v = d[i] * 255; im.data[i * 4] = v * .8; im.data[i * 4 + 1] = v * .85; im.data[i * 4 + 2] = 60 + v * .75; im.data[i * 4 + 3] = 255 }
  cx.putImageData(im, 0, 0); c.title = 'Mapa de profundidade (claro = perto)'; el.appendChild(c);
}
$('#fotos').addEventListener('click', e => {
  const b = e.target.closest('button'), card = e.target.closest('.ft'); if (!card) return;
  const i = FOTOS.findIndex(f => f.id == card.dataset.id);
  if (!b) { card.querySelector('.im').classList.toggle('ver'); return }
  if (b.dataset.a === 'del') { pararTudo(); URL.revokeObjectURL(FOTOS[i].url); liberar(FOTOS[i]); FOTOS.splice(i, 1) }
  if (b.dataset.a === 'esq' && i > 0) [FOTOS[i - 1], FOTOS[i]] = [FOTOS[i], FOTOS[i - 1]];
  if (b.dataset.a === 'dir' && i < FOTOS.length - 1) [FOTOS[i + 1], FOTOS[i]] = [FOTOS[i], FOTOS[i + 1]];
  render(); quadroParado();
});
$('#fotos').addEventListener('change', e => {
  const card = e.target.closest('.ft'); const f = FOTOS.find(f => f.id == card.dataset.id); if (f) { f.mov = e.target.value; quadroParado() }
});
const solta = $('#solta');
solta.onclick = () => $('#arquivo').click();
$('#arquivo').onchange = e => { adicionar([...e.target.files]); e.target.value = '' };
solta.ondragover = e => { e.preventDefault(); solta.classList.add('sobre') };
solta.ondragleave = () => solta.classList.remove('sobre');
solta.ondrop = e => { e.preventDefault(); solta.classList.remove('sobre'); adicionar([...e.dataTransfer.files]) };

// ---------- profundidade por IA ----------
let estimador = null, carregando = null, modoIA = '';
env.backends.onnx.wasm.wasmPaths = new URL('ort/', location.href).href;
env.allowLocalModels = false;
function avisoModelo(html) { const el = $('#modelo'); el.hidden = !html; el.innerHTML = html || '' }
async function obterEstimador() {
  if (estimador) return estimador;
  if (carregando) return carregando;
  carregando = (async () => {
    const tentativas = [];
    if (navigator.gpu && !TESTE) tentativas.push({ device: 'webgpu', dtype: 'fp16' }, { device: 'webgpu', dtype: 'fp32' });
    tentativas.push({ device: 'wasm', dtype: 'q8' });
    const vistos = {};
    for (const t of tentativas) {
      try {
        avisoModelo('Preparando a leitura de profundidade (só na primeira vez, cerca de 25 MB)…');
        const p = await pipeline('depth-estimation', 'onnx-community/depth-anything-v2-small', {
          ...t, progress_callback: ev => {
            if (ev.status === 'progress' && ev.total > 1e6) { vistos[ev.file] = ev; const tot = Object.values(vistos).reduce((a, v) => a + v.total, 0), car = Object.values(vistos).reduce((a, v) => a + v.loaded, 0); avisoModelo(`Baixando o leitor de profundidade… ${Math.round(car / tot * 100)}%`) }
          }
        });
        // teste rápido: se a GPU falhar na prática, cai para o próximo modo
        const c = document.createElement('canvas'); c.width = 64; c.height = 64; c.getContext('2d').fillRect(0, 0, 32, 64);
        await p(c.toDataURL());
        modoIA = t.device; estimador = p; avisoModelo(''); return p;
      } catch (e) { console.warn('profundidade', t, e) }
    }
    avisoModelo('<span class="erro">Não consegui carregar a leitura de profundidade neste aparelho. Vou usar uma profundidade aproximada (chão perto, teto longe).</span>');
    return null;
  })();
  return carregando;
}
let filaRodando = false;
async function fila() {
  if (filaRodando) return; filaRodando = true;
  try {
    for (; ;) {
      const f = FOTOS.find(f => f.st === 'fila'); if (!f) break;
      f.st = 'analisando'; render();
      const est = await obterEstimador();
      try {
        if (!est) throw new Error('sem IA');
        const r = await est(f.entrada.toDataURL('image/jpeg', .9));
        f.prof = posProcessar(r.depth);
        f.st = 'ok';
      } catch (e) { if (est) console.warn(e); f.prof = profAproximada(f.entrada.width, f.entrada.height); f.st = 'aprox' }
      f.malha = null; render(); quadroParado();
    }
  } finally { filaRodando = false }
}
// normaliza (0 = longe, 1 = perto), engorda os objetos da frente e suaviza para não rasgar nas bordas
function posProcessar(raw) {
  const w = raw.width, h = raw.height, src = raw.data, ch = raw.channels || 1;
  let d = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) d[i] = src[i * ch] / 255;
  const r = Math.max(2, Math.round(Math.max(w, h) / 160));
  d = filtro(d, w, h, r, 'max'); d = filtro(d, w, h, r * 2, 'media'); d = filtro(d, w, h, r * 2, 'media');
  let lo = 1, hi = 0; for (const v of d) { if (v < lo) lo = v; if (v > hi) hi = v }
  const k = hi - lo > 1e-3 ? 1 / (hi - lo) : 0; for (let i = 0; i < d.length; i++) d[i] = (d[i] - lo) * k;
  return { w, h, d };
}
function filtro(d, w, h, r, tipo) {
  const passo = (ent, sai, n, m, idx) => { // percorre linhas de tamanho n, m linhas
    for (let y = 0; y < m; y++) for (let x = 0; x < n; x++) {
      let acc = tipo === 'max' ? 0 : 0, c = 0;
      for (let k = Math.max(0, x - r); k <= Math.min(n - 1, x + r); k++) { const v = ent[idx(k, y)]; if (tipo === 'max') { if (v > acc) acc = v } else { acc += v; c++ } }
      sai[idx(x, y)] = tipo === 'max' ? acc : acc / c;
    }
  };
  const a = new Float32Array(d.length), b = new Float32Array(d.length);
  passo(d, a, w, h, (x, y) => y * w + x); passo(a, b, h, w, (x, y) => x * w + y); return b;
}
function profAproximada(w, h) {
  const d = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const v = y / (h - 1), cx = Math.abs(x / (w - 1) - .5) * 2; d[y * w + x] = clamp(Math.pow(v, 1.6) * .85 + cx * .15 * v, 0, 1) }
  return { w, h, d };
}

// ---------- WebGL ----------
const tela = $('#tela'), cx = tela.getContext('2d');
const glc = document.createElement('canvas'); glc.width = W; glc.height = H;
const gl = glc.getContext('webgl2', { antialias: true, premultipliedAlpha: false, preserveDrawingBuffer: true });
const FOV = 40 * Math.PI / 180, TY = Math.tan(FOV / 2), TX = TY * ASP, D = 1 / TY; // plano z=0 cobre altura 2
let prog, U = {};
function iniciarGL() {
  if (!gl) return;
  const sh = (t, s) => { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(o)); return o };
  prog = gl.createProgram();
  gl.attachShader(prog, sh(gl.VERTEX_SHADER, `#version 300 es
    in vec3 p; in vec2 uv; uniform vec3 cam; uniform mat4 P; out vec2 v;
    void main(){ v=uv; gl_Position=P*vec4(p-cam,1.0); }`));
  gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, `#version 300 es
    precision highp float; in vec2 v; uniform sampler2D t; uniform float a; out vec4 o;
    void main(){ o=vec4(texture(t,v).rgb,a); }`));
  gl.linkProgram(prog); gl.useProgram(prog);
  for (const n of ['cam', 'P', 't', 'a']) U[n] = gl.getUniformLocation(prog, n);
  const near = .05, far = 50, f = 1 / TY;
  gl.uniformMatrix4fv(U.P, false, new Float32Array([f / ASP, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) / (near - far), -1, 0, 0, 2 * far * near / (near - far), 0]));
  gl.uniform1i(U.t, 0);
  gl.enable(gl.DEPTH_TEST); gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  gl.viewport(0, 0, W, H);
}
iniciarGL();

// tamanho do plano (foto cobrindo a tela 9:16) e alcance de profundidade
function geometria(f) {
  const a = f.w / f.h, ph = Math.max(2, 2 * ASP / a), pw = ph * a, I = +CFG.forca;
  return { pw, ph, zmax: .10 * D * I, zmin: -.42 * D * I };
}
function malha(f) {
  const chave = CFG.forca + ':' + (f.prof ? f.prof.w : 0);
  if (f.malha && f.malha.chave === chave) return f.malha;
  if (f.malha) { gl.deleteVertexArray(f.malha.vao); f.malha.bufs.forEach(b => gl.deleteBuffer(b)) }
  const g = geometria(f), pr = f.prof || profAproximada(64, Math.round(64 * f.h / f.w));
  const N = 200, gx = f.w >= f.h ? N : Math.round(N * f.w / f.h), gy = f.w >= f.h ? Math.round(N * f.h / f.w) : N;
  const pos = new Float32Array((gx + 1) * (gy + 1) * 3), uv = new Float32Array((gx + 1) * (gy + 1) * 2);
  const amostra = (u, v) => { // bilinear
    const x = u * (pr.w - 1), y = v * (pr.h - 1), x0 = Math.floor(x), y0 = Math.floor(y), x1 = Math.min(pr.w - 1, x0 + 1), y1 = Math.min(pr.h - 1, y0 + 1), fx = x - x0, fy = y - y0, d = pr.d;
    return (d[y0 * pr.w + x0] * (1 - fx) + d[y0 * pr.w + x1] * fx) * (1 - fy) + (d[y1 * pr.w + x0] * (1 - fx) + d[y1 * pr.w + x1] * fx) * fy;
  };
  let k = 0;
  for (let j = 0; j <= gy; j++) for (let i = 0; i <= gx; i++) {
    const u = i / gx, v = j / gy, n = amostra(u, v), z = g.zmin + n * (g.zmax - g.zmin), s = (D - z) / D;
    pos[k * 3] = (u - .5) * g.pw * s; pos[k * 3 + 1] = (.5 - v) * g.ph * s; pos[k * 3 + 2] = z;
    uv[k * 2] = u; uv[k * 2 + 1] = v; k++;
  }
  const idx = new Uint32Array(gx * gy * 6); k = 0;
  for (let j = 0; j < gy; j++) for (let i = 0; i < gx; i++) {
    const a = j * (gx + 1) + i, b = a + 1, c = a + gx + 1, d = c + 1;
    idx.set([a, c, b, b, c, d], k); k += 6;
  }
  const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
  const bp = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, bp); gl.bufferData(gl.ARRAY_BUFFER, pos, gl.STATIC_DRAW);
  let l = gl.getAttribLocation(prog, 'p'); gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, 3, gl.FLOAT, false, 0, 0);
  const bu = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, bu); gl.bufferData(gl.ARRAY_BUFFER, uv, gl.STATIC_DRAW);
  l = gl.getAttribLocation(prog, 'uv'); gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, 2, gl.FLOAT, false, 0, 0);
  const bi = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, bi); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW);
  gl.bindVertexArray(null);
  f.malha = { chave, vao, n: idx.length, bufs: [bp, bu, bi], g };
  return f.malha;
}
// textura em alta só para as fotos em uso (economiza memória no celular)
const MAXTEX = 2048;
function textura(f) {
  if (f.tex) return f.tex;
  if (!f.carregandoTex) f.carregandoTex = carregarImg(f.url).then(img => {
    const c = reduzir(img, Math.min(MAXTEX, gl.getParameter(gl.MAX_TEXTURE_SIZE)));
    const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    f.tex = t; f.carregandoTex = null; return t;
  });
  return null;
}
function liberar(f) {
  if (f.tex) { gl.deleteTexture(f.tex); f.tex = null }
  if (f.malha) { gl.deleteVertexArray(f.malha.vao); f.malha.bufs.forEach(b => gl.deleteBuffer(b)); f.malha = null }
}
const aguardarTex = f => textura(f) ? Promise.resolve() : f.carregandoTex;

// ---------- movimentos de câmera ----------
const AUTO_RETRATO = ['aproximar', 'direita', 'subir', 'aproximar', 'esquerda', 'afastar'];
const AUTO_PAISAGEM = ['direita', 'aproximar', 'esquerda', 'aproximar', 'subir', 'afastar'];
function movimento(f, i) {
  if (f.mov !== 'auto') return f.mov;
  return (f.w > f.h * 1.05 ? AUTO_PAISAGEM : AUTO_RETRATO)[i % 6];
}
// quanto a câmera pode andar de lado sem mostrar a borda da foto
function folga(g, cz, eixo) {
  const meia = eixo === 'x' ? g.pw / 2 : g.ph / 2, tan = eixo === 'x' ? TX : TY;
  return Math.max(0, Math.min(...[g.zmin, 0, g.zmax].map(z => meia * (D - z) / D - (cz - z) * tan)));
}
function planoCamera(f, i) {
  const g = geometria(f), m = movimento(f, i), dz = .16 * D * Math.min(1.25, +CFG.forca + .2);
  let c0, c1;
  if (m === 'aproximar') { c0 = [0, 0, D]; c1 = [0, 0, D - dz] }
  else if (m === 'afastar') { c0 = [0, 0, D - dz]; c1 = [0, 0, D] }
  else {
    const za = D - dz * .45, zb = D - dz, eixo = m === 'esquerda' || m === 'direita' ? 'x' : 'y';
    const L = Math.min(folga(g, za, eixo), folga(g, zb, eixo)) * .92, lim = (eixo === 'x' ? .42 : .3) * Math.min(1.3, +CFG.forca + .3);
    const a = Math.min(L, lim), s = m === 'esquerda' || m === 'subir' ? 1 : -1; // "esquerda": a câmera vai para a esquerda
    if (eixo === 'x') { c0 = [a * s, 0, za]; c1 = [-a * s, 0, zb] } else { c0 = [0, -a * s, za]; c1 = [0, a * s, zb] }
  }
  return { c0, c1 };
}
const suave = p => p < .5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;

// ---------- linha do tempo ----------
function roteiro() {
  const T = +CFG.tempo, fus = CFG.transicao === 'suave' ? .45 : 0, cenas = [];
  let t = 0;
  FOTOS.forEach((f, i) => { cenas.push({ tipo: 'foto', f, i, ini: t, dur: T + (i < FOTOS.length - 1 || CFG.final ? fus : 0), cam: planoCamera(f, i) }); t += T });
  if (CFG.final) { cenas.push({ tipo: 'final', ini: t, dur: 3.2 }); t += 3.2 } else t += fus;
  return { cenas, total: t, fus };
}
function desenharFoto(c, lt, alfa) {
  const f = c.f, tex = textura(f); if (!tex) return false;
  const m = malha(f), p = suave(clamp(lt / c.dur, 0, 1)) * .65 + clamp(lt / c.dur, 0, 1) * .35;
  const cam = c.cam.c0.map((v, k) => v + (c.cam.c1[k] - v) * p);
  gl.bindVertexArray(m.vao); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.uniform3fv(U.cam, cam); gl.uniform1f(U.a, alfa);
  gl.drawElements(gl.TRIANGLES, m.n, gl.UNSIGNED_INT, 0); gl.bindVertexArray(null);
  return true;
}
let SELO = null, LOGO = null;
function selo(x, y, r, a) {
  cx.save(); cx.globalAlpha *= a; cx.shadowColor = 'rgba(0,0,0,.35)'; cx.shadowBlur = 24;
  cx.fillStyle = NAVY; cx.beginPath(); cx.arc(x, y, r, 0, 7); cx.fill(); cx.shadowBlur = 0;
  cx.strokeStyle = OURO; cx.lineWidth = r * .05; cx.beginPath(); cx.arc(x, y, r * .9, 0, 7); cx.stroke();
  if (SELO) cx.drawImage(SELO, x - r * .82, y - r * .82, r * 1.64, r * 1.64); cx.restore();
}
const easeOut = p => 1 - Math.pow(1 - clamp(p, 0, 1), 3);
function espacado(txt, x, y, esp, al) {
  const ls = 'letterSpacing' in cx; if (ls) { cx.letterSpacing = esp + 'px'; cx.textAlign = al || 'left'; cx.fillText(txt, x, y); cx.letterSpacing = '0px'; return }
  cx.textAlign = al || 'left'; cx.fillText(txt, x, y);
}
function cenaFinal(lt) {
  cx.fillStyle = 'rgba(20,28,42,.88)'; cx.fillRect(0, 0, W, H);
  const a = k => easeOut((lt - .1 - k * .15) / .6), dy = k => (1 - a(k)) * 50;
  cx.textAlign = 'center';
  cx.globalAlpha = a(0); selo(W / 2, 560 + dy(0), 150, 1);
  cx.globalAlpha = a(1); cx.fillStyle = '#fff'; cx.font = '500 96px ' + SERIF; cx.fillText('Gostou?', W / 2, 850 + dy(1));
  cx.fillStyle = OURO; cx.font = 'italic 500 76px ' + SERIF; cx.fillText('Agende sua visita', W / 2, 945 + dy(1));
  cx.globalAlpha = a(2); cx.fillStyle = 'rgba(255,255,255,.9)'; cx.font = '400 30px ' + SANS; espacado('WHATSAPP', W / 2, 1080 + dy(2), 6, 'center');
  cx.fillStyle = '#fff'; cx.font = '500 72px ' + SANS; cx.textAlign = 'center'; cx.fillText(CONTATO.fone, W / 2, 1165 + dy(2));
  cx.globalAlpha = a(3); cx.fillStyle = 'rgba(255,255,255,.85)'; cx.font = '400 44px ' + SANS; cx.fillText(CONTATO.insta, W / 2, 1260 + dy(3));
  cx.globalAlpha = a(4); if (LOGO) { const lw = 760, lh = lw * LOGO.height / LOGO.width; cx.drawImage(LOGO, W / 2 - lw / 2, 1500 + dy(4), lw, lh) }
  cx.fillStyle = 'rgba(255,255,255,.6)'; cx.font = '400 28px ' + SANS; cx.fillText(CONTATO.nome + '  ·  ' + CONTATO.creci, W / 2, 1760 + dy(4));
  cx.textAlign = 'left'; cx.globalAlpha = 1;
}
function desenhar(R, t) {
  gl.clearColor(.12, .16, .24, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  const fotos = R.cenas.filter(c => c.tipo === 'foto' && t >= c.ini && t < c.ini + c.dur);
  const fin = R.cenas.find(c => c.tipo === 'final' && t >= c.ini);
  // durante a tela final, a última foto segue ao fundo, parada no fim do movimento
  if (fin && !fotos.length) { const u = R.cenas.filter(c => c.tipo === 'foto').pop(); if (u) fotos.push(Object.assign({}, u, { congelar: true })) }
  fotos.forEach((c, k) => {
    const lt = c.congelar ? c.dur : t - c.ini;
    const alfa = k > 0 && R.fus ? clamp(lt / R.fus, 0, 1) : 1;
    if (k > 0) gl.clear(gl.DEPTH_BUFFER_BIT);
    desenharFoto(c, lt, alfa);
  });
  // pré-carrega a próxima foto e libera as que já passaram
  const atual = R.cenas.findIndex(c => c.tipo === 'foto' && t >= c.ini && t < c.ini + c.dur);
  if (atual >= 0) R.cenas.forEach((c, k) => { if (c.tipo !== 'foto') return; if (k === atual + 1 || k === atual + 2) textura(c.f); else if (k < atual - 1 && c.f.tex && gravando) { gl.deleteTexture(c.f.tex); c.f.tex = null } });
  cx.globalAlpha = 1; cx.drawImage(glc, 0, 0);
  if (fin) cenaFinal(t - fin.ini);
  else if (CFG.selo) selo(W - 120, 150, 70, .95);
}
async function quadroParado() {
  if (tocando || !gl) return;
  if (!FOTOS.length) { cx.fillStyle = NAVY; cx.fillRect(0, 0, W, H); if (LOGO) { const lw = 640, lh = lw * LOGO.height / LOGO.width; cx.drawImage(LOGO, W / 2 - lw / 2, H / 2 - lh / 2, lw, lh) } return }
  const R = roteiro(); await aguardarTex(FOTOS[0]); if (!tocando) desenhar(R, Math.min(.8, R.cenas[0].dur * .3));
}
if (!gl) avisoModelo('<span class="erro">Este navegador não tem WebGL2. Use o Safari ou o Chrome atualizados.</span>');

// ---------- áudio e reprodução ----------
let ac = null, tocando = null, geracao = 0, gravando = false;
const cacheMus = {};
function audioCtx() { if (!ac) ac = new (window.AudioContext || window.webkitAudioContext)(); if (ac.state !== 'running') ac.resume(); return ac }
async function musicaBuf(dur) {
  if (CFG.musica === 'nenhuma') return null; const k = CFG.musica + ':' + dur.toFixed(2);
  if (!cacheMus[k]) cacheMus[k] = await EGMusica.renderizar(CFG.musica, dur); return cacheMus[k];
}
function pararTudo() {
  geracao++;
  if (tocando) { try { tocando.fonte && tocando.fonte.stop() } catch (e) { } tocando.cancelado = true; tocando = null }
  $('#btPrev').textContent = '▶ Pré-visualizar'; $('#btOuvir').textContent = '▶ Ouvir';
}
async function prontoParaRodar(R, st) {
  const fotos = R.cenas.filter(c => c.tipo === 'foto');
  for (let i = 0; i < Math.min(2, fotos.length); i++) await aguardarTex(fotos[i].f);
  st && st('Preparando a música…');
  return musicaBuf(R.total);
}
// roda a linha do tempo em tempo real; resolve true se chegou ao fim
function rodar(R, buf, saidas, aoAndar) {
  return new Promise(ok => {
    const ctx = audioCtx(), meu = { cancelado: false }; tocando = meu;
    const ganho = ctx.createGain(); ganho.gain.value = 1; saidas.forEach(s => ganho.connect(s));
    const t0 = ctx.currentTime + .15;
    if (buf) { const f = ctx.createBufferSource(); f.buffer = buf; f.connect(ganho); f.start(t0); meu.fonte = f }
    const relogio = () => ctx.currentTime - t0;
    const passo = () => {
      if (meu.cancelado) { ok(false); return }
      const t = Math.max(0, relogio());
      desenhar(R, Math.min(t, R.total - .001)); aoAndar && aoAndar(t);
      if (t >= R.total) { tocando = null; ok(true); return }
      requestAnimationFrame(passo);
    };
    passo();
  });
}
const saidaAudio = () => audioCtx().destination;
$('#btPrev').onclick = async () => {
  if (tocando && tocando.tipo === 'prev') { pararTudo(); quadroParado(); return }
  pararTudo(); audioCtx(); const g = geracao;
  const R = roteiro(); $('#btPrev').textContent = '⏳ Preparando…';
  const buf = await prontoParaRodar(R); if (g !== geracao) return;
  $('#btPrev').textContent = '■ Parar';
  const p = rodar(R, buf, [saidaAudio()]); tocando.tipo = 'prev';
  await p; if (g === geracao) { $('#btPrev').textContent = '▶ Pré-visualizar'; tocando = null }
};
$('#btOuvir').onclick = async () => {
  const ja = tocando && tocando.tipo === 'ouvir'; pararTudo(); if (ja || CFG.musica === 'nenhuma') return;
  const g = geracao; const b = await EGMusica.renderizar(CFG.musica, 18); if (g !== geracao) return;
  const ctx = audioCtx(), f = ctx.createBufferSource(); f.buffer = b; f.connect(ctx.destination); f.start();
  tocando = { tipo: 'ouvir', fonte: f }; $('#btOuvir').textContent = '■ Parar';
  f.onended = () => { if (tocando && tocando.fonte === f) { tocando = null; $('#btOuvir').textContent = '▶ Ouvir' } };
};

// ---------- gravação ----------
let ultimoArquivo = null;
$('#btGerar').onclick = async () => {
  pararTudo(); audioCtx();
  const box = $('#status'), txt = $('#stTxt'), bar = $('#stBarra b'); box.hidden = false; $('#stVideo').hidden = true; $('#stAcoes').hidden = true; $('#stBarra').hidden = false;
  const st = (m, p) => { txt.textContent = m; if (p != null) bar.style.width = (p * 100) + '%' };
  gravando = true; $('#btGerar').disabled = $('#btPrev').disabled = true;
  let wake = null; try { wake = await navigator.wakeLock?.request('screen') } catch (e) { }
  try {
    if (!tela.captureStream || !window.MediaRecorder) throw new Error('Este navegador não grava vídeo. Use o Safari (iPhone) ou o Chrome atualizados.');
    if (FOTOS.some(f => f.st === 'fila' || f.st === 'analisando')) { st('Terminando de ler a profundidade das fotos…', 0); while (FOTOS.some(f => f.st === 'fila' || f.st === 'analisando')) await new Promise(r => setTimeout(r, 300)) }
    const R = roteiro(); const buf = await prontoParaRodar(R, st);
    const tipos = ['video/mp4;codecs=avc1.640028,mp4a.40.2', 'video/mp4;codecs=avc1.4d002a,mp4a.40.2', 'video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4;codecs=avc1,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];
    const mime = tipos.find(t => MediaRecorder.isTypeSupported(t)) || '';
    const dest = ac.createMediaStreamDestination();
    const stream = tela.captureStream(30); dest.stream.getAudioTracks().forEach(t => stream.addTrack(t));
    const rec = new MediaRecorder(stream, { mimeType: mime || undefined, videoBitsPerSecond: 10e6, audioBitsPerSecond: 160000 });
    const partes = []; rec.ondataavailable = e => { if (e.data && e.data.size) partes.push(e.data) };
    const parado = new Promise(r => rec.onstop = r);
    desenhar(R, 0); rec.start(1000);
    st('Gravando… mantenha esta tela aberta.', 0);
    const ok = await rodar(R, buf, [dest, saidaAudio()], t => st('Gravando… mantenha esta tela aberta. ' + Math.max(0, Math.ceil(R.total - t)) + ' s', clamp(t / R.total, 0, 1)));
    await new Promise(r => setTimeout(r, 120));
    rec.stop(); await parado; stream.getTracks().forEach(t => t.stop()); tocando = null;
    if (!ok) { st('Gravação cancelada.', 0); return }
    const tipo = (rec.mimeType || mime || 'video/mp4').split(';')[0], ext = tipo.includes('mp4') ? 'mp4' : 'webm';
    const blob = new Blob(partes, { type: tipo });
    const nome = 'video-3d-' + new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '') + '.' + ext;
    ultimoArquivo = new File([blob], nome, { type: tipo });
    const url = URL.createObjectURL(blob); $('#stVideo').src = url; $('#stVideo').hidden = false;
    $('#btBaixar').href = url; $('#btBaixar').download = nome; $('#stAcoes').hidden = false; $('#stBarra').hidden = true;
    $('#btShare').hidden = !(navigator.canShare && navigator.canShare({ files: [ultimoArquivo] }));
    st('Pronto! Vídeo de ' + Math.round(R.total) + ' s' + (ext === 'webm' ? ' (formato WebM: este navegador não grava MP4)' : '') + '.');
    window.__ultimoVideo = blob;
  } catch (e) { console.error(e); st(''); txt.innerHTML = '<span class="erro">' + esc(e.message) + '</span>' }
  finally { gravando = false; render(); try { wake && wake.release() } catch (e) { } quadroParado() }
};
$('#btShare').onclick = async () => { if (!ultimoArquivo) return; try { await navigator.share({ files: [ultimoArquivo] }) } catch (e) { } };
const aoSair = () => { if (!gravando) pararTudo() };
document.addEventListener('visibilitychange', () => { if (document.hidden) aoSair() });

// ---------- início ----------
$('#musica').innerHTML = Object.entries(EGMusica.MUSICAS).map(([k, m]) => `<option value="${k}">${m.nome}</option>`).join('') + '<option value="nenhuma">Sem música</option>';
for (const k of ['tempo', 'forca', 'transicao', 'musica']) { $('#' + k).value = CFG[k]; $('#' + k).onchange = e => { CFG[k] = e.target.value; salvarCfg(); pararTudo(); quadroParado() } }
for (const k of ['selo', 'final']) { $('#' + k).checked = CFG[k]; $('#' + k).onchange = e => { CFG[k] = e.target.checked; salvarCfg(); pararTudo(); quadroParado() } }
Promise.all([carregarImg('selo-EG.png').catch(() => null), carregarImg('logo-EG.png').catch(() => null)]).then(([s, l]) => { SELO = s; LOGO = l; quadroParado() });
document.fonts && document.fonts.load('500 40px Jost');
window.__eg3d = { FOTOS, roteiro, desenhar, adicionar, profAproximada, aguardarTex, get CFG() { return CFG } };
