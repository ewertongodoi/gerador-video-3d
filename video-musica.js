// Músicas lo-fi geradas no próprio navegador (Web Audio). Composição original,
// sem samples nem gravações de terceiros: livre de direitos autorais.
(function () {
  const MUSICAS = {
    tranquilo: { nome: "Lo-fi tranquilo", bpm: 72, seed: 11, acordes: [[53, 57, 60, 64, 67], [52, 55, 59, 62], [50, 53, 57, 60, 64], [48, 52, 55, 59]], escala: [65, 67, 69, 72, 74, 76], chuva: 0 },
    porDoSol: { nome: "Lo-fi pôr do sol", bpm: 80, seed: 23, acordes: [[51, 55, 58, 62], [50, 53, 57, 60], [48, 51, 55, 58, 62], [46, 50, 53, 57]], escala: [63, 65, 67, 70, 72, 74], chuva: 0 },
    noturno: { nome: "Lo-fi noturno", bpm: 68, seed: 37, acordes: [[45, 52, 55, 60, 59], [50, 53, 57, 60, 64], [43, 50, 54, 59], [48, 52, 55, 59, 62]], escala: [64, 67, 69, 72, 74, 76], chuva: 0 },
    cafe: { nome: "Lo-fi café (jazz)", bpm: 86, seed: 41, acordes: [[50, 53, 57, 60, 64], [43, 53, 57, 59, 64], [48, 52, 55, 59, 62], [45, 55, 58, 61, 65]], escala: [67, 69, 72, 74, 76, 79], chuva: 0 },
    chuva: { nome: "Lo-fi chuva", bpm: 70, seed: 53, acordes: [[48, 55, 59, 64], [45, 52, 55, 60], [41, 53, 57, 64], [43, 55, 59, 62, 64]], escala: [67, 69, 72, 74, 76], chuva: 1 },
  }

  const hz = (m) => 440 * Math.pow(2, (m - 69) / 12)
  function rng(seed) {
    let s = seed >>> 0
    return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296)
  }
  function ruido(ctx, seg, cor) {
    const n = Math.floor(ctx.sampleRate * seg)
    const b = ctx.createBuffer(1, n, ctx.sampleRate)
    const d = b.getChannelData(0)
    let last = 0
    for (let i = 0; i < n; i++) {
      const w = Math.random() * 2 - 1
      if (cor === "marrom") { last = (last + 0.02 * w) / 1.02; d[i] = last * 3.5 } else d[i] = w
    }
    return b
  }

  async function renderizar(chave, duracao) {
    const m = MUSICAS[chave]
    if (!m) return null
    const sr = 44100
    const ctx = new OfflineAudioContext(2, Math.ceil(sr * (duracao + 0.2)), sr)
    const r = rng(m.seed)
    const beat = 60 / m.bpm
    const compasso = beat * 4
    const swing = beat * 0.16

    // cadeia final: lowpass "abafado" + compressor + fade
    const master = ctx.createGain()
    master.gain.setValueAtTime(0, 0)
    master.gain.linearRampToValueAtTime(0.9, 1.2)
    master.gain.setValueAtTime(0.9, Math.max(1.3, duracao - 2.8))
    master.gain.linearRampToValueAtTime(0, duracao)
    const comp = ctx.createDynamicsCompressor()
    comp.threshold.value = -16; comp.ratio.value = 3; comp.attack.value = 0.01; comp.release.value = 0.25
    const lp = ctx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 3200; lp.Q.value = 0.4
    master.connect(lp); lp.connect(comp); comp.connect(ctx.destination)

    // "wow" de fita: LFO lento no tom dos instrumentos
    const wow = ctx.createOscillator(); wow.frequency.value = 0.45
    const wowG = ctx.createGain(); wowG.gain.value = 7
    wow.connect(wowG); wow.start(0)

    const busEP = ctx.createGain(); busEP.gain.value = 0.16
    const lpEP = ctx.createBiquadFilter(); lpEP.type = "lowpass"; lpEP.frequency.value = 1700
    busEP.connect(lpEP); lpEP.connect(master)

    function nota(t, midi, dur, vel, bus, tipo = "ep") {
      const f = hz(midi)
      const g = ctx.createGain()
      g.gain.setValueAtTime(0, t)
      g.gain.linearRampToValueAtTime(vel, t + (tipo === "lead" ? 0.03 : 0.012))
      g.gain.exponentialRampToValueAtTime(vel * 0.35, t + Math.min(dur, 1.2))
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.6)
      const parc = tipo === "lead" ? [[1, 1, "triangle"]] : [[1, 1, "sine"], [2, 0.18, "sine"], [3.01, 0.05, "sine"], [1.003, 0.5, "triangle"]]
      for (const [mult, amp, forma] of parc) {
        const o = ctx.createOscillator(); o.type = forma; o.frequency.value = f * mult
        wowG.connect(o.detune)
        const ga = ctx.createGain(); ga.gain.value = amp
        o.connect(ga); ga.connect(g)
        o.start(t); o.stop(t + dur + 0.7)
      }
      g.connect(bus)
    }

    // bateria
    const busBat = ctx.createGain(); busBat.gain.value = 0.55; busBat.connect(master)
    const bufRuido = ruido(ctx, 1)
    function bumbo(t, v) {
      const o = ctx.createOscillator(); o.type = "sine"
      o.frequency.setValueAtTime(120, t); o.frequency.exponentialRampToValueAtTime(45, t + 0.14)
      const g = ctx.createGain(); g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.38)
      o.connect(g); g.connect(busBat); o.start(t); o.stop(t + 0.4)
    }
    function caixa(t, v) {
      const s = ctx.createBufferSource(); s.buffer = bufRuido
      const bp = ctx.createBiquadFilter(); bp.type = "bandpass"; bp.frequency.value = 1500; bp.Q.value = 0.7
      const g = ctx.createGain(); g.gain.setValueAtTime(v * 0.5, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.2)
      s.connect(bp); bp.connect(g); g.connect(busBat); s.start(t, r() * 0.5, 0.25)
      const o = ctx.createOscillator(); o.frequency.value = 190
      const go = ctx.createGain(); go.gain.setValueAtTime(v * 0.25, t); go.gain.exponentialRampToValueAtTime(0.0001, t + 0.1)
      o.connect(go); go.connect(busBat); o.start(t); o.stop(t + 0.12)
    }
    function chimbal(t, v) {
      const s = ctx.createBufferSource(); s.buffer = bufRuido
      const hp = ctx.createBiquadFilter(); hp.type = "highpass"; hp.frequency.value = 7000
      const g = ctx.createGain(); g.gain.setValueAtTime(v * 0.18, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.05)
      s.connect(hp); hp.connect(g); g.connect(busBat); s.start(t, r() * 0.8, 0.07)
    }
    // baixo
    const busBaixo = ctx.createGain(); busBaixo.gain.value = 0.32
    const lpB = ctx.createBiquadFilter(); lpB.type = "lowpass"; lpB.frequency.value = 400
    busBaixo.connect(lpB); lpB.connect(master)
    function baixo(t, midi, dur) {
      const o = ctx.createOscillator(); o.type = "triangle"; o.frequency.value = hz(midi)
      const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(1, t + 0.02)
      g.gain.exponentialRampToValueAtTime(0.25, t + dur); g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.15)
      o.connect(g); g.connect(busBaixo); o.start(t); o.stop(t + dur + 0.2)
    }
    const busLead = ctx.createGain(); busLead.gain.value = 0.07
    const lpL = ctx.createBiquadFilter(); lpL.type = "lowpass"; lpL.frequency.value = 2200
    busLead.connect(lpL); lpL.connect(master)
    // eco simples na melodia
    const eco = ctx.createDelay(1); eco.delayTime.value = beat * 0.75
    const ecoG = ctx.createGain(); ecoG.gain.value = 0.32
    lpL.connect(eco); eco.connect(ecoG); ecoG.connect(eco); ecoG.connect(master)

    const nComp = Math.ceil(duracao / compasso) + 1
    for (let c = 0; c < nComp; c++) {
      const t0 = 0.05 + c * compasso
      if (t0 > duracao) break
      const ac = m.acordes[c % m.acordes.length]
      // acorde (dedilhado leve) no 1 e no "e" do 2
      const ataques = [[0, 1.9 * beat, 0.9], [1.5 * beat + swing, 2.3 * beat, 0.6]]
      if (c % 2 === 1) ataques.push([3.5 * beat + swing, 0.5 * beat, 0.4])
      for (const [off, dur, v] of ataques) ac.forEach((n, k) => nota(t0 + off + k * 0.014 + r() * 0.01, n, dur, v * (0.7 + r() * 0.3) / ac.length * 2.2, busEP))
      baixo(t0, ac[0] - 12, beat * 1.6)
      baixo(t0 + beat * 2.5 + swing, ac[0] - 12, beat * 1.2)
      if (c >= 1) {
        for (let b = 0; b < 4; b++) {
          const tb = t0 + b * beat
          if (b === 0 || (b === 2 && r() < 0.8)) bumbo(tb, 0.9)
          if (b === 2 && r() < 0.35) bumbo(tb + beat * 0.5 + swing, 0.6)
          if (b === 1 || b === 3) caixa(tb + 0.012, 0.7 + r() * 0.2)
          chimbal(tb, 0.6 + r() * 0.3)
          if (r() < 0.85) chimbal(tb + beat * 0.5 + swing, 0.35 + r() * 0.25)
        }
      }
      if (c >= 2) {
        let tm = t0 + beat * (r() < 0.5 ? 0 : 0.5)
        const qtd = 2 + Math.floor(r() * 3)
        for (let k = 0; k < qtd && tm < t0 + compasso; k++) {
          nota(tm, m.escala[Math.floor(r() * m.escala.length)], beat * 0.8, 0.9, busLead, "lead")
          tm += beat * (r() < 0.5 ? 1 : 1.5)
        }
      }
    }

    // chiado de vinil + estalos
    const vin = ctx.createBufferSource()
    const vb = ctx.createBuffer(1, Math.ceil(sr * 4), sr)
    const vd = vb.getChannelData(0)
    for (let i = 0; i < vd.length; i++) {
      vd[i] = (Math.random() * 2 - 1) * 0.012
      if (Math.random() < 0.00018) vd[i] += (Math.random() < 0.5 ? -1 : 1) * (0.25 + Math.random() * 0.4)
    }
    vin.buffer = vb; vin.loop = true
    const vg = ctx.createGain(); vg.gain.value = 0.5
    const vlp = ctx.createBiquadFilter(); vlp.type = "lowpass"; vlp.frequency.value = 5000
    vin.connect(vlp); vlp.connect(vg); vg.connect(master); vin.start(0)

    if (m.chuva) {
      const ch = ctx.createBufferSource(); ch.buffer = ruido(ctx, 5, "marrom"); ch.loop = true
      const chf = ctx.createBiquadFilter(); chf.type = "bandpass"; chf.frequency.value = 900; chf.Q.value = 0.3
      const chg = ctx.createGain(); chg.gain.value = 0.22
      ch.connect(chf); chf.connect(chg); chg.connect(master); ch.start(0)
      const ch2 = ctx.createBufferSource(); ch2.buffer = ruido(ctx, 3); ch2.loop = true
      const ch2f = ctx.createBiquadFilter(); ch2f.type = "highpass"; ch2f.frequency.value = 4000
      const ch2g = ctx.createGain(); ch2g.gain.value = 0.025
      ch2.connect(ch2f); ch2f.connect(ch2g); ch2g.connect(master); ch2.start(0)
    }
    return await ctx.startRendering()
  }

  window.EGMusica = { MUSICAS, renderizar }
})()
