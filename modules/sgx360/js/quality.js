// render quality shared by the export modules: '' (preview / standard) | 'final' (slow, finest detail)
export const RQ = { final: false };
export function setRenderQuality(q) { RQ.final = q === 'final'; }
