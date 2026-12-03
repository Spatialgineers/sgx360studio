// Output-timeline math shared by the editor and the headless overlay renderer. Mirrors sgx360/render.py:build_sequence.
import { ClipPlan } from './plan.js';

// Title clips (intro / outro cards) have no video: a generated background held for `frames` frames, never stabilized.
const _titleAn = {};
export function titleAnalysis(cfg) {
  const n = Math.max(1, cfg.frames | 0), key = n;
  if (!_titleAn[key]) _titleAn[key] = { version: 1, title: true, source: { width: 2048, height: 1024, fps: 30, frames: n }, proxy: {},
    shots: [{ start: 0, end: n, up: [0, 1, 0] }], quat: Array.from({ length: n }, () => [0, 0, 0, 1]), tracks: [] };
  return _titleAn[key];
}
export const isTitleClip = (cfg) => cfg && cfg.kind === 'title';

export function buildTimeline(project, analyses) {
  const by = Object.fromEntries(project.clips.map((c) => [c.id, c]));
  const clips = [], trans = [];
  let pending = null;
  for (const item of project.timeline) {
    if (item.clip) {
      const cfg = by[item.clip];
      const an = isTitleClip(cfg) ? titleAnalysis(cfg) : analyses[cfg.id];
      const plan = new ClipPlan(an, isTitleClip(cfg) ? { ...cfg, in: 0, out: an.quat.length, stabilize: { enabled: false } } : cfg);
      // a source at another frame rate (a 59.94 clip in a 29.97 film): r source frames per timeline frame, so it plays at
      // real speed (before: one source frame per timeline frame = half speed, which is why 60 fps clips were converted to 30)
      const sf = an?.source?.fps || 0, tf = project.output?.fps || 30; let r = sf > 0 ? sf / tf : 1; if (Math.abs(r - 1) < 0.01) r = 1;
      const L = Math.max(1, Math.round((plan.fout - plan.fin) / r));
      let off = 0;
      if (clips.length) {
        const prev = clips[clips.length - 1];
        const n = pending ? pending.frames | 0 : 0;
        off = prev.off + prev.L - n;
        trans.push(pending);
      }
      const cl = { id: cfg.id, cfg, plan, an, L, off, r };
      if (r !== 1) cl.src = (k) => plan.fin + (k - cl.off) * r;
      clips.push(cl);
      pending = null;
    } else if (item.transition) {
      pending = item.transition;
    }
  }
  const total = clips.reduce((m, c) => Math.max(m, c.off + c.L), 0);
  return { clips, trans, total, fps: project.output.fps || 30 };
}

// the clip's source frame (possibly fractional) at timeline frame k
export const srcF = (c, k) => (c.src ? c.src(k) : c.plan.fin + (k - c.off));
export function activeAt(tl, k) {
  return tl.clips.filter((c) => c.off <= k && k < c.off + c.L);
}

// transition state at output frame k: {A, B, type, params, p} or null
export function transitionAt(tl, k) {
  for (let i = 1; i < tl.clips.length; i++) {
    const B = tl.clips[i], A = tl.clips[i - 1], tr = tl.trans[i - 1];
    const n = tr ? tr.frames | 0 : 0;
    if (n > 0 && k >= B.off && k < B.off + n) {
      return { A, B, type: tr.type || 'crossfade', params: tr.params || {}, p: (k - B.off + 1) / (n + 1) };
    }
  }
  return null;
}
