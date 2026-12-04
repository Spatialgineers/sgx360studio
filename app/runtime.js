// SGX Studio · runtime de los módulos.
// Va como PRIMER script de cada módulo (lo inyecta scripts/build.mjs). Le da al módulo la misma interfaz que tiene en
// claude.ai, window.claude.use('db' | 'user' | 'assets' | 'sample' | 'downloads'), servida por el shell del Studio
// (window.parent.SGX) sobre Firebase. El código del módulo no cambia.
(function () {
  var script = document.currentScript;
  var mod = (script && script.getAttribute('data-module')) || 'module';
  var host = null;
  try { host = window.parent !== window ? window.parent.SGX : null; } catch (e) { host = null; }
  if (!host) {                       // abierto suelto: se abre dentro del Studio para tener sesión, Claude y Bunny
    location.replace('/?m=' + encodeURIComponent(mod));
    return;
  }
  window.claude = { use: function (cap) { return host.use(mod, cap, window); } };
  var pr = null; try { pr = host.project ? host.project() : null; } catch (e) { pr = null; }
  window.__SGX_HUB__ = { module: mod, version: host.version, project: pr };   // el proyecto abierto: {id, name, client}
})();
