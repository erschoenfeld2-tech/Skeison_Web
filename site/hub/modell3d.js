// Hub: 3D-Modelle lesen (STL, 3MF), vereinfachte Vorschau-Geometrie bauen und drehbar zeigen (reines WebGL).
// Gespeichert und an andere ausgeliefert wird fuer die Drehansicht nur die Vorschau: auf ein grobes Raster gerundet,
// auf Einheitsgroesse gebracht (keine Masse in Millimetern). Die Originaldatei bleibt davon unberuehrt.
(function () {
  'use strict';
  var MAX_DREIECKE = 1500000, VORSCHAU_DREIECKE = 40000;
  var fehler = function (m) { var e = new Error(m); e.code = m; return e; };

  // ---------------------------------------------------------------- Lesen: je Dreieck 9 Zahlen, Z = oben (wie beim Drucken)
  function stl(ab) {
    var dv = new DataView(ab), n = ab.byteLength >= 84 ? dv.getUint32(80, true) : 0, i, k;
    if (n && 84 + n * 50 === ab.byteLength) {
      if (n > MAX_DREIECKE) throw fehler('zu_gross');
      var out = new Float32Array(n * 9);
      for (i = 0; i < n; i++) for (k = 0; k < 9; k++) out[i * 9 + k] = dv.getFloat32(84 + i * 50 + 12 + k * 4, true);
      return out;
    }
    var re = /vertex\s+(\S+)\s+(\S+)\s+(\S+)/g, text = new TextDecoder().decode(ab), m, v = [];
    while ((m = re.exec(text))) { v.push(+m[1], +m[2], +m[3]); if (v.length > MAX_DREIECKE * 9) throw fehler('zu_gross'); }
    return new Float32Array(v.slice(0, v.length - v.length % 9));
  }

  // 3MF ist ein ZIP mit XML: Inhaltsverzeichnis am Ende lesen, nur die *.model entpacken
  async function unzip(ab) {
    var dv = new DataView(ab), u8 = new Uint8Array(ab), e = -1, i;
    for (i = ab.byteLength - 22; i >= 0 && i > ab.byteLength - 66000; i--) if (dv.getUint32(i, true) === 0x06054b50) { e = i; break; }
    if (e < 0) throw fehler('kaputt');
    var n = dv.getUint16(e + 10, true), p = dv.getUint32(e + 16, true), out = {}, gesamt = 0;
    for (i = 0; i < n; i++) {
      var meth = dv.getUint16(p + 10, true), size = dv.getUint32(p + 20, true), roh = dv.getUint32(p + 24, true),
        nl = dv.getUint16(p + 28, true), xl = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true), lo = dv.getUint32(p + 42, true);
      var name = new TextDecoder().decode(u8.subarray(p + 46, p + 46 + nl));
      p += 46 + nl + xl + cl;
      if (!/\.model$/i.test(name)) continue;
      gesamt += roh; if (gesamt > 250e6) throw fehler('zu_gross');
      var start = lo + 30 + dv.getUint16(lo + 26, true) + dv.getUint16(lo + 28, true), daten = u8.subarray(start, start + size);
      if (meth === 8) daten = new Uint8Array(await new Response(new Blob([daten]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
      else if (meth !== 0) throw fehler('kaputt');
      out['/' + name.replace(/^\//, '')] = new TextDecoder().decode(daten);
    }
    return out;
  }
  var EINS = [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0];
  function matrix(s) { var a = (s || '').trim().split(/\s+/).map(Number); return a.length === 12 && a.every(isFinite) ? a : EINS; }
  // Reihenfolge wie 3MF: erst a, dann b
  function mal(a, b) {
    var r = [], i, j;
    for (i = 0; i < 4; i++) for (j = 0; j < 3; j++)
      r.push(a[i * 3] * b[j] + a[i * 3 + 1] * b[3 + j] + a[i * 3 + 2] * b[6 + j] + (i === 3 ? b[9 + j] : 0));
    return r;
  }
  async function dreimf(ab) {
    var files = await unzip(ab), docs = {}, out = [];
    var tags = function (el, name) { return el.getElementsByTagNameNS('*', name); };
    var doc = function (path) {
      if (!docs[path]) {
        if (!files[path]) throw fehler('kaputt');
        var d = new DOMParser().parseFromString(files[path], 'application/xml'), obj = {};
        Array.prototype.forEach.call(tags(d, 'object'), function (o) { obj[o.getAttribute('id')] = o; });
        docs[path] = { d: d, obj: obj };
      }
      return docs[path];
    };
    var pfad = function (el, sonst) {
      var a = Array.prototype.find.call(el.attributes, function (x) { return x.localName === 'path'; });
      return a ? '/' + a.value.replace(/^\//, '') : sonst;
    };
    function objekt(path, id, m, tiefe) {
      var o = doc(path).obj[id];
      if (!o || tiefe > 8) return;
      var mesh = tags(o, 'mesh')[0];
      if (mesh) {
        var vs = Array.prototype.map.call(tags(mesh, 'vertex'), function (v) {
          var x = +v.getAttribute('x'), y = +v.getAttribute('y'), z = +v.getAttribute('z');
          return [x * m[0] + y * m[3] + z * m[6] + m[9], x * m[1] + y * m[4] + z * m[7] + m[10], x * m[2] + y * m[5] + z * m[8] + m[11]];
        });
        Array.prototype.forEach.call(tags(mesh, 'triangle'), function (t) {
          var a = vs[+t.getAttribute('v1')], b = vs[+t.getAttribute('v2')], c = vs[+t.getAttribute('v3')];
          if (a && b && c) out.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
          if (out.length > MAX_DREIECKE * 9) throw fehler('zu_gross');
        });
      }
      Array.prototype.forEach.call(tags(o, 'component'), function (c) {
        objekt(pfad(c, path), c.getAttribute('objectid'), mal(matrix(c.getAttribute('transform')), m), tiefe + 1);
      });
    }
    var haupt = files['/3D/3dmodel.model'] ? '/3D/3dmodel.model' : Object.keys(files)[0];
    var items = tags(doc(haupt).d, 'item');
    Array.prototype.forEach.call(items, function (it) { objekt(pfad(it, haupt), it.getAttribute('objectid'), matrix(it.getAttribute('transform')), 0); });
    return new Float32Array(out);
  }

  // ---------------------------------------------------------------- Vorschau: Punkte auf ein Raster zusammenlegen
  function vereinfache(pos) {
    var mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity], i, k;
    for (i = 0; i < pos.length; i++) { k = i % 3; if (!isFinite(pos[i])) throw fehler('kaputt'); if (pos[i] < mn[k]) mn[k] = pos[i]; if (pos[i] > mx[k]) mx[k] = pos[i]; }
    var mitte = [0, 1, 2].map(function (j) { return (mn[j] + mx[j]) / 2; });
    var r = Math.hypot(mx[0] - mn[0], mx[1] - mn[1], mx[2] - mn[2]) / 2;
    if (!(r > 0)) throw fehler('leer');
    var stufen = [160, 128, 96, 72, 56, 40, 28, 20];
    for (var s = 0; s < stufen.length; s++) {
      var g = stufen[s] / 2, zelle = new Map(), summe = [], idx = [], da = new Set();
      for (i = 0; i < pos.length; i += 9) {
        var t = [];
        for (var v = 0; v < 3; v++) {
          var x = (pos[i + v * 3] - mitte[0]) / r, y = (pos[i + v * 3 + 1] - mitte[1]) / r, z = (pos[i + v * 3 + 2] - mitte[2]) / r;
          var key = Math.round(x * g) + ',' + Math.round(y * g) + ',' + Math.round(z * g), n = zelle.get(key);
          // Punkt = Rasterpunkt (nicht der Mittelwert): damit bleiben keine genauen Masse uebrig
          if (n === undefined) { n = summe.length; zelle.set(key, n); summe.push([Math.round(x * g) / g, Math.round(y * g) / g, Math.round(z * g) / g]); }
          t.push(n);
        }
        if (t[0] === t[1] || t[1] === t[2] || t[0] === t[2]) continue;
        var f = t.slice().sort().join(',');
        if (da.has(f)) continue;
        da.add(f); idx.push(t[0], t[1], t[2]);
      }
      if (idx.length / 3 <= VORSCHAU_DREIECKE || s === stufen.length - 1) {
        if (!idx.length) throw fehler('leer');
        var ab = new ArrayBuffer(12 + summe.length * 6 + (summe.length % 2 ? 2 : 0) + idx.length * 4), dv = new DataView(ab), o = 12;
        dv.setUint32(0, 0x31305648, true); dv.setUint32(4, summe.length, true); dv.setUint32(8, idx.length / 3, true);
        summe.forEach(function (p) { for (var j = 0; j < 3; j++, o += 2) dv.setInt16(o, Math.max(-32767, Math.min(32767, Math.round(p[j] * 32767))), true); });
        if (summe.length % 2) o += 2;
        idx.forEach(function (n) { dv.setUint32(o, n, true); o += 4; });
        return ab;
      }
    }
  }
  async function ausDatei(ab, typ) {
    var pos = typ === '3mf' ? await dreimf(ab) : stl(ab);
    if (!pos.length) throw fehler('leer');
    return vereinfache(pos);
  }

  // Vorschau lesen -> Ecken mit Flaechennormale (x, y, z je Punkt; Druck-Z wird Bild-Y)
  function ecken(ab) {
    var dv = new DataView(ab);
    if (ab.byteLength < 12 || dv.getUint32(0, true) !== 0x31305648) throw fehler('kaputt');
    var nv = dv.getUint32(4, true), nt = dv.getUint32(8, true), o = 12 + nv * 6 + (nv % 2 ? 2 : 0);
    if (nt > 200000 || o + nt * 12 !== ab.byteLength) throw fehler('kaputt');
    var d = new Float32Array(nt * 18), w = 0;
    for (var i = 0; i < nt; i++) {
      var p = [];
      for (var v = 0; v < 3; v++) {
        var n = dv.getUint32(o + i * 12 + v * 4, true);
        if (n >= nv) throw fehler('kaputt');
        var x = dv.getInt16(12 + n * 6, true) / 32767, y = dv.getInt16(14 + n * 6, true) / 32767, z = dv.getInt16(16 + n * 6, true) / 32767;
        p.push([x, z, -y]);
      }
      var a = [p[1][0] - p[0][0], p[1][1] - p[0][1], p[1][2] - p[0][2]], b = [p[2][0] - p[0][0], p[2][1] - p[0][1], p[2][2] - p[0][2]];
      var nx = a[1] * b[2] - a[2] * b[1], ny = a[2] * b[0] - a[0] * b[2], nz = a[0] * b[1] - a[1] * b[0], l = Math.hypot(nx, ny, nz) || 1;
      for (v = 0; v < 3; v++) { d[w++] = p[v][0]; d[w++] = p[v][1]; d[w++] = p[v][2]; d[w++] = nx / l; d[w++] = ny / l; d[w++] = nz / l; }
    }
    return d;
  }

  // ---------------------------------------------------------------- Zeigen: EIN WebGL-Bild fuer alle Karten
  // (Browser erlauben nur etwa 16 WebGL-Flaechen), jede Karte bekommt eine Kopie auf ihre eigene 2D-Flaeche.
  var gl, glc, U, A, ansichten = [], laeuft = false, zuletzt = 0, ruhig = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  function start() {
    if (gl !== undefined) return gl;
    glc = document.createElement('canvas');
    gl = glc.getContext('webgl', { antialias: true, alpha: true });
    if (!gl) return gl;
    var sh = function (t, s) { var o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); return o; };
    var pr = gl.createProgram();
    gl.attachShader(pr, sh(gl.VERTEX_SHADER, 'attribute vec3 p,n;uniform mat3 m;uniform float asp;varying vec3 vn;void main(){vec3 q=m*p;vn=m*n;float w=(4.0-q.z)/4.0;gl_Position=vec4(q.x*0.9/max(asp,1.0),q.y*0.9*min(asp,1.0),-q.z*0.3*w,w);}'));
    gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, 'precision mediump float;varying vec3 vn;void main(){vec3 n=normalize(vn);float d=abs(dot(n,normalize(vec3(-0.35,0.6,0.72))));gl_FragColor=vec4(vec3(1.0,0.8,0.02)*(0.34+0.68*d),1.0);}'));
    gl.bindAttribLocation(pr, 0, 'p'); gl.bindAttribLocation(pr, 1, 'n');
    gl.linkProgram(pr); gl.useProgram(pr); gl.enable(gl.DEPTH_TEST);
    U = gl.getUniformLocation(pr, 'm'); A = gl.getUniformLocation(pr, 'asp');
    glc.addEventListener('webglcontextlost', function (e) { e.preventDefault(); });
    return gl;
  }
  function male(a) {
    var c = a.canvas, dpr = Math.min(window.devicePixelRatio || 1, 2), w = Math.round(c.clientWidth * dpr), h = Math.round(c.clientHeight * dpr);
    if (!w || !h) return;
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    if (glc.width < w) glc.width = w;
    if (glc.height < h) glc.height = h;
    if (!a.buf) { a.buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, a.buf); gl.bufferData(gl.ARRAY_BUFFER, a.daten, gl.STATIC_DRAW); }
    else gl.bindBuffer(gl.ARRAY_BUFFER, a.buf);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 24, 12);
    var cy = Math.cos(a.yaw), sy = Math.sin(a.yaw), cp = Math.cos(a.pitch), sp = Math.sin(a.pitch);
    gl.viewport(0, 0, w, h); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.uniformMatrix3fv(U, false, [cy, sp * sy, -cp * sy, 0, cp, sp, sy, -sp * cy, cp * cy]);
    gl.uniform1f(A, w / h);
    gl.drawArrays(gl.TRIANGLES, 0, a.daten.length / 6);
    a.ctx.clearRect(0, 0, w, h);
    a.ctx.drawImage(glc, 0, glc.height - h, w, h, 0, 0, w, h);
    a.neu = false;
  }
  // Nur sichtbare Ansichten rechnen; sind keine zu sehen, steht die Schleife
  function schleife(t) {
    var dt = Math.min(50, t - zuletzt), weiter = false; zuletzt = t;
    ansichten.forEach(function (a) {
      if (!a.sichtbar || !a.canvas.isConnected) return;
      var dreht = !ruhig && !a.drag && t > a.pause;
      if (dreht) a.yaw += dt * 0.00045;
      if (dreht || a.neu) male(a);
      if (!ruhig && !a.drag) weiter = true;
    });
    laeuft = weiter && !document.hidden;
    if (laeuft) requestAnimationFrame(schleife);
  }
  function weck() { if (!laeuft) { laeuft = true; zuletzt = performance.now(); requestAnimationFrame(schleife); } }
  var io = typeof IntersectionObserver === 'function' && new IntersectionObserver(function (es) {
    es.forEach(function (e) { ansichten.forEach(function (a) { if (a.canvas === e.target) { a.sichtbar = e.isIntersecting; a.neu = true; } }); });
    weck();
  });
  if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', function () { if (!document.hidden) weck(); });
  window.addEventListener('resize', function () { ansichten.forEach(function (a) { a.neu = true; }); weck(); });
  }

  // Drehbare Ansicht auf einer vorhandenen Canvas; Start in der Frontansicht
  function zeige(canvas, vorschau) {
    if (!start()) return false;
    var a = { canvas: canvas, ctx: canvas.getContext('2d'), daten: ecken(vorschau), yaw: 0, pitch: 0.18, pause: performance.now() + 1500, sichtbar: !io, neu: true, drag: null };
    ansichten.push(a);
    var halt = function () { a.pause = performance.now() + 3000; a.neu = true; weck(); };
    var kipp = function (d) { a.pitch = Math.max(-1.45, Math.min(1.45, a.pitch + d)); };
    canvas.addEventListener('pointerdown', function (e) { if (e.button) return; a.drag = [e.clientX, e.clientY]; try { canvas.setPointerCapture(e.pointerId); } catch (x) {} });
    canvas.addEventListener('pointermove', function (e) {
      if (!a.drag) return;
      a.yaw += (e.clientX - a.drag[0]) * 0.01; kipp((e.clientY - a.drag[1]) * 0.01); a.drag = [e.clientX, e.clientY]; halt();
    });
    ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(function (n) { canvas.addEventListener(n, function () { if (a.drag) { a.drag = null; halt(); } }); });
    canvas.addEventListener('keydown', function (e) {
      var d = { ArrowLeft: [-0.15, 0], ArrowRight: [0.15, 0], ArrowUp: [0, -0.15], ArrowDown: [0, 0.15] }[e.key];
      if (!d) return;
      e.preventDefault(); a.yaw += d[0]; kipp(d[1]); halt();
    });
    canvas.dataset.bereit = '1';
    if (io) io.observe(canvas); else weck();
    return true;
  }
  // Vor dem Neuzeichnen der Seite alle Ansichten abraeumen
  function leeren() {
    ansichten.forEach(function (a) { if (io) io.unobserve(a.canvas); if (a.buf && gl) gl.deleteBuffer(a.buf); });
    ansichten = [];
  }

  var M = { ausDatei: ausDatei, zeige: zeige, leeren: leeren };
  if (typeof module !== 'undefined' && module.exports) module.exports = { vereinfache: vereinfache, stl: stl, ecken: ecken };
  else window.Modell3D = M;
})();
