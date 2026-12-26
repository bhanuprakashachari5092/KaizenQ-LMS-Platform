import { useEffect, useMemo, useRef, useState } from 'react';

/* Advanced Quantum Lab — exact state-vector simulator (1–3 qubits).
   Scientific representation: Dirac notation, amplitudes + phases, reduced
   density matrices, Bloch vectors (θ, φ, purity), von Neumann entropy,
   concurrence (2 qubits), expectation values, circuit diagram, interference. */

type C = { re: number; im: number };
const c = (re = 0, im = 0): C => ({ re, im });
const add = (a: C, b: C) => c(a.re + b.re, a.im + b.im);
const mul = (a: C, b: C) => c(a.re * b.re - a.im * b.im, a.re * b.im + a.im * b.re);
const conj = (a: C) => c(a.re, -a.im);
const abs2 = (a: C) => a.re * a.re + a.im * a.im;
const fmt = (x: number, d = 3) => (Math.abs(x) < 0.0005 ? '0' : x.toFixed(d).replace(/0+$/, '').replace(/\.$/, ''));
const fmtC = (a: C) => Math.abs(a.im) < 0.0005 ? fmt(a.re) : `${fmt(a.re)}${a.im >= 0 ? '+' : ''}${fmt(a.im)}i`;
const basis = (i: number, n: number) => i.toString(2).padStart(n, '0');
const bitAt = (i: number, q: number, n: number) => (i >> (n - 1 - q)) & 1;
const S = Math.SQRT1_2;

type GateDef = { m: C[][]; eq: string; desc: string };
const GATES: Record<string, GateDef> = {
  H: { m: [[c(S), c(S)], [c(S), c(-S)]], eq: 'H = (1/√2)[[1,1],[1,−1]]', desc: 'Creates an equal superposition (50-50).' },
  X: { m: [[c(0), c(1)], [c(1), c(0)]], eq: 'X = [[0,1],[1,0]]  (Pauli-X, NOT)', desc: 'Flips the qubit: |0⟩ ↔ |1⟩.' },
  Y: { m: [[c(0), c(0, -1)], [c(0, 1), c(0)]], eq: 'Y = [[0,−i],[i,0]]  (Pauli-Y)', desc: 'Flip combined with a phase factor of i.' },
  Z: { m: [[c(1), c(0)], [c(0), c(-1)]], eq: 'Z = [[1,0],[0,−1]]  (Pauli-Z)', desc: 'Phase flip: |1⟩ → −|1⟩. Probabilities are unchanged.' },
  S: { m: [[c(1), c(0)], [c(0), c(0, 1)]], eq: 'S = [[1,0],[0,i]]  (phase π/2)', desc: 'Rotates the phase by 90°.' },
  T: { m: [[c(1), c(0)], [c(0), c(S, S)]], eq: 'T = [[1,0],[0,e^{iπ/4}]]  (phase π/4)', desc: 'Rotates the phase by 45°.' },
};
const rotGate = (axis: string, deg: number): GateDef => {
  const t = deg * Math.PI / 180, co = Math.cos(t / 2), si = Math.sin(t / 2);
  if (axis === 'Rx') return { m: [[c(co), c(0, -si)], [c(0, -si), c(co)]], eq: `Rx(${deg}°) = cos(θ/2)I − i·sin(θ/2)X`, desc: `Rotation of ${deg}° about the X axis.` };
  if (axis === 'Ry') return { m: [[c(co), c(-si)], [c(si), c(co)]], eq: `Ry(${deg}°) = [[cos θ/2, −sin θ/2],[sin θ/2, cos θ/2]]`, desc: `Rotation of ${deg}° about the Y axis.` };
  return { m: [[c(co, -si), c(0)], [c(0), c(co, si)]], eq: `Rz(${deg}°) = diag(e^{−iθ/2}, e^{iθ/2})`, desc: `Phase rotation of ${deg}° about the Z axis.` };
};

function applyMatrix(state: C[], m: C[][], q: number, n: number): C[] {
  const out = state.map(x => ({ ...x }));
  for (let i = 0; i < state.length; i++) if (bitAt(i, q, n) === 0) {
    const j = i | (1 << (n - 1 - q)), a = state[i], b = state[j];
    out[i] = add(mul(m[0][0], a), mul(m[0][1], b));
    out[j] = add(mul(m[1][0], a), mul(m[1][1], b));
  }
  return out;
}
function applyTwo(state: C[], kind: string, a: number, b: number, n: number): C[] {
  const out = state.map(x => ({ ...x }));
  for (let i = 0; i < state.length; i++) {
    const ba = bitAt(i, a, n), bb = bitAt(i, b, n);
    if (kind === 'CNOT' && ba === 1 && bb === 0) { const j = i | (1 << (n - 1 - b)); out[i] = state[j]; out[j] = state[i]; }
    if (kind === 'CZ' && ba === 1 && bb === 1) out[i] = c(-state[i].re, -state[i].im);
    if (kind === 'SWAP' && ba === 0 && bb === 1) { const j = (i | (1 << (n - 1 - a))) & ~(1 << (n - 1 - b)); out[i] = state[j]; out[j] = state[i]; }
  }
  return out;
}
/* Reduced density matrix ρ_q and Bloch vector r = (⟨X⟩, ⟨Y⟩, ⟨Z⟩) */
function reduced(state: C[], q: number, n: number) {
  let r00 = 0, r11 = 0, r01 = c();
  for (let i = 0; i < state.length; i++) {
    if (bitAt(i, q, n) === 0) { r00 += abs2(state[i]); const j = i | (1 << (n - 1 - q)); r01 = add(r01, mul(state[i], conj(state[j]))); }
    else r11 += abs2(state[i]);
  }
  const vec: [number, number, number] = [2 * r01.re, -2 * r01.im, r00 - r11];
  const len = Math.min(1, Math.hypot(...vec));
  const purity = (1 + len * len) / 2;                       // Tr(ρ²)
  const l1 = (1 + len) / 2, l2 = (1 - len) / 2;              // eigenvalues of ρ_q
  const entropy = -(l1 > 1e-12 ? l1 * Math.log2(l1) : 0) - (l2 > 1e-12 ? l2 * Math.log2(l2) : 0); // von Neumann, bits
  const theta = Math.acos(Math.max(-1, Math.min(1, vec[2] / (len || 1)))) * 180 / Math.PI;
  const phi = Math.atan2(vec[1], vec[0]) * 180 / Math.PI;
  return { r00, r11, r01, vec, len, purity, entropy, theta, phi };
}
/* Concurrence for 2 qubits: C = |⟨ψ| (Y⊗Y) |ψ*⟩| for pure states */
function concurrence(state: C[], n: number): number | null {
  if (n !== 2) return null;
  const yy = applyMatrix(applyMatrix(state.map(conj), GATES.Y.m, 0, n), GATES.Y.m, 1, n);
  let s = c(); for (let i = 0; i < 4; i++) s = add(s, mul(conj(state[i]), yy[i]));
  return Math.min(1, Math.hypot(s.re, s.im));
}

function BlochCanvas({ vec, label, sub }: { vec: [number, number, number]; label: string; sub: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const cur = useRef<[number, number, number]>([0, 0, 1]);
  const vecRef = useRef(vec);
  vecRef.current = vec;
  // Mobile / coarse-pointer devices get a smaller canvas (lower effective DPR),
  // fewer wireframe segments, no shadow blur, and a 30 fps cap so the
  // animation stays smooth instead of hanging the page.
  const isMobile = typeof window !== 'undefined' &&
    (window.matchMedia('(max-width: 768px)').matches || window.matchMedia('(pointer: coarse)').matches);
  const size = isMobile ? 220 : 300;
  useEffect(() => {
    const cv = ref.current; if (!cv) return;
    const ctx = cv.getContext('2d'); if (!ctx) return;
    const seg = isMobile ? 36 : 64;              // wireframe resolution
    const latCount: number = isMobile ? 3 : 5;           // latitude rings
    const lonCount = isMobile ? 3 : 6;           // longitude rings
    const frameMs = isMobile ? 1000 / 30 : 0;    // throttle RAF on mobile
    const lerp = isMobile ? 0.10 : 0.055;
    let raf = 0, running = false, last = 0;
    const t0 = performance.now();
    const draw = (t: number) => {
      if (!running) return;
      raf = requestAnimationFrame(draw);
      if (frameMs && t - last < frameMs) return; // skip frame (throttle)
      last = t;
      const target = vecRef.current;
      cur.current = cur.current.map((v, i) => v + (target[i] - v) * lerp) as [number, number, number];
      const [vx, vy, vz] = cur.current;
      const W = cv.width, cx = W / 2, cy = W / 2, R = W * 0.34;
      const ang = (t - t0) / 3200, tilt = 0.45;
      const proj = (x: number, y: number, z: number) => {
        const xr = x * Math.cos(ang) - y * Math.sin(ang), yr = x * Math.sin(ang) + y * Math.cos(ang);
        const y2 = yr * Math.cos(tilt) - z * Math.sin(tilt), z2 = yr * Math.sin(tilt) + z * Math.cos(tilt);
        const s = R * (1 + z2 * 0.10);
        return [cx + xr * s, cy - y2 * s, z2] as const;
      };
      ctx.clearRect(0, 0, W, W);
      const g = ctx.createRadialGradient(cx - R * .45, cy - R * .55, R * .08, cx, cy, R * 1.3);
      g.addColorStop(0, 'rgba(221,214,254,.95)'); g.addColorStop(.55, 'rgba(167,139,250,.45)'); g.addColorStop(1, 'rgba(49,46,129,.18)');
      ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.fillStyle = g; ctx.fill();
      ctx.strokeStyle = 'rgba(109,40,217,.8)'; ctx.lineWidth = 1.8; ctx.stroke();
      const ring = (pts: [number, number, number][], col: string, w = 1) => {
        ctx.beginPath(); pts.forEach((p, i) => { const [px, py] = proj(...p); i ? ctx.lineTo(px, py) : ctx.moveTo(px, py); });
        ctx.strokeStyle = col; ctx.lineWidth = w; ctx.stroke();
      };
      for (let k = 0; k < latCount; k++) {
        const z = latCount === 1 ? 0 : -2 / 3 + (4 / 3) * (k / (latCount - 1)), r = Math.sqrt(Math.max(0, 1 - z * z));
        const equator = Math.abs(z) < 0.01;
        ring(Array.from({ length: seg + 1 }, (_, s) => { const a = s / seg * 2 * Math.PI; return [r * Math.cos(a), r * Math.sin(a), z] as [number, number, number]; }),
          equator ? 'rgba(234,88,12,.85)' : 'rgba(124,58,237,.30)', equator ? 2 : 1);
      }
      for (let k = 0; k < lonCount; k++) { const ph = k * Math.PI / lonCount;
        ring(Array.from({ length: seg + 1 }, (_, s) => { const th = s / seg * 2 * Math.PI; return [Math.sin(th) * Math.cos(ph), Math.sin(th) * Math.sin(ph), Math.cos(th)] as [number, number, number]; }), 'rgba(249,115,22,.22)'); }
      const axis = (v: [number, number, number], txt: string, col: string) => {
        const [x1, y1] = proj(-v[0] * 1.12, -v[1] * 1.12, -v[2] * 1.12), [x2, y2] = proj(v[0] * 1.22, v[1] * 1.22, v[2] * 1.22);
        ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.strokeStyle = col; ctx.lineWidth = 1.4; ctx.setLineDash([4, 4]); ctx.stroke(); ctx.setLineDash([]);
        ctx.fillStyle = col; ctx.font = `bold ${isMobile ? 13 : 15}px system-ui`; ctx.textAlign = 'center'; ctx.fillText(txt, x2, y2 - 4);
      };
      axis([1, 0, 0], 'x  |+⟩', '#059669'); axis([0, 1, 0], 'y  |+i⟩', '#0284c7'); axis([0, 0, 1], 'z  |0⟩', '#7c3aed');
      const [bx, by] = proj(0, 0, -1.3); ctx.fillStyle = '#ea580c'; ctx.font = `bold ${isMobile ? 13 : 15}px system-ui`; ctx.textAlign = 'center'; ctx.fillText('|1⟩', bx, by + 14);
      const phi = Math.atan2(vy, vx), rr = Math.hypot(vx, vy);
      if (rr > 0.08) ring(Array.from({ length: (isMobile ? 16 : 32) + 1 }, (_, s) => { const a = phi * s / (isMobile ? 16 : 32); return [Math.cos(a), Math.sin(a), 0] as [number, number, number]; }), 'rgba(2,132,199,.9)', 3);
      const [ax, ay] = proj(vx, vy, vz);
      if (!isMobile) { ctx.shadowColor = '#f97316'; ctx.shadowBlur = 12; }
      ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(ax, ay); ctx.strokeStyle = '#ea580c'; ctx.lineWidth = 4.5; ctx.lineCap = 'round'; ctx.stroke();
      ctx.beginPath(); ctx.arc(ax, ay, 9, 0, Math.PI * 2); ctx.fillStyle = '#f97316'; ctx.fill();
      ctx.shadowBlur = 0;
      ctx.beginPath(); ctx.arc(cx, cy, 4, 0, Math.PI * 2); ctx.fillStyle = '#312e81'; ctx.fill();
    };
    const start = () => { if (!running && !document.hidden) { running = true; last = 0; raf = requestAnimationFrame(draw); } };
    const stop = () => { running = false; cancelAnimationFrame(raf); };
    // Pause when scrolled offscreen or the tab is hidden.
    const io = 'IntersectionObserver' in window
      ? new IntersectionObserver(entries => entries.forEach(e => e.isIntersecting ? start() : stop()), { rootMargin: '80px' })
      : null;
    if (io) io.observe(cv); else start();
    const onVis = () => document.hidden ? stop() : start();
    document.addEventListener('visibilitychange', onVis);
    return () => { stop(); io?.disconnect(); document.removeEventListener('visibilitychange', onVis); };
  }, [isMobile]);
  return (
    <div style={{ textAlign: 'center', minWidth: 'min(240px,90vw)' }}>
      <canvas ref={ref} width={size} height={size} style={{ width: `min(${size}px,80vw)`, height: 'auto', aspectRatio: '1', display: 'block', margin: '0 auto', touchAction: 'pan-y' }} aria-label={`Bloch sphere ${label}`} />
      <div style={{ fontWeight: 900 }}>{label}</div>
      <div style={{ fontSize: 12.5, opacity: .8, fontFamily: 'ui-monospace,monospace' }}>{sub}</div>
    </div>
  );
}

type Step = { label: string; gate: string; q?: number; a?: number; b?: number; deg?: number };
const btn: React.CSSProperties = { padding: '11px 18px', borderRadius: 12, border: '1px solid #e2e8f0', background: '#ffffff', color: '#0f172a', fontWeight: 600, cursor: 'pointer', minHeight: 46, fontSize: 14.5, letterSpacing: '-0.01em', boxShadow: '0 1px 2px rgba(15,23,42,.05)' };
const primary: React.CSSProperties = { ...btn, background: 'linear-gradient(135deg,#6d28d9,#7c3aed 55%,#f97316)', color: '#fff', border: '1px solid transparent', fontWeight: 700, boxShadow: '0 8px 20px -8px rgba(124,58,237,.55)' };
/* Sections sit directly on the full-page background — no boxed cards. */
const card: React.CSSProperties = { background: 'rgba(255,255,255,.86)', border: '1px solid rgba(226,232,240,.9)', borderRadius: 20, padding: 'clamp(18px,3vw,28px)', boxShadow: '0 1px 2px rgba(15,23,42,.04), 0 16px 40px -24px rgba(76,29,149,.25)', maxWidth: 1240, marginLeft: 'auto', marginRight: 'auto', width: '100%', boxSizing: 'border-box' };
const mono: React.CSSProperties = { fontFamily: 'ui-monospace,monospace' };

export function QuantumLab() {
  const [bits, setBits] = useState<number[]>([0, 0]);
  const [state, setState] = useState<C[] | null>(null);
  const [steps, setSteps] = useState<Step[]>([]);
  const [selected, setSelected] = useState(0);
  const [control, setControl] = useState(0);
  const [target, setTarget] = useState(1);
  const [angle, setAngle] = useState(90);
  const [log, setLog] = useState<string[]>(['Step 1: Create your bits, then convert them to qubits.']);
  const [equation, setEquation] = useState('Classical bits: b ∈ {0,1}');
  const [matrix, setMatrix] = useState<string[]>([]);
  const [measured, setMeasured] = useState<string | null>(null);
  const [shots, setShots] = useState<Record<string, number>>({});
  const [xp, setXp] = useState(0);
  const [done, setDone] = useState<Record<string, boolean>>({});
  const [replaying, setReplaying] = useState(false);
  const n = bits.length;
  const probs = useMemo(() => state ? state.map(abs2) : [], [state]);
  const reds = useMemo(() => state ? bits.map((_, i) => reduced(state, i, n)) : [], [state, bits, n]);
  const conc = state ? concurrence(state, n) : null;
  const stateEq = state ? '|ψ⟩ = ' + state.map((a, i) => Math.hypot(a.re, a.im) > 0.0005 ? `(${fmtC(a)})|${basis(i, n)}⟩` : null).filter(Boolean).join(' + ') : '—';
  const say = (s: string) => setLog(l => [s, ...l].slice(0, 9));
  const award = (id: string, pts: number, msg: string) => { if (!done[id]) { setDone(d => ({ ...d, [id]: true })); setXp(x => x + pts); say(`🏆 Challenge complete: ${msg} (+${pts} XP)`); } };

  const checkChallenges = (st: C[], nn: number) => {
    const p = st.map(abs2);
    if (nn >= 1 && p.some(x => Math.abs(x - 0.5) < 0.01) && p.filter(x => x > 0.01).length === 2) award('super', 10, 'Created a superposition');
    if (nn === 2 && Math.abs(p[0] - .5) < .01 && Math.abs(p[3] - .5) < .01) award('bell', 25, 'Bell state (entanglement)');
    if (nn === 3 && Math.abs(p[0] - .5) < .01 && Math.abs(p[7] - .5) < .01) award('ghz', 40, 'GHZ state (3-qubit entanglement)');
    if (st.some(a => a.re < -0.1)) award('phase', 15, 'Negative amplitude / phase interference');
  };
  const initial = (bs: number[]) => { const idx = parseInt(bs.join(''), 2); return Array.from({ length: 2 ** bs.length }, (_, i) => c(i === idx ? 1 : 0)); };
  const convert = (bs = bits) => {
    const st = initial(bs); setState(st); setSteps([]); setMeasured(null); setShots({});
    setEquation(`|${bs.join('')}⟩ → state vector: index ${parseInt(bs.join(''), 2)} amplitude = 1`);
    setMatrix([]); say(`Converted bits ${bs.join('')} to qubits |${bs.join('')}⟩ with ${2 ** bs.length} amplitudes (2^${bs.length}).`);
  };
  const pushStep = (st: C[], step: Step, eq: string, mat: C[][] | null, msg: string) => {
    setState(st); setSteps(s => [...s, step]); setMeasured(null); setEquation(eq);
    setMatrix(mat ? mat.map(r => '[ ' + r.map(fmtC).join('   ') + ' ]') : []);
    say(msg); checkChallenges(st, n);
  };
  const gate = (g: string) => { if (!state) return; const d = GATES[g];
    pushStep(applyMatrix(state, d.m, selected, n), { label: `${g} q${selected}`, gate: g, q: selected }, `${d.eq}   on q${selected}`, d.m, `${g} gate q${selected}: ${d.desc}`); };
  const rot = (axis: string) => { if (!state) return; const d = rotGate(axis, angle);
    pushStep(applyMatrix(state, d.m, selected, n), { label: `${axis}(${angle}°) q${selected}`, gate: axis, q: selected, deg: angle }, `${d.eq}   on q${selected}`, d.m, `${axis}(${angle}°) q${selected}: ${d.desc}`); };
  const two = (kind: string) => {
    if (!state) return;
    if (control === target) { say('Control and target must be different qubits.'); return; }
    const eqs: Record<string, string> = {
      CNOT: `CNOT q${control}→q${target}: |10⟩↔|11⟩ (flips the target when control = 1)`,
      CZ: `CZ q${control},q${target}: |11⟩ → −|11⟩ (phase entanglement)`,
      SWAP: `SWAP q${control}↔q${target}: qubit states exchange`,
    };
    pushStep(applyTwo(state, kind, control, target, n), { label: `${kind} q${control}→q${target}`, gate: kind, a: control, b: target }, eqs[kind], null,
      `${kind} applied. ${kind === 'CNOT' ? 'Apply H to the control first to create a Bell state.' : ''}`);
  };
  const applyStepTo = (st: C[], s: Step, nn: number) =>
    s.gate === 'CNOT' || s.gate === 'CZ' || s.gate === 'SWAP' ? applyTwo(st, s.gate, s.a!, s.b!, nn)
    : applyMatrix(st, (GATES[s.gate] || rotGate(s.gate, s.deg || 90)).m, s.q!, nn);
  const undo = () => {
    if (!steps.length) return;
    const rest = steps.slice(0, -1);
    setState(rest.reduce((st, s) => applyStepTo(st, s, n), initial(bits)));
    setSteps(rest); setMeasured(null); say('Undid the last gate.');
  };
  const replay = async () => {
    if (replaying || !steps.length) return; setReplaying(true);
    let st = initial(bits); setState(st); say('▶ Replay started: step-by-step animation…');
    for (const s of steps) { await new Promise(r => setTimeout(r, 900)); st = applyStepTo(st, s, n); setState(st); setEquation(s.label); }
    setReplaying(false); say('Replay complete. This is the final state.');
  };
  const preset = (name: string) => {
    const conf: Record<string, { bs: number[]; seq: Step[]; note: string }> = {
      bell: { bs: [0, 0], seq: [{ label: 'H q0', gate: 'H', q: 0 }, { label: 'CNOT q0→q1', gate: 'CNOT', a: 0, b: 1 }], note: 'Bell state |Φ+⟩ = (|00⟩+|11⟩)/√2 — full entanglement.' },
      ghz: { bs: [0, 0, 0], seq: [{ label: 'H q0', gate: 'H', q: 0 }, { label: 'CNOT q0→q1', gate: 'CNOT', a: 0, b: 1 }, { label: 'CNOT q0→q2', gate: 'CNOT', a: 0, b: 2 }], note: 'GHZ state (|000⟩+|111⟩)/√2 — 3-qubit entanglement.' },
      interf: { bs: [0], seq: [{ label: 'H q0', gate: 'H', q: 0 }, { label: 'Z q0', gate: 'Z', q: 0 }, { label: 'H q0', gate: 'H', q: 0 }], note: 'Interference: H→Z→H = |1⟩. Phase changed the outcome!' },
      phase: { bs: [0], seq: [{ label: 'H q0', gate: 'H', q: 0 }, { label: 'S q0', gate: 'S', q: 0 }], note: 'Phase state (|0⟩+i|1⟩)/√2 — the Bloch vector lies on the y axis.' },
    };
    const p = conf[name]; setBits(p.bs); setSelected(0); setControl(0); setTarget(1);
    const st = p.seq.reduce((s, step) => applyStepTo(s, step, p.bs.length), initial(p.bs));
    setState(st); setSteps(p.seq); setMeasured(null); setShots({}); setEquation(p.note); setMatrix([]);
    say(p.note); checkChallenges(st, p.bs.length);
  };
  const measure = (times = 1) => {
    if (!state) return;
    const counts = { ...shots }; let last = '';
    for (let s = 0; s < times; s++) { let r = Math.random(), i = 0; while (i < probs.length - 1 && r > probs[i]) { r -= probs[i]; i++; } last = basis(i, n); counts[last] = (counts[last] || 0) + 1; }
    setShots(counts); setMeasured(last);
    if (times === 1) {
      const idx = parseInt(last, 2);
      setState(state.map((_, i) => c(i === idx ? 1 : 0)));
      setEquation(`Born rule: P(|${last}⟩)=|α|²=${fmt(probs[idx])} → result |${last}⟩, collapse.`);
      say(`Measurement result: |${last}⟩. The superposition has collapsed.`);
    } else say(`${times} shots sampled without collapse. Compare the histogram with theory.`);
  };
  const reset = () => { setState(null); setSteps([]); setMeasured(null); setShots({}); setEquation('Classical bits: b ∈ {0,1}'); setMatrix([]); say('Lab reset.'); };
  const totalShots = Object.values(shots).reduce((a, b) => a + b, 0);

  return (
    <main className="qlab" style={{ width: '100%', maxWidth: 'none', margin: 0, minHeight: '100vh', padding: '28px clamp(16px,4vw,56px) 64px', boxSizing: 'border-box', fontFamily: 'Inter,system-ui,-apple-system,sans-serif', color: '#0f172a', letterSpacing: '-0.011em', lineHeight: 1.55,
      backgroundColor: '#f6f7fb',
      backgroundImage: 'radial-gradient(900px 480px at 12% -5%, rgba(124,58,237,.16), transparent 60%), radial-gradient(820px 460px at 92% 0%, rgba(249,115,22,.14), transparent 58%), radial-gradient(rgba(100,116,139,.13) 1px, transparent 1px), linear-gradient(180deg,#eef2ff 0%,#f6f7fb 42%,#fff7ed 100%)',
      backgroundSize: 'auto, auto, 24px 24px, auto' }}>
      <style>{`.qlab button{transition:transform .15s ease,box-shadow .15s ease,border-color .15s ease}.qlab button:hover:not(:disabled){transform:translateY(-1px);border-color:#c4b5fd}.qlab button:active:not(:disabled){transform:translateY(0)}.qlab button:focus-visible,.qlab select:focus-visible,.qlab input:focus-visible{outline:2px solid #7c3aed;outline-offset:2px}.qlab button:disabled{opacity:.45;cursor:not-allowed}.qlab h2{font-size:20px;letter-spacing:-.02em;color:#0f172a}.qlab select{border:1px solid #e2e8f0;background:#fff;color:#0f172a}@media (prefers-reduced-motion:reduce){.qlab *{transition:none!important}}`}</style>
      <div style={{ maxWidth: 1240, margin: '0 auto' }}><span style={{ display: 'inline-block', fontSize: 12, fontWeight: 700, letterSpacing: '.14em', textTransform: 'uppercase', color: '#6d28d9', background: 'rgba(124,58,237,.10)', border: '1px solid rgba(124,58,237,.22)', borderRadius: 999, padding: '6px 12px' }}>Interactive Simulator</span></div>
      <h1 style={{ fontSize: 'clamp(34px,6vw,56px)', lineHeight: 1.05, letterSpacing: '-0.03em', fontWeight: 800, margin: '14px auto 10px', maxWidth: 1240 }}>⚛️ Quantum Lab <span style={{ fontSize: 13, letterSpacing: '.08em', background: 'linear-gradient(135deg,#6d28d9,#f97316)', color: '#fff', borderRadius: 999, padding: '5px 12px', verticalAlign: 'middle' }}>ADVANCED</span></h1>
      <p style={{ fontSize: 17, color: '#334155', maxWidth: 1240, margin: '0 auto' }}>Full scientific 3D representation: Bloch spheres (θ, φ, purity), circuit diagram, amplitudes + phases, density matrix, entanglement entropy, interference — with live equations at every step. <b>{xp} XP</b> 🏆</p>
      <p style={{ color: '#64748b', fontSize: 14.5, maxWidth: 1240, margin: '10px auto 0' }}>Exact state-vector simulation (not real hardware). Create bits → convert them to qubits → experiment with quantum gates.</p>

      <section style={{ ...card, marginTop: 18 }}>
        <h2>1️⃣ Create Bits (1–3) or Choose a Preset Experiment</h2>
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
          {bits.map((b, i) => (
            <button key={i} disabled={!!state} onClick={() => setBits(bits.map((x, j) => j === i ? 1 - x : x))}
              style={{ width: 80, height: 92, borderRadius: 18, border: '3px solid ' + (b ? '#f97316' : '#7c3aed'), background: b ? '#fff7ed' : '#f5f3ff', fontSize: 36, fontWeight: 900, cursor: state ? 'not-allowed' : 'pointer' }}>
              {b}<div style={{ fontSize: 12 }}>bit {i}</div>
            </button>))}
          {!state && <>
            <button style={btn} disabled={n >= 3} onClick={() => setBits([...bits, 0])}>+ Bit</button>
            <button style={btn} disabled={n <= 1} onClick={() => setBits(bits.slice(0, -1))}>− Bit</button>
            <button style={primary} onClick={() => convert()}>Convert Bits → Qubits ⚛️</button>
          </>}
          {state && <button style={btn} onClick={reset}>↺ Reset</button>}
        </div>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 16 }}>
          <button style={btn} onClick={() => preset('bell')}>🔗 Bell State</button>
          <button style={btn} onClick={() => preset('ghz')}>🔗 GHZ (3 qubits)</button>
          <button style={btn} onClick={() => preset('interf')}>🌊 Interference H→Z→H</button>
          <button style={btn} onClick={() => preset('phase')}>🌀 Phase State H→S</button>
        </div>
      </section>

      <section style={{ ...card, marginTop: 18, background: 'rgba(23,18,51,.94)', color: '#fff', borderRadius: 20, padding: '20px clamp(16px,3vw,28px)', boxSizing: 'border-box' }}>
        <h2 style={{ marginTop: 0 }}>🧮 Auto Equation — Dirac Notation (live)</h2>
        <div style={{ ...mono, fontSize: 'clamp(14px,3.2vw,20px)', lineHeight: 1.75, wordBreak: 'break-word' }}>
          <div>{equation}</div>
          <div style={{ color: '#fdba74' }}>{stateEq}</div>
          {matrix.map((r, i) => <div key={i} style={{ color: '#a5b4fc' }}>{r}</div>)}
          {state && <div style={{ fontSize: 13.5, opacity: .9 }}>Σ|αᵢ|² = {fmt(probs.reduce((a, b) => a + b, 0))} ✓ • Born rule P(i)=|αᵢ|²{conc !== null && <> • Concurrence C = {fmt(conc)} {conc > 0.99 ? '(maximally entangled)' : conc < 0.01 ? '(separable)' : '(partially entangled)'}</>}</div>}
        </div>
      </section>

      {state && <>
        <section style={{ ...card, marginTop: 18 }}>
          <h2>2️⃣ Circuit Diagram</h2>
          <div style={{ overflowX: 'auto' }}>
            <svg width={Math.max(420, 130 + steps.length * 92)} height={n * 56 + 30} role="img" aria-label="Quantum circuit">
              {bits.map((_, q) => (
                <g key={q}>
                  <text x={8} y={q * 56 + 40} fontWeight="bold" fill="#4c1d95">q{q} |{bits[q]}⟩</text>
                  <line x1={70} y1={q * 56 + 35} x2={120 + steps.length * 92} y2={q * 56 + 35} stroke="#a78bfa" strokeWidth={2} />
                </g>))}
              {steps.map((s, i) => {
                const x = 100 + i * 92;
                if (s.a !== undefined) return (
                  <g key={i}>
                    <line x1={x} y1={s.a * 56 + 35} x2={x} y2={s.b! * 56 + 35} stroke="#ea580c" strokeWidth={2.5} />
                    <circle cx={x} cy={s.a * 56 + 35} r={7} fill="#ea580c" />
                    <circle cx={x} cy={s.b! * 56 + 35} r={15} fill="#fff" stroke="#ea580c" strokeWidth={2.5} />
                    <text x={x} y={s.b! * 56 + 41} textAnchor="middle" fontWeight="bold" fill="#ea580c">{s.gate === 'SWAP' ? '×' : s.gate === 'CZ' ? 'Z' : '⊕'}</text>
                    <text x={x} y={n * 56 + 24} textAnchor="middle" fontSize={11} fill="#6d28d9">{s.label}</text>
                  </g>);
                return (
                  <g key={i}>
                    <rect x={x - 24} y={s.q! * 56 + 13} width={48} height={44} rx={9} fill="#7c3aed" />
                    <text x={x} y={s.q! * 56 + 41} textAnchor="middle" fontWeight="bold" fill="#fff" fontSize={s.gate.length > 2 ? 11 : 16}>{s.gate}{s.deg ? `${s.deg}°` : ''}</text>
                    <text x={x} y={n * 56 + 24} textAnchor="middle" fontSize={11} fill="#6d28d9">{s.label}</text>
                  </g>);
              })}
              {steps.length === 0 && <text x={90} y={40} fill="#6d28d9">Apply a gate and the circuit will build here…</text>}
            </svg>
          </div>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <button style={btn} onClick={undo} disabled={!steps.length}>↩ Undo gate</button>
            <button style={btn} onClick={replay} disabled={!steps.length || replaying}>{replaying ? '▶ Playing…' : '▶ Replay step animation'}</button>
          </div>
        </section>

        <section style={{ ...card, marginTop: 18 }}>
          <h2>3️⃣ 3D Bloch Spheres — Scientific View</h2>
          <p>Orange ring = equator (superposition), blue arc = phase φ, dashed lines = x/y/z axes. <b>A shorter arrow means the qubit is entangled or mixed</b> (|r| &lt; 1).</p>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', justifyContent: 'center' }}>
            {reds.map((r, i) => <BlochCanvas key={i} vec={r.vec} label={`Qubit ${i}${selected === i ? ' ★' : ''}`}
              sub={`r=(${r.vec.map(v => fmt(v, 2)).join(',')}) |r|=${fmt(r.len, 2)} θ=${fmt(r.theta, 0)}° φ=${fmt(r.phi, 0)}°`} />)}
          </div>
          <div style={{ overflowX: 'auto' }}>
            <table style={{ borderCollapse: 'collapse', width: '100%', fontSize: 14 }}>
              <thead><tr>{['Qubit', '⟨X⟩', '⟨Y⟩', '⟨Z⟩', 'Purity Tr(ρ²)', 'Entropy S (bits)', 'Reduced ρ diag'].map(h => <th key={h} style={{ border: '1px solid #e9d5ff', padding: 8, background: '#faf5ff' }}>{h}</th>)}</tr></thead>
              <tbody>{reds.map((r, i) => (
                <tr key={i} style={{ textAlign: 'center', ...mono }}>
                  <td style={{ border: '1px solid #e9d5ff', padding: 8 }}>q{i}</td>
                  <td style={{ border: '1px solid #e9d5ff', padding: 8 }}>{fmt(r.vec[0])}</td>
                  <td style={{ border: '1px solid #e9d5ff', padding: 8 }}>{fmt(r.vec[1])}</td>
                  <td style={{ border: '1px solid #e9d5ff', padding: 8 }}>{fmt(r.vec[2])}</td>
                  <td style={{ border: '1px solid #e9d5ff', padding: 8 }}>{fmt(r.purity)}</td>
                  <td style={{ border: '1px solid #e9d5ff', padding: 8 }}>{fmt(r.entropy)}</td>
                  <td style={{ border: '1px solid #e9d5ff', padding: 8 }}>({fmt(r.r00)}, {fmt(r.r11)})</td>
                </tr>))}</tbody>
            </table>
          </div>
          <p style={{ fontSize: 14 }}>Entropy 0 = pure/separate qubit. Entropy 1 = maximally entangled (each qubit in a Bell/GHZ state).</p>
        </section>

        <section style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(min(300px,100%),1fr))', gap: 28, marginTop: 18, maxWidth: 1240, marginLeft: 'auto', marginRight: 'auto', width: '100%' }}>
          <div style={card}>
            <h2>4️⃣ Gates</h2>
            <label>Qubit: </label>
            <select value={selected} onChange={e => setSelected(+e.target.value)} style={{ padding: 10, borderRadius: 10, fontSize: 16 }}>
              {bits.map((_, i) => <option key={i} value={i}>Qubit {i}</option>)}
            </select>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 14 }}>
              {Object.keys(GATES).map(g => <button key={g} style={primary} onClick={() => gate(g)}>{g}</button>)}
            </div>
            <div style={{ marginTop: 16 }}>
              <label>Rotation angle θ = <b>{angle}°</b></label>
              <input type="range" min={0} max={360} step={15} value={angle} onChange={e => setAngle(+e.target.value)} style={{ width: '100%' }} />
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                {['Rx', 'Ry', 'Rz'].map(g => <button key={g} style={btn} onClick={() => rot(g)}>{g}({angle}°)</button>)}
              </div>
            </div>
            {n >= 2 && <div style={{ marginTop: 18 }}>
              <b>2-Qubit gates:</b><br />
              <label>Control </label>
              <select value={control} onChange={e => setControl(+e.target.value)} style={{ padding: 8, borderRadius: 8 }}>{bits.map((_, i) => <option key={i} value={i}>q{i}</option>)}</select>
              <label> Target </label>
              <select value={target} onChange={e => setTarget(+e.target.value)} style={{ padding: 8, borderRadius: 8 }}>{bits.map((_, i) => <option key={i} value={i}>q{i}</option>)}</select>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 10 }}>
                {['CNOT', 'CZ', 'SWAP'].map(g => <button key={g} style={btn} onClick={() => two(g)}>{g}</button>)}
              </div>
            </div>}
          </div>

          <div style={card}>
            <h2>5️⃣ Measurement</h2>
            {probs.map((p, i) => (
              <div key={i} style={{ margin: '8px 0' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>|{basis(i, n)}⟩</span><b>{(p * 100).toFixed(1)}%</b></div>
                <div style={{ height: 16, background: '#ede9fe', borderRadius: 8 }}><div style={{ height: 16, width: `${p * 100}%`, background: 'linear-gradient(90deg,#7c3aed,#f97316)', borderRadius: 8, transition: 'width .5s' }} /></div>
              </div>))}
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 14 }}>
              <button style={primary} onClick={() => measure(1)}>Measure (collapse)</button>
              <button style={btn} onClick={() => measure(100)}>100 shots</button>
              <button style={btn} onClick={() => measure(1000)}>1000 shots</button>
            </div>
            {measured && <p style={{ fontSize: 20 }}>Result: <b>|{measured}⟩</b></p>}
            {totalShots > 0 && <div style={mono}>{Object.entries(shots).sort().map(([k, v]) => <div key={k}>|{k}⟩ × {v} ({(v / totalShots * 100).toFixed(1)}%)</div>)}</div>}
          </div>
        </section>

        <section style={{ ...card, marginTop: 18 }}>
          <h2>6️⃣ State Vector Table — Amplitudes, Phases, Interference</h2>
          <div style={{ overflowX: 'auto' }}>
            <table style={{ borderCollapse: 'collapse', width: '100%', fontSize: 14 }}>
              <thead><tr>{['Basis', 'Amplitude α', '|α|', 'Phase ∠α', 'P=|α|²', 'Signed Re(α) (interference)'].map(h => <th key={h} style={{ border: '1px solid #e9d5ff', padding: 8, background: '#faf5ff' }}>{h}</th>)}</tr></thead>
              <tbody>{state.map((a, i) => {
                const mag = Math.hypot(a.re, a.im), ph = mag > 1e-9 ? Math.atan2(a.im, a.re) * 180 / Math.PI : 0;
                return (
                  <tr key={i} style={{ textAlign: 'center', ...mono, opacity: mag < 0.0005 ? .45 : 1 }}>
                    <td style={{ border: '1px solid #e9d5ff', padding: 8 }}>|{basis(i, n)}⟩</td>
                    <td style={{ border: '1px solid #e9d5ff', padding: 8 }}>{fmtC(a)}</td>
                    <td style={{ border: '1px solid #e9d5ff', padding: 8 }}>{fmt(mag)}</td>
                    <td style={{ border: '1px solid #e9d5ff', padding: 8 }}>{fmt(ph, 0)}°</td>
                    <td style={{ border: '1px solid #e9d5ff', padding: 8 }}>{(probs[i] * 100).toFixed(1)}%</td>
                    <td style={{ border: '1px solid #e9d5ff', padding: 8, minWidth: 170 }}>
                      <div style={{ position: 'relative', height: 14, background: '#f5f3ff', borderRadius: 7 }}>
                        <div style={{ position: 'absolute', left: '50%', top: 0, width: 2, height: 14, background: '#a78bfa' }} />
                        <div style={{ position: 'absolute', top: 2, height: 10, borderRadius: 5, background: a.re >= 0 ? '#059669' : '#dc2626',
                          left: a.re >= 0 ? '50%' : `${50 + a.re * 50}%`, width: `${Math.abs(a.re) * 50}%`, transition: 'all .5s' }} />
                      </div>
                    </td>
                  </tr>); })}
              </tbody>
            </table>
          </div>
          <p style={{ fontSize: 14 }}>Green = positive amplitude, red = negative. Opposite signs cancel — this is <b>quantum interference</b>. In the density matrix ρ = |ψ⟩⟨ψ|, ρᵢⱼ = αᵢ·αⱼ* (the diagonal gives the probabilities above).</p>
        </section>
      </>}

      <section style={{ ...card, marginTop: 18 }}>
        <h2>🏆 Challenges ({xp} XP)</h2>
        <ul style={{ lineHeight: 2 }}>
          <li>{done.super ? '✅' : '⬜'} Create a superposition (H gate) — 10 XP</li>
          <li>{done.phase ? '✅' : '⬜'} Demonstrate negative amplitude / interference — 15 XP</li>
          <li>{done.bell ? '✅' : '⬜'} Bell state entanglement — 25 XP</li>
          <li>{done.ghz ? '✅' : '⬜'} GHZ 3-qubit entanglement — 40 XP</li>
        </ul>
        <h2>🔍 Internal Work Log</h2>
        <div style={{ background: '#faf5ff', borderRadius: 14, padding: 14 }}>
          {log.map((l, i) => <div key={i} style={{ padding: '4px 0', opacity: i ? .65 : 1 }}>{i === 0 ? '▶ ' : '• '}{l}</div>)}
        </div>
      </section>
    </main>
  );
}
export default QuantumLab;
