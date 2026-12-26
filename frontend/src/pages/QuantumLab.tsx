import { useEffect, useMemo, useRef, useState } from 'react';

type C = { re: number; im: number };
const c = (re = 0, im = 0): C => ({ re, im });
const add = (a: C, b: C) => c(a.re + b.re, a.im + b.im);
const mul = (a: C, b: C) => c(a.re * b.re - a.im * b.im, a.re * b.im + a.im * b.re);
const fmt = (x: number) => (Math.abs(x) < 0.0005 ? '0' : x.toFixed(3).replace(/0+$/, '').replace(/\.$/, ''));
const fmtC = (a: C) => Math.abs(a.im) < 0.0005 ? fmt(a.re) : `${fmt(a.re)}${a.im >= 0 ? '+' : ''}${fmt(a.im)}i`;
const basis = (i: number, n: number) => i.toString(2).padStart(n, '0');
// qubit 0 is leftmost in |q0 q1 ...>
const bitAt = (i: number, q: number, n: number) => (i >> (n - 1 - q)) & 1;

const GATES: Record<string, { m: C[][]; eq: string; te: string; en: string }> = {
  H: { m: [[c(Math.SQRT1_2), c(Math.SQRT1_2)], [c(Math.SQRT1_2), c(-Math.SQRT1_2)]], eq: 'H = (1/√2)[[1, 1], [1, −1]]   •   H|0⟩ = (|0⟩+|1⟩)/√2', te: 'H gate superposition create chestundi — 0 AND 1 rendu okesari, 50-50.', en: 'H creates superposition: both 0 and 1 together, 50-50.' },
  X: { m: [[c(0), c(1)], [c(1), c(0)]], eq: 'X = [[0, 1], [1, 0]]   •   X|0⟩ = |1⟩,  X|1⟩ = |0⟩', te: 'X gate bit flip chestundi, NOT gate laga.', en: 'X flips the qubit, like a NOT gate.' },
  Z: { m: [[c(1), c(0)], [c(0), c(-1)]], eq: 'Z = [[1, 0], [0, −1]]   •   Z|1⟩ = −|1⟩', te: 'Z gate probability marchadu, phase (− sign) marchutundi.', en: 'Z changes phase, not probability.' },
};

function applyGate(state: C[], gate: string, q: number, n: number): C[] {
  const m = GATES[gate].m; const out = state.map(x => ({ ...x }));
  for (let i = 0; i < state.length; i++) if (bitAt(i, q, n) === 0) {
    const j = i | (1 << (n - 1 - q)); const a = state[i], b = state[j];
    out[i] = add(mul(m[0][0], a), mul(m[0][1], b));
    out[j] = add(mul(m[1][0], a), mul(m[1][1], b));
  }
  return out;
}
function applyCNOT(state: C[], control: number, target: number, n: number): C[] {
  const out = state.map(x => ({ ...x }));
  for (let i = 0; i < state.length; i++) if (bitAt(i, control, n) === 1 && bitAt(i, target, n) === 0) {
    const j = i | (1 << (n - 1 - target)); out[i] = state[j]; out[j] = state[i];
  }
  return out;
}
// Bloch vector from reduced density matrix of qubit q
function bloch(state: C[], q: number, n: number): [number, number, number] {
  let r00 = 0, r11 = 0; let r01 = c();
  for (let i = 0; i < state.length; i++) {
    const p = state[i].re ** 2 + state[i].im ** 2;
    if (bitAt(i, q, n) === 0) { r00 += p; const j = i | (1 << (n - 1 - q)); r01 = add(r01, mul(state[i], c(state[j].re, -state[j].im))); }
    else r11 += p;
  }
  return [2 * r01.re, -2 * r01.im, r00 - r11];
}

function BlochCanvas({ vec, label }: { vec: [number, number, number]; label: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const cur = useRef<[number, number, number]>([0, 0, 1]);
  useEffect(() => {
    let raf = 0; const t0 = performance.now();
    const draw = (t: number) => {
      const cv = ref.current; if (!cv) return;
      const ctx = cv.getContext('2d'); if (!ctx) return;
      // ease current vector toward target
      cur.current = cur.current.map((v, i) => v + (vec[i] - v) * 0.06) as [number, number, number];
      const [vx, vy, vz] = cur.current;
      const W = cv.width, H = cv.height, cx = W / 2, cy = H / 2, R = W * 0.36;
      const ang = (t - t0) / 2600; // slow 3D rotation
      const proj = (x: number, y: number, z: number) => {
        const xr = x * Math.cos(ang) - y * Math.sin(ang);
        const yr = x * Math.sin(ang) + y * Math.cos(ang);
        const tilt = 0.42;
        const y2 = yr * Math.cos(tilt) - z * Math.sin(tilt);
        const z2 = yr * Math.sin(tilt) + z * Math.cos(tilt);
        const s = R * (1 + z2 * 0.12);
        return [cx + xr * s, cy - y2 * s, z2] as const;
      };
      ctx.clearRect(0, 0, W, H);
      const grad = ctx.createRadialGradient(cx - R * .4, cy - R * .5, R * .1, cx, cy, R * 1.25);
      grad.addColorStop(0, 'rgba(167,139,250,.55)'); grad.addColorStop(1, 'rgba(30,27,75,.08)');
      ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.fillStyle = grad; ctx.fill();
      ctx.strokeStyle = 'rgba(124,58,237,.75)'; ctx.lineWidth = 1.6; ctx.stroke();
      // latitude + longitude wireframe (true 3D projection)
      ctx.lineWidth = 1;
      for (let k = -2; k <= 2; k++) {
        const z = k / 3, r = Math.sqrt(Math.max(0, 1 - z * z));
        ctx.beginPath();
        for (let s = 0; s <= 64; s++) { const a = s / 64 * Math.PI * 2; const [px, py] = proj(r * Math.cos(a), r * Math.sin(a), z); s ? ctx.lineTo(px, py) : ctx.moveTo(px, py); }
        ctx.strokeStyle = 'rgba(124,58,237,.28)'; ctx.stroke();
      }
      for (let k = 0; k < 6; k++) {
        const phi = k * Math.PI / 6; ctx.beginPath();
        for (let s = 0; s <= 64; s++) { const th = s / 64 * Math.PI * 2; const [px, py] = proj(Math.sin(th) * Math.cos(phi), Math.sin(th) * Math.sin(phi), Math.cos(th)); s ? ctx.lineTo(px, py) : ctx.moveTo(px, py); }
        ctx.strokeStyle = 'rgba(249,115,22,.25)'; ctx.stroke();
      }
      // axes + poles
      const pole = (v: [number, number, number], txt: string, col: string) => { const [px, py] = proj(...v); ctx.fillStyle = col; ctx.font = 'bold 15px system-ui'; ctx.textAlign = 'center'; ctx.fillText(txt, px, py - 6); };
      pole([0, 0, 1.18], '|0⟩', '#7c3aed'); pole([0, 0, -1.28], '|1⟩', '#ea580c');
      // state arrow with glow + tip sphere
      const [ax, ay] = proj(vx, vy, vz);
      ctx.shadowColor = '#f97316'; ctx.shadowBlur = 14;
      ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(ax, ay); ctx.strokeStyle = '#f97316'; ctx.lineWidth = 4; ctx.lineCap = 'round'; ctx.stroke();
      ctx.beginPath(); ctx.arc(ax, ay, 8, 0, Math.PI * 2); ctx.fillStyle = '#f97316'; ctx.fill();
      ctx.shadowBlur = 0;
      ctx.beginPath(); ctx.arc(cx, cy, 4, 0, Math.PI * 2); ctx.fillStyle = '#312e81'; ctx.fill();
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [vec]);
  return (
    <div style={{ textAlign: 'center' }}>
      <canvas ref={ref} width={260} height={260} style={{ width: 'min(260px,72vw)', height: 'auto' }} aria-label={`Bloch sphere ${label}`} />
      <div style={{ fontWeight: 800 }}>{label}</div>
      <div style={{ fontSize: 13, opacity: .75 }}>Bloch vector ({vec.map(v => fmt(v)).join(', ')})</div>
    </div>
  );
}

const btn: React.CSSProperties = { padding: '12px 18px', borderRadius: 12, border: '1px solid #c4b5fd', background: '#fff', fontWeight: 800, cursor: 'pointer', minHeight: 48, fontSize: 16 };
const primary: React.CSSProperties = { ...btn, background: 'linear-gradient(135deg,#7c3aed,#f97316)', color: '#fff', border: 'none' };
const card: React.CSSProperties = { background: '#fff', border: '1px solid #e9d5ff', borderRadius: 20, padding: 20, boxShadow: '0 10px 30px rgba(76,29,149,.08)' };

export function QuantumLab() {
  const [bits, setBits] = useState<number[]>([0, 1]);
  const [state, setState] = useState<C[] | null>(null);
  const [selected, setSelected] = useState(0);
  const [control, setControl] = useState(0);
  const [target, setTarget] = useState(1);
  const [log, setLog] = useState<string[]>(['Step 1: Bits create chei — bit click chesthe 0/1 toggle avutundi.']);
  const [equation, setEquation] = useState('Classical bits: b ∈ {0, 1}');
  const [measured, setMeasured] = useState<string | null>(null);
  const [shots, setShots] = useState<Record<string, number>>({});
  const n = bits.length;
  const probs = useMemo(() => state ? state.map(a => a.re ** 2 + a.im ** 2) : [], [state]);
  const stateEq = state ? '|ψ⟩ = ' + state.map((a, i) => Math.abs(a.re) + Math.abs(a.im) > 0.0005 ? `(${fmtC(a)})|${basis(i, n)}⟩` : null).filter(Boolean).join(' + ') : '—';
  const say = (s: string) => setLog(l => [s, ...l].slice(0, 8));

  const convert = () => {
    const idx = parseInt(bits.join(''), 2);
    const st = Array.from({ length: 2 ** n }, (_, i) => c(i === idx ? 1 : 0));
    setState(st); setMeasured(null); setShots({});
    setEquation(`|${bits.join('')}⟩  →  state vector lo index ${idx} = 1, migatha anni 0`);
    say(`Step 3: Convert ayindi! Bits ${bits.join('')} → qubits |${bits.join('')}⟩. Internal ga 2^${n} = ${2 ** n} amplitudes create ayyayi.`);
  };
  const gate = (g: string) => {
    if (!state) return;
    setState(applyGate(state, g, selected, n)); setMeasured(null);
    setEquation(GATES[g].eq);
    say(`${g} gate qubit ${selected} meeda: ${GATES[g].te} (${GATES[g].en})`);
  };
  const cnot = () => {
    if (!state || control === target) { say('CNOT ki control, target veru veru qubits undali mawa.'); return; }
    setState(applyCNOT(state, control, target, n)); setMeasured(null);
    setEquation(`CNOT: control q${control}=1 ayithe target q${target} flip. Mundu H(q${control}) chesthe entanglement (Bell state) vastundi.`);
    say(`CNOT q${control} → q${target}: control 1 unna states lo target flip ayindi.`);
  };
  const measure = (times = 1) => {
    if (!state) return;
    const counts = { ...shots }; let last = '';
    for (let s = 0; s < times; s++) {
      let r = Math.random(), idx = 0;
      while (idx < probs.length - 1 && r > probs[idx]) { r -= probs[idx]; idx++; }
      last = basis(idx, n); counts[last] = (counts[last] || 0) + 1;
    }
    setShots(counts); setMeasured(last);
    if (times === 1) {
      const idx = parseInt(last, 2);
      setState(state.map((_, i) => c(i === idx ? 1 : 0)));
      setEquation(`Measurement: P(|${last}⟩) = |amplitude|² → result |${last}⟩, state collapse ayindi.`);
      say(`Measure chesam: result |${last}⟩. Superposition collapse ayindi — ippudu okka state matrame.`);
    } else say(`${times} shots run chesam (state collapse cheyyakunda sampling). Histogram choodu.`);
  };
  const reset = () => { setState(null); setMeasured(null); setShots({}); setEquation('Classical bits: b ∈ {0, 1}'); say('Reset: malli bits nunchi start chei.'); };

  return (
    <main style={{ maxWidth: 1180, margin: '0 auto', padding: '28px 16px 64px', fontFamily: 'system-ui,sans-serif', color: '#1e1b4b', background: 'linear-gradient(180deg,#faf5ff,#fff7ed)' }}>
      <h1 style={{ fontSize: 'clamp(30px,6vw,52px)', margin: '8px 0' }}>⚛️ Quantum Lab</h1>
      <p style={{ fontSize: 18, maxWidth: 760 }}>Nuvve bits create chei, qubits ga convert chei, lopala em jarugutundo step-by-step 3D lo choodu. <b>Auto equation</b> prathi step ki update avutundi.</p>
      <p style={{ opacity: .8 }}>You create the bits, convert them to qubits, and watch the internal work in 3D — equations update live. This is a mathematically correct simulation, not real quantum hardware.</p>

      <section style={{ ...card, marginTop: 20 }}>
        <h2>1️⃣ Bits create chei <span style={{ fontSize: 14, opacity: .7 }}>(1–3 bits)</span></h2>
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
          {bits.map((b, i) => (
            <button key={i} disabled={!!state} onClick={() => setBits(bits.map((x, j) => j === i ? 1 - x : x))}
              style={{ width: 84, height: 96, borderRadius: 18, border: '3px solid ' + (b ? '#f97316' : '#7c3aed'), background: b ? '#fff7ed' : '#f5f3ff', fontSize: 38, fontWeight: 900, cursor: state ? 'not-allowed' : 'pointer' }}>
              {b}<div style={{ fontSize: 12 }}>bit {i}</div>
            </button>
          ))}
          {!state && <>
            <button style={btn} disabled={n >= 3} onClick={() => setBits([...bits, 0])}>+ Bit</button>
            <button style={btn} disabled={n <= 1} onClick={() => setBits(bits.slice(0, -1))}>− Bit</button>
            <button style={primary} onClick={convert}>Convert Bits → Qubits ⚛️</button>
          </>}
          {state && <button style={btn} onClick={reset}>↺ Malli bits ki (Reset)</button>}
        </div>
        <p>Classical value: <b>{bits.join('')}</b> = {parseInt(bits.join(''), 2)} (decimal). Bit ante 0 <i>leda</i> 1 — switch ON/OFF laga.</p>
      </section>

      <section style={{ ...card, marginTop: 18, background: '#1e1b4b', color: '#fff' }}>
        <h2 style={{ marginTop: 0 }}>🧮 Auto Equation (live)</h2>
        <div style={{ fontFamily: 'ui-monospace,monospace', fontSize: 'clamp(15px,3.4vw,21px)', lineHeight: 1.7, wordBreak: 'break-word' }}>
          <div>{equation}</div>
          <div style={{ color: '#fdba74' }}>{stateEq}</div>
          {state && <div style={{ fontSize: 14, opacity: .9 }}>Σ|amplitude|² = {fmt(probs.reduce((a, b) => a + b, 0))} ✓ &nbsp;•&nbsp; P(outcome) = |amplitude|²</div>}
        </div>
      </section>

      {state && <>
        <section style={{ ...card, marginTop: 18 }}>
          <h2>2️⃣ 3D Qubits — Bloch Spheres</h2>
          <p>Arrow paiki unte |0⟩, kindaki unte |1⟩, madhyalo unte superposition. Sphere tirugutundi — 3D lo choodu.</p>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'center' }}>
            {bits.map((_, i) => <BlochCanvas key={i} vec={bloch(state, i, n)} label={`Qubit ${i}${selected === i ? ' ★' : ''}`} />)}
          </div>
        </section>

        <section style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(290px,1fr))', gap: 18, marginTop: 18 }}>
          <div style={card}>
            <h2>3️⃣ Gates apply chei</h2>
            <label>Qubit select: </label>
            <select value={selected} onChange={e => setSelected(+e.target.value)} style={{ padding: 10, borderRadius: 10, fontSize: 16 }}>
              {bits.map((_, i) => <option key={i} value={i}>Qubit {i}</option>)}
            </select>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 14 }}>
              {['H', 'X', 'Z'].map(g => <button key={g} style={primary} onClick={() => gate(g)}>{g} gate</button>)}
            </div>
            {n >= 2 && <div style={{ marginTop: 18 }}>
              <b>CNOT (entanglement):</b><br />
              <label>Control </label>
              <select value={control} onChange={e => setControl(+e.target.value)} style={{ padding: 8, borderRadius: 8 }}>{bits.map((_, i) => <option key={i} value={i}>q{i}</option>)}</select>
              <label> Target </label>
              <select value={target} onChange={e => setTarget(+e.target.value)} style={{ padding: 8, borderRadius: 8 }}>{bits.map((_, i) => <option key={i} value={i}>q{i}</option>)}</select>
              <button style={{ ...btn, marginLeft: 10 }} onClick={cnot}>CNOT</button>
              <p style={{ fontSize: 14 }}>Try: H on q0 → CNOT q0→q1 = Bell state. 00 leda 11 matrame vastundi!</p>
            </div>}
          </div>

          <div style={card}>
            <h2>4️⃣ Probabilities & Measurement</h2>
            {probs.map((p, i) => (
              <div key={i} style={{ margin: '8px 0' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>|{basis(i, n)}⟩</span><b>{(p * 100).toFixed(1)}%</b></div>
                <div style={{ height: 16, background: '#ede9fe', borderRadius: 8 }}><div style={{ height: 16, width: `${p * 100}%`, background: 'linear-gradient(90deg,#7c3aed,#f97316)', borderRadius: 8, transition: 'width .5s' }} /></div>
              </div>
            ))}
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 14 }}>
              <button style={primary} onClick={() => measure(1)}>Measure (1 shot)</button>
              <button style={btn} onClick={() => measure(100)}>100 shots</button>
            </div>
            {measured && <p style={{ fontSize: 20 }}>Result: <b>|{measured}⟩</b></p>}
            {Object.keys(shots).length > 0 && <p>Histogram: {Object.entries(shots).sort().map(([k, v]) => `|${k}⟩ × ${v}`).join('   ')}</p>}
          </div>
        </section>
      </>}

      <section style={{ ...card, marginTop: 18 }}>
        <h2>🔍 Internal work — step by step</h2>
        <ol style={{ lineHeight: 1.9, paddingLeft: 22 }}>
          <li><b>Create:</b> nuvvu bits pettavu ({bits.join('')}).</li>
          <li><b>Encode:</b> computer lopala state vector create avutundi — {n} qubits ki 2^{n} = {2 ** n} amplitudes.</li>
          <li><b>Convert:</b> bit value unna index ki amplitude 1, migathavi 0.</li>
          <li><b>Gates:</b> prathi gate matrix multiplication tho amplitudes marchutundi (equation paina choodu).</li>
          <li><b>Measure:</b> P = |amplitude|² probability tho okka result vastundi, state collapse avutundi.</li>
        </ol>
        <div style={{ background: '#faf5ff', borderRadius: 14, padding: 14 }}>
          {log.map((l, i) => <div key={i} style={{ padding: '4px 0', opacity: i ? .65 : 1 }}>{i === 0 ? '▶ ' : '• '}{l}</div>)}
        </div>
      </section>
    </main>
  );
}
export default QuantumLab;
