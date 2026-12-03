// Paquete para el agente "SGX 360 Studio Producer": the web project translated to the SGX360_Builder (Blender) model, so
// the agent (or a person) can rebuild the film in Blender with Cycles, real portals and 3D.
//   sgx360_producer.json  — machine-readable: clips (file, trim, hold), transitions, texts, intro/outro, audio, notes
//   PRODUCER_BRIEF.md     — the same for a human / the agent, with the ffmpeg trims and the steps to follow
//   build_sgx360_scene.py — fills an EMPTY scene with the Builder (clips, holds, timing, texts) and the stabilized camera
//   camera_sphere.py      — (data) per-frame camera rotation that reproduces the web stabilization inside the spheres
// Builder timing model used: video_start_mode = TRANS_START, overlap_alignment = -1 → clip i+1 starts `transition_frames`
// before clip i ends, exactly the web's overlap. The Builder has ONE transition length; different ones are listed.
export const PRODUCER_TYPE = 'sgx360-producer';

const r2 = (x) => Math.round(x * 100) / 100;
const mode = (a) => { const m = new Map(); for (const x of a) m.set(x, (m.get(x) || 0) + 1); let best = a[0], n = 0; for (const [k, v] of m) if (v > n) { n = v; best = k; } return best; };

// inputs: {project, tl, mediaOf, sceneName, brand, cameraQuats: [[w,x,y,z]...] (sphere track, Blender basis), notes}
export function producerPackage(o) {
  const { project: P, tl } = o; const F = tl.fps; const B = o.brand || {};
  const clips = tl.clips.map((c, i) => {
    const m = o.mediaOf(c.cfg) || {}; const title = !!m.title; const sfps = c.an?.source?.fps || F;
    const file = title ? null : (m.name || c.cfg.analysis || c.id);
    const stem = file ? String(file).replace(/\.[^.]+$/, '') : null;
    const fin = c.plan?.fin ?? (c.cfg.in ?? 0);
    return { index: i + 1, id: c.id, kind: c.cfg.slot ? 'slot' : title ? 'title' : 'video', name: o.sceneName(c), file, trimmed_file: stem && fin > 0 ? `${stem}_${c.id}_sgx.mp4` : null,
      source: title ? null : { fps: r2(sfps), frames: c.an?.source?.frames ?? c.an?.quat?.length ?? null, width: c.an?.source?.width ?? null, height: c.an?.source?.height ?? null },
      in_frame: fin, in_s: r2(fin / sfps), web_offset: c.off, length: c.L, hold_frames: c.L,
      stabilize: title ? null : { enabled: c.cfg.stabilize?.enabled !== false && !c.plan?.identity, horizon: c.cfg.stabilize?.horizon ?? 0 },
      aim_keys: (c.cfg.aim?.keys || []).length, hold: c.cfg.hold || 'continue', background: title ? (c.cfg.background || {}) : undefined };
  });
  const trans = tl.trans.map((t, i) => (t ? { from: i + 1, to: i + 2, type: t.type, frames: t.frames | 0, params: t.params || {} } : { from: i + 1, to: i + 2, type: 'cut', frames: 0, params: {} }));
  const video = clips.filter((c) => c.kind === 'video');
  // Builder frames start at 1 and a clip's last frame is start + hold - 1: one extra frame per clip (except the last)
  // keeps every Builder start at exactly web offset + 1
  video.forEach((c, i) => { c.hold_frames = c.length + (i < video.length - 1 ? 1 : 0); });
  const tf = trans.length ? Math.max(1, mode(trans.map((t) => t.frames)) || 1) : 30;
  const texts = (P.layers || []).filter((L) => (L.type === 'text' || L.type === 'text3d') && L.enabled !== false).map((L) => {
    const s = L.start ?? 0; const c = tl.clips.find((x) => s >= x.off && s < x.off + x.L);
    return { id: L.id, type: L.type, text: L.props?.text || '', start: s, end: L.end ?? tl.total, clip: c?.id || null, offset_in_clip: c ? s - c.off : null, lon: r2(L.anchor?.lon_deg ?? 0), lat: r2(L.anchor?.lat_deg ?? 0), anchor: L.anchor?.mode || 'screen', size_deg: L.size_deg ?? null, owner: L.owner || null, color: L.props?.color || null };
  });
  // Builder: one text per clip (its first own text); everything else is listed for the agent
  const perClip = {}; for (const t of texts) if (t.clip && !t.owner && !perClip[t.clip]) perClip[t.clip] = t;
  const extras = texts.filter((t) => !t.clip || t.owner || perClip[t.clip] !== t);
  const audio = (P.layers || []).filter((L) => L.type === 'audio' && L.enabled !== false).map((L) => ({ file: String(L.props?.path || '').split(/[\\/]/).pop(), start: L.start ?? 0, end: L.end ?? tl.total, volume: L.props?.volume ?? 1, offset_s: L.props?.offset_s ?? 0, loop: !!L.props?.loop, fade_in: L.fade_in ?? 0, fade_out: L.fade_out ?? 0 }));
  const other = {}; for (const L of P.layers || []) if (!['text', 'text3d', 'audio'].includes(L.type)) other[L.type] = (other[L.type] || 0) + 1;
  const out = P.output || {};
  const pkg = {
    type: PRODUCER_TYPE, version: 1, made: new Date().toISOString(), made_with: 'SGX360 Studio', project: P.name || '', client: P.kit ? { name: P.kit.name, colors: P.kit.colors || {}, font: P.kit.font || null } : { name: 'Spatialgineers', colors: B.colors || {} },
    output: { width: out.width || 3840, height: out.height || 1920, fps: F, frames: tl.total, seconds: r2(tl.total / F) },
    builder: { addon: 'SGX360_Builder 2.9.0', video_start_mode: 'TRANS_START', overlap_alignment: -1, transition_frames: tf, frame_offset: 1, text_on_frames: null, note: 'Builder frame = web frame + 1. Hold = web clip length + 1 (the last clip: its length).' },
    clips, transitions: trans, texts: { builder: Object.values(perClip).map((t) => ({ clip: t.clip, text: t.text, offset: t.offset_in_clip })), all: texts, extras: extras.map((t) => t.id) },
    intro: clips.find((c) => c.id === 'intro') ? { exists: true, owned_layers: (P.layers || []).filter((l) => l.owner === 'intro').length } : null,
    outro: clips.find((c) => c.id === 'outro') ? { exists: true, owned_layers: (P.layers || []).filter((l) => l.owner === 'outro').length } : null,
    audio, other_layers: other, nadir: P.nadir?.on ? { size_deg: P.nadir.size_deg, logo: P.nadir.logo } : null,
    notes: o.notes || [], camera: { track: 'sphere', frames: o.cameraQuats?.length || 0, file: 'camera_sphere.json' },
  };
  const bt = Object.values(perClip).map((t) => (t.end - t.start)); if (bt.length) pkg.builder.text_on_frames = Math.max(1, Math.min(...bt) - 30);   // Builder: one in/on/out for every text (15 + on + 15)
  const mixed = new Set(trans.filter((t) => t.frames).map((t) => t.frames)).size > 1;
  const brief = briefMd(pkg, { mixed, video });
  return { json: pkg, brief, script: buildScript(pkg) };
}

function briefMd(p, { mixed, video }) {
  const L = []; const fr = (k) => `${k} fr (${(k / p.output.fps).toFixed(2)} s)`;
  L.push(`# Paquete Producer · ${p.project || 'Proyecto'}`, '', `Hecho con SGX360 Studio el ${p.made.slice(0, 10)}. Cliente: **${p.client.name}**.`, '',
    `Salida: ${p.output.width}×${p.output.height} @ ${p.output.fps} fps · ${fr(p.output.frames)}.`, '',
    '## Cómo usarlo (agente SGX 360 Studio Producer)', '',
    '1. Carga el skill `sgx360-studio-producer` y guarda en la base de contexto (`proyectos/`) un resumen de este paquete.',
    '2. Pon los videos originales en `videos/` junto a este archivo. Si un clip empieza recortado (columna *Entra en*), corre su comando `ffmpeg` de abajo: el Builder siempre reproduce desde el frame 1.',
    '3. En un `.blend` **vacío** con los add-ons habilitados: `blender -b vacio.blend --python build_sgx360_scene.py` (define `SGX_SAVE=ruta.blend` para guardar el resultado). Si la escena ya tiene clips, el script no toca nada.',
    '4. Verifica con `compute_schedule` que cada clip empieza donde dice *Web* + 1 y haz un test render de las transiciones (§4.9 del skill).',
    '5. Intro y outro: créalas con SGX360_Titles (`sgxt.goto`, `sgxt.build`) usando los textos de este brief.', '');
  L.push('## Clips', '', '| # | Clip | Archivo | Entra en | Hold (Builder) | Web | Estabilización |', '|---|---|---|---|---|---|---|');
  for (const c of p.clips) L.push(`| ${c.index} | ${c.name} | ${c.kind === 'video' ? '`' + c.file + '`' : c.kind === 'title' ? 'título (intro/outro/espacio)' : 'espacio vacío de plantilla'} | ${c.kind === 'video' ? fr(c.in_frame) : '—'} | ${c.hold_frames} fr | f ${c.web_offset} | ${c.stabilize ? (c.stabilize.enabled ? `sí · horizonte ${c.stabilize.horizon}` : 'no') : '—'} |`);
  L.push('', '## Transiciones', '', `Builder: **transition_frames = ${p.builder.transition_frames}**, video_start_mode = TRANS_START, overlap_alignment = −1.`, '');
  for (const t of p.transitions) L.push(`- ${t.from} → ${t.to}: ${t.type} · ${t.frames} fr${t.frames && t.frames !== p.builder.transition_frames ? ' ⚠ distinto al del Builder' : ''}`);
  if (mixed) L.push('', '> Las transiciones de la web no duran todas lo mismo y el Builder usa una sola duración: los clips después de una transición distinta se corren unos frames. Si importa, ajusta el `hold_frames` del clip anterior en la diferencia.');
  const trims = video.filter((c) => c.in_frame > 0);
  if (trims.length) { L.push('', '## Recortes (ffmpeg)', '', '```bash'); for (const c of trims) L.push(`ffmpeg -ss ${c.in_s} -i "videos/${c.file}" -frames:v ${c.hold_frames + 2} -c:v libx264 -crf 12 -preset slow -pix_fmt yuv420p -c:a copy "videos/${c.trimmed_file}"`); L.push('```', '', 'El script usa el archivo recortado (`<nombre>_<clip>_sgx.mp4`) si existe; si no, el original.'); }
  L.push('', '## Textos', '');
  if (!p.texts.all.length) L.push('Sin textos.');
  for (const t of p.texts.all) L.push(`- ${t.type === 'text3d' ? 'Texto 3D' : 'Texto'} «${t.text.replace(/\n/g, ' / ')}» · f ${t.start}–${t.end}${t.clip ? ` · clip ${t.clip} +${t.offset_in_clip} fr` : ''} · ${t.lon}° / ${t.lat}°${t.owner ? ` · de la ${t.owner}` : ''}${p.texts.extras.includes(t.id) ? ' · **a mano**' : ' · lo pone el script'}`);
  L.push('', '## Cámara y estabilización', '', `\`camera_sphere.json\` trae ${p.camera.frames} rotaciones (una por frame de la web, base Blender, w x y z). El script las aplica a la cámara de la escena: dentro de cada esfera la cámara gira con el temblor del video original, así el render sale estabilizado y orientado igual que la web. Es solo rotación (la posición es del Builder). Desactívalo con \`SGX_STABILIZE=0\`.`, '',
    'Durante cada transición la web ya mira al clip siguiente; en el Builder la cámara sigue en la esfera anterior hasta llegar. Revisa esos frames en el test render.');
  if (p.audio.length) { L.push('', '## Audio (se mezcla en post)', ''); for (const a of p.audio) L.push(`- \`${a.file}\` · f ${a.start}–${a.end} · volumen ${a.volume}${a.loop ? ' · en loop' : ''}${a.offset_s ? ` · desde ${a.offset_s} s` : ''}`); }
  const other = Object.entries(p.other_layers); if (other.length) { L.push('', '## Otras capas de la web', '', 'No tienen equivalente directo en el Builder; recréalas en Blender o compón el export web encima:', ''); for (const [k, n] of other) L.push(`- ${k}: ${n}`); }
  if (p.nadir) L.push('', `Parche de nadir activo en la web (${p.nadir.size_deg}°, logo \`${p.nadir.logo}\`).`);
  if (p.notes.length) { L.push('', '## Pendientes del cliente', ''); for (const n of p.notes) L.push(`- [ ] f ${n.k} (${(n.k / p.output.fps).toFixed(1)} s) · ${n.author || 'cliente'}: ${n.text.replace(/\n/g, ' ')} _(mirando ${Math.round(n.lon)}°, ${Math.round(n.lat)}°)_`); }
  L.push('');
  return L.join('\n');
}

function buildScript(p) {
  return `# SGX360 Studio -> Blender · SGX360_Builder 2.9 · "${(p.project || 'proyecto').replace(/"/g, "'")}" (${p.made.slice(0, 10)})
# Fills an EMPTY scene: clips, holds, timing, one text per clip, and the stabilized camera rotation.
#   blender -b vacio.blend --python build_sgx360_scene.py
# Env: SGX_VIDEOS=<folder> (default ./videos)  SGX_SAVE=<file.blend>  SGX_APPEND=1 (allow a scene with clips)
#      SGX_STABILIZE=0 (no camera rotation)  SGX_DRY=1 (set up the list, no rebuild)
import bpy, json, os, sys, addon_utils

HERE = os.path.dirname(os.path.abspath(__file__))
PKG = json.load(open(os.path.join(HERE, "sgx360_producer.json"), encoding="utf-8"))
VIDEOS = os.environ.get("SGX_VIDEOS") or os.path.join(HERE, "videos")
env = lambda k, d="": os.environ.get(k, d)

for mod in ("SGX360_Builder", "SGX360_Titles"):
    try:
        addon_utils.enable(mod, default_set=False)
    except Exception as e:
        print("[sgx] add-on no disponible:", mod, e)
B = sys.modules.get("SGX360_Builder")
if B is None:
    raise SystemExit("[sgx] SGX360_Builder no esta instalado: instala el add-on y vuelve a correr.")

sc = bpy.context.scene
s = sc.portal_system
if len(s.clips) and env("SGX_APPEND") != "1":
    print("[sgx] La escena ya tiene %d clips: no toco nada (usa un .blend vacio o SGX_APPEND=1)." % len(s.clips))
    raise SystemExit(0)

out = PKG["output"]; fps = float(out["fps"])
sc.render.fps = int(round(fps)); sc.render.fps_base = sc.render.fps / fps
sc.render.resolution_x, sc.render.resolution_y = int(out["width"]), int(out["height"]); sc.render.resolution_percentage = 100
b = PKG["builder"]
s.transition_frames = int(b["transition_frames"]); s.overlap_alignment = float(b["overlap_alignment"]); s.video_start_mode = b["video_start_mode"]
if b.get("text_on_frames"):
    s.text_on_frames = int(b["text_on_frames"])

def find_video(c):
    for name in (c.get("trimmed_file"), c.get("file")):
        if name and os.path.isfile(os.path.join(VIDEOS, name)):
            return os.path.join(VIDEOS, name), name == c.get("trimmed_file")
    return None, False

texts = {t["clip"]: t for t in PKG["texts"]["builder"]}
missing, made = [], []
for c in PKG["clips"]:
    if c["kind"] != "video":
        print("[sgx] %s (%s): lo hace SGX360_Titles o se salta" % (c["name"], c["kind"]))
        continue
    path, trimmed = find_video(c)
    if not path:
        missing.append(c["file"])
    elif c["in_frame"] and not trimmed:
        print("[sgx] OJO %s entra en el frame %d: recortalo con el ffmpeg del brief" % (c["file"], c["in_frame"]))
    item = s.clips.add()
    item.clip_uid = B.new_uid() if hasattr(B, "new_uid") else ""
    item.name = c["name"][:60]
    item.hold_frames = max(1, int(c["hold_frames"]))
    if path:
        item.filepath = path
    t = texts.get(c["id"])
    item.text_enabled = bool(t)
    if t:
        item.text_offset = int(t["offset"] or 0)
    made.append((item, c, t))
B.ensure_clip_uids(s)
print("[sgx] %d clips en la lista" % len(made))
if missing:
    print("[sgx] FALTAN videos en %s: %s" % (VIDEOS, ", ".join(missing)))

if env("SGX_DRY") != "1":
    removed = B.planned_removals(sc, s) if hasattr(B, "planned_removals") else []
    if removed:
        raise SystemExit("[sgx] rebuild ALL borraria: %s. Paro." % removed)
    bpy.ops.portal.rebuild_system('EXEC_DEFAULT', scope='ALL')
    for item, c, t in made:
        if t:
            ob = B.get_text_object(item)
            if ob is not None:
                ob.data.body = t["text"]
            if item.text_offset != int(t["offset"] or 0):
                print("[sgx] el Builder movio el texto de %s: +%d -> +%d (ventana del clip)" % (item.name, int(t["offset"] or 0), item.text_offset))
    for o in sc.objects:
        if o.type == 'MESH' and not o.get("sgx360_owner") and o.name.startswith("Cube") and o.matrix_world.translation.length < 1 and max(o.dimensions) < 10:
            print("[sgx] OJO: '%s' esta en el centro y tapa la camara 360 (el cubo del archivo nuevo). Ocultalo o borralo antes de renderizar." % o.name)
    sched, starts = B.compute_schedule(s)
    print("[sgx] clip | inicio Builder | web+1 | hold")
    for (item, c, t), st in zip(made, starts):
        print("[sgx] %-24s %6d %6d %6d%s" % (item.name[:24], st, c["web_offset"] + 1, item.hold_frames, "" if st == c["web_offset"] + 1 else "  <- distinto"))
    sc.frame_start = 1
    sc.frame_end = max(sc.frame_end, starts[-1] + made[-1][0].hold_frames - 1 if made else 1)

    if env("SGX_STABILIZE", "1") != "0" and PKG["camera"]["frames"]:
        Q = json.load(open(os.path.join(HERE, PKG["camera"]["file"])))["quats"]
        cam = sc.camera
        if cam is None:
            print("[sgx] no hay camara en la escena: corre portal.set_camera_360 y luego este paso")
        else:
            cam.rotation_mode = 'QUATERNION'
            for i, q in enumerate(Q):
                cam.rotation_quaternion = q
                cam.keyframe_insert(data_path="rotation_quaternion", frame=i + 1)
            print("[sgx] camara %s: %d rotaciones (estabilizacion de la web)" % (cam.name, len(Q)))

if env("SGX_SAVE"):
    bpy.ops.wm.save_as_mainfile(filepath=bpy.path.abspath(env("SGX_SAVE")))
    print("[sgx] guardado en", env("SGX_SAVE"))
print("[sgx] listo")
`;
}
