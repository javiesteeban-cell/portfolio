// Test Node puro (sin dependencias) de la pestaña Gráficas de app/index.html:
// snapshots enriquecidos (cashflow por activo y totales por grupo), la función
// pura snapSeries, el snapshot automático mensual y el render con un stub de
// Chart.js que cuenta instancias y destrucciones.
// Mismo arnés que tests/inmo.test.mjs: el <script> inline se ejecuta en un vm
// con un stub mínimo de DOM.
// Ejecutar: node tests/graficas.test.mjs

import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const HTML = path.join(__dirname, '..', 'app', 'index.html');

/* ============================================================
   ARNÉS
   ============================================================ */
function extraerJS(htmlPath) {
  const html = fs.readFileSync(htmlPath, 'utf8');
  const m = html.match(/<script>\n([\s\S]*?)\n<\/script>/);
  if (!m) throw new Error('No se encontró el <script> inline en ' + htmlPath);
  return m[1];
}

function makeEl(id) {
  return {
    id,
    value: '',
    textContent: '',
    innerHTML: '',
    className: '',
    checked: false,
    disabled: false,
    style: { setProperty() {}, removeProperty() {}, getPropertyValue() { return ''; } },
    dataset: {},
    files: [],
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
    addEventListener() {},
    removeEventListener() {},
    appendChild() {},
    removeChild() {},
    remove() {},
    focus() {},
    blur() {},
    click() {},
    select() {},
    setAttribute() {},
    getAttribute() { return null; },
    insertAdjacentHTML() {},
    scrollIntoView() {},
    closest() { return null; },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    getContext() { return {}; },
  };
}

function makeStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: (k) => { map.delete(k); },
    clear: () => map.clear(),
  };
}

// Stub de Chart.js: registra cada instancia creada y sus destroy().
const charts = [];
function resetCharts() { charts.length = 0; }

function crearContexto() {
  const els = new Map();
  const document = {
    getElementById(id) {
      if (!els.has(id)) els.set(id, makeEl(id));
      return els.get(id);
    },
    createElement(tag) { return makeEl(tag); },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    addEventListener() {},
    removeEventListener() {},
    body: makeEl('body'),
  };

  const sandbox = {
    console,
    document,
    location: { origin: 'http://localhost', protocol: 'http:', href: 'http://localhost/' },
    localStorage: makeStorage(),
    sessionStorage: makeStorage(),
    setTimeout, clearTimeout, setInterval, clearInterval,
    requestAnimationFrame: (cb) => setTimeout(cb, 0),
    cancelAnimationFrame: (h) => clearTimeout(h),
    TextEncoder,
    fetch: async () => ({ ok: false, status: 0, json: async () => null }),
    crypto: { subtle: { digest: async () => new ArrayBuffer(32) } },
    Chart: function Chart(canvas, cfg) {
      const inst = {
        canvas, cfg, destroyed: 0,
        destroy() { this.destroyed++; },
        update() {},
      };
      charts.push(inst);
      return inst;
    },
    Blob: function Blob() {},
    FileReader: function FileReader() {},
    URL: { createObjectURL: () => '', revokeObjectURL: () => {} },
    navigator: { userAgent: 'node' },
    alert() {},
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  sandbox._els = els;
  vm.createContext(sandbox);
  vm.runInContext(extraerJS(HTML), sandbox, { filename: 'app/index.html#script' });
  return sandbox;
}

const ctx = crearContexto();

/* ============================================================
   UTILIDADES DE TEST
   ============================================================ */
let asserts = 0;
const tests = [];
function test(name, fn) { tests.push({ name, fn }); }
function fail(msg) { throw new Error(msg); }
function eq(actual, expected, msg) {
  asserts++;
  if (actual !== expected) fail(msg + ': esperado ' + JSON.stringify(expected) + ', obtenido ' + JSON.stringify(actual));
}
function ok(cond, msg) {
  asserts++;
  if (!cond) fail(msg);
}
function near(actual, expected, msg, tol) {
  asserts++;
  const t = tol === undefined ? 0.01 : tol;
  if (!isFinite(actual)) fail(msg + ': valor no finito (' + actual + ')');
  if (Math.abs(actual - expected) > t + 1e-9) fail(msg + ': esperado ' + expected + ', obtenido ' + actual);
}
function incluye(hay, needle, msg) {
  asserts++;
  if (String(hay).indexOf(needle) < 0) fail(msg + ': no se encontró ' + JSON.stringify(needle));
}
function noIncluye(hay, needle, msg) {
  asserts++;
  if (String(hay).indexOf(needle) >= 0) fail(msg + ': no debería contener ' + JSON.stringify(needle));
}

function el(id) { return ctx.document.getElementById(id); }

const ANIO = new Date().getFullYear();
const PID = 5;

let saves = 0;
const originales = {};
function stubEfectos() {
  ['trySave', 'toast', 'flash'].forEach((fn) => { if (!originales[fn]) originales[fn] = ctx[fn]; });
  saves = 0;
  ctx.trySave = function () { saves++; ctx.invalidateCalcProp(); };
  ctx.toast = function () {};
  ctx.flash = function () {};
}
function restaurarTrySave() { if (originales.trySave) ctx.trySave = originales.trySave; }

function login() { ctx.sessionStorage.setItem('pf_v8_session', 'a'.repeat(64)); }
function logout() { ctx.sessionStorage.removeItem('pf_v8_session'); }

function propAlquiler() {
  return {
    id: PID, uso: 'alquiler', nombre: 'Piso Vallecas',
    valor: 160000, precioCompra: 140000, pctEntrada: 20, entrada: 28000, gastos: 15400,
    reforma: 0, comisionInmo: 0, alquiler: 850, ibi: 350, seguro: 180, comunidad: 720, otrosGastos: 0,
    tin: 2.8, plazoAnios: 25, cuotaNum: 24, modoHipoteca: 'auto',
    fechaPrimeraCuota: (ANIO - 2) + '-03-01', cuotasPagadas: 0, amortiTable: null,
    tipoAlquiler: 'vivienda', fechaContrato: '2022-03-01', reduccionPct: null,
    valorCatastral: 90000, pctSuelo: 40, pctImputacion: 2, vacio: {}, facturas: [],
  };
}

function resetEstado() {
  ctx.S = {
    inversiones: [
      { id: 101, nombre: 'Fondo global', tipo: 'fondo', valor: 20000, tir: 6 },
      { id: 102, nombre: 'P2P Mintos', tipo: 'p2p', valor: 5000, tir: 9 },
    ],
    propiedades: [propAlquiler()],
    snaps: [],
    liquido: [{ id: 103, nombre: 'Ahorro', tipo: 'ahorro', saldo: 10000, tae: 2 }],
    config: { baseIRPF: 30000, cfInmoModo: 'anio', autoSnap: true },
    objetivo: { partidas: [] },
    _savedAt: 0,
  };
  ctx._grafSel = {
    pat: { total: true, inversiones: true, inmobiliario: true, liquidez: true },
    cf: { total: true, inversiones: true, inmobiliario: true, liquidez: true },
  };
  ctx._grafPer = { pat: 'todo', cf: 'todo' };
  ctx._grafModo = { pat: 'lineas', cf: 'lineas' };
  ctx._grafOpen = { pat: false, cf: false };
  ctx.mainChart = null; ctx.cfChart = null; ctx.donutChart2 = null; ctx.activoChart = null;
  ctx.invalidateCalcProp();
  resetCharts();
}

// 12 snapshots mensuales sintéticos (día 15) con valores crecientes.
function snapsMensuales(n, ahora) {
  const base = new Date(ahora);
  const out = [];
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(base.getFullYear(), base.getMonth() - i, 15, 12, 0, 0);
    const k = n - i;
    const inv = 20000 + k * 900;
    const prop = 40000 + k * 500;
    const liq = 10000 + k * 120;
    out.push({
      fecha: d.toLocaleDateString('es-ES'),
      ts: d.getTime(),
      totalPat: inv + prop + liq,
      totalInv: inv, totalProp: prop, totalLiq: liq,
      cfReal: 300 + k * 7, cfPot: 420 + k * 9,
      auto: i % 2 === 0,
      activos: [
        { id: 101, nombre: 'Fondo global', tipo: 'fondo', valor: inv * 0.7, cf: 0, cfPot: 60 + k },
        { id: 102, nombre: 'P2P Mintos', tipo: 'p2p', valor: inv * 0.3, cf: 30 + k, cfPot: 30 + k },
        { id: 'prop_5', nombre: 'Piso Vallecas', tipo: 'inmo', valor: prop, cf: 250 + k * 5, cfPot: 250 + k * 5 },
        { id: 'liq_103', nombre: 'Ahorro', tipo: 'ahorro', valor: liq, cf: 14 + k, cfPot: 14 + k },
      ],
    });
  }
  return out;
}

/* ============================================================
   1. SNAPSHOTS ENRIQUECIDOS
   ============================================================ */
test('saveSnap guarda cf y cfPot por activo y los totales por grupo', () => {
  stubEfectos();
  resetEstado();
  login();
  ctx.saveSnap();
  eq(ctx.S.snaps.length, 1, 'se guarda un snapshot');
  const s = ctx.S.snaps[0];

  const cEq = ctx.calcProp(ctx.S.propiedades[0]);
  near(s.totalInv, 25000, 'totalInv');
  near(s.totalProp, cEq.equityProp, 'totalProp usa el equity del inmueble');
  near(s.totalLiq, 10000, 'totalLiq');
  near(s.totalPat, 25000 + cEq.equityProp + 10000, 'totalPat suma los tres grupos');
  eq(s.auto, false, 'el snapshot manual no se marca como automático');
  eq(s.activos.length, 4, 'un activo por posición de la cartera');

  const fondo = s.activos.find((a) => a.id === 101);
  const p2p = s.activos.find((a) => a.id === 102);
  const piso = s.activos.find((a) => a.id === 'prop_5');
  const liq = s.activos.find((a) => a.id === 'liq_103');
  near(fondo.cf, 0, 'un fondo de acumulación no reparte cashflow real');
  ok(fondo.cfPot > 0, 'el fondo sí tiene cashflow potencial');
  near(p2p.cf, ctx.cfNetP2P(5000, 9), 'cf del P2P');
  near(p2p.cfPot, ctx.cfNetP2P(5000, 9), 'cfPot del P2P');
  near(piso.cf, cEq.cfNetoMensual, 'cf del inmueble en alquiler');
  near(liq.cf, ctx.cfNetAhorro(10000, 2), 'cf de la cuenta de ahorro');

  const sumaCF = s.activos.reduce((t, a) => t + a.cf, 0);
  near(s.cfReal, sumaCF, 'cfReal del snapshot coincide con la suma por activo');
  ok(saves >= 1, 'saveSnap persiste');
});

test('la vivienda habitual se guarda con cashflow 0 pero suma al patrimonio', () => {
  stubEfectos();
  resetEstado();
  login();
  ctx.S.propiedades.push({
    id: 6, uso: 'habitual', nombre: 'Casa familiar',
    valor: 250000, precioCompra: 230000, pctEntrada: 20, entrada: 46000, gastos: 25000,
    reforma: 0, comisionInmo: 0, alquiler: 0, ibi: 500, seguro: 300, comunidad: 900, otrosGastos: 0,
    tin: 3, plazoAnios: 30, cuotaNum: 40, modoHipoteca: 'auto',
    fechaPrimeraCuota: '', cuotasPagadas: 0, amortiTable: null, facturas: [],
    tipoAlquiler: 'vivienda', fechaContrato: '', reduccionPct: null,
    valorCatastral: null, pctSuelo: null, pctImputacion: 2, vacio: {},
  });
  ctx.invalidateCalcProp();
  ctx.saveSnap();
  const s = ctx.S.snaps[0];
  const hab = s.activos.find((a) => a.id === 'prop_6');
  eq(hab.cf, 0, 'la habitual no aporta cashflow');
  ok(hab.valor > 0, 'la habitual aporta equity al patrimonio');
});

/* ============================================================
   2. snapSeries
   ============================================================ */
test('snapSeries deriva los grupos de snapshots antiguos sin totales', () => {
  const t1 = new Date(2026, 0, 15, 12).getTime();
  const t2 = new Date(2026, 1, 15, 12).getTime();
  const viejos = [
    {
      fecha: '15/1/2026', ts: t1, totalPat: 1000, cfReal: 10, cfPot: 20,
      activos: [
        { id: 101, nombre: 'Fondo', tipo: 'fondo', valor: 600 },
        { id: 'prop_5', nombre: 'Piso', tipo: 'inmo', valor: 300 },
        { id: 'liq_103', nombre: 'Ahorro', tipo: 'ahorro', valor: 100 },
      ],
    },
    {
      fecha: '15/2/2026', ts: t2, totalPat: 1200, cfReal: 12, cfPot: 24,
      activos: [
        { id: 101, nombre: 'Fondo renombrado', tipo: 'fondo', valor: 700 },
        { id: 'prop_5', nombre: 'Piso', tipo: 'inmo', valor: 350 },
        { id: 'liq_103', nombre: 'Ahorro', tipo: 'ahorro', valor: 150 },
      ],
    },
  ];
  const ser = ctx.snapSeries(viejos, { vivos: ['101', 'liq_103'] });
  eq(ser.puntos.length, 2, 'dos puntos');
  eq(ser.puntos[0].label, 'ene 26', 'etiqueta mmm aa en español');
  eq(ser.puntos[1].label, 'feb 26', 'etiqueta del segundo punto');
  eq(ser.valor.inversiones.data[0], 600, 'inversiones derivadas de los activos');
  eq(ser.valor.inmobiliario.data[0], 300, 'inmobiliario derivado de los activos');
  eq(ser.valor.liquidez.data[0], 100, 'liquidez derivada de los activos');
  eq(ser.valor.total.data[1], 1200, 'el total usa totalPat');
  eq(ser.valor['a:101'].data[1], 700, 'serie de valor por activo');

  // Sin cf guardado: hueco (null), nunca 0.
  eq(ser.cf['a:101'].data[0], null, 'sin cf por activo el punto queda vacío');
  eq(ser.cf.inversiones.data[0], null, 'sin cf por activo el grupo queda vacío');
  eq(ser.cf.total.data[0], 10, 'el cashflow total real sale de cfReal');
  eq(ser.cf.totalPot.data[0], 20, 'el cashflow total potencial sale de cfPot');

  // Nombre = último visto; marca de eliminado según el estado actual.
  const fondo = ser.activos.find((a) => a.id === '101');
  const piso = ser.activos.find((a) => a.id === 'prop_5');
  eq(fondo.nombre, 'Fondo renombrado', 'nombre del último snapshot');
  eq(fondo.eliminado, false, 'el fondo sigue en la cartera');
  eq(piso.eliminado, true, 'el inmueble ya no existe en el estado actual');
  incluye(piso.label, '(eliminado)', 'la etiqueta avisa de que el activo ya no existe');
  eq(ser.valor['a:prop_5'].label, 'Piso (eliminado)', 'la serie hereda la etiqueta');
  eq(fondo.grupo, 'inversiones', 'grupo del fondo');
  eq(piso.grupo, 'inmobiliario', 'grupo del inmueble');
  eq(ser.activos.find((a) => a.id === 'liq_103').grupo, 'liquidez', 'grupo de la cuenta');
});

test('snapSeries usa los totales por grupo cuando el snapshot los trae', () => {
  const snap = {
    fecha: '15/3/2026', ts: new Date(2026, 2, 15, 12).getTime(),
    totalPat: 9999, totalInv: 5000, totalProp: 3000, totalLiq: 1000,
    cfReal: 100, cfPot: 150,
    activos: [{ id: 101, nombre: 'Fondo', tipo: 'fondo', valor: 1, cf: 7, cfPot: 9 }],
  };
  const ser = ctx.snapSeries([snap], {});
  eq(ser.valor.inversiones.data[0], 5000, 'inversiones desde totalInv');
  eq(ser.valor.inmobiliario.data[0], 3000, 'inmobiliario desde totalProp');
  eq(ser.valor.liquidez.data[0], 1000, 'liquidez desde totalLiq');
  eq(ser.valor.total.data[0], 9999, 'total desde totalPat');
  eq(ser.cf.inversiones.data[0], 7, 'el cashflow por grupo se suma de los activos');
  eq(ser.activos[0].eliminado, false, 'sin lista de activos vivos no se marca nada');
});

test('snapSeries deja huecos en los activos que aún no existían', () => {
  const t1 = new Date(2026, 0, 15, 12).getTime();
  const t2 = new Date(2026, 1, 15, 12).getTime();
  const ser = ctx.snapSeries([
    { fecha: '15/1/2026', ts: t1, totalPat: 100, totalInv: 100, totalProp: 0, totalLiq: 0, cfReal: 1, cfPot: 1,
      activos: [{ id: 101, nombre: 'Fondo', tipo: 'fondo', valor: 100, cf: 1, cfPot: 1 }] },
    { fecha: '15/2/2026', ts: t2, totalPat: 300, totalInv: 300, totalProp: 0, totalLiq: 0, cfReal: 3, cfPot: 3,
      activos: [
        { id: 101, nombre: 'Fondo', tipo: 'fondo', valor: 100, cf: 1, cfPot: 1 },
        { id: 102, nombre: 'Crypto', tipo: 'crypto', valor: 200, cf: 2, cfPot: 2 },
      ] },
  ], { vivos: ['101', '102'] });
  eq(ser.valor['a:102'].data[0], null, 'el activo nuevo no tiene dato en el primer punto');
  eq(ser.valor['a:102'].data[1], 200, 'y sí en el segundo');
});

test('snapSeries filtra por periodo y ordena por ts', () => {
  const ahora = new Date(2026, 11, 10, 12).getTime();
  const snaps = snapsMensuales(12, ahora);
  const desordenados = [snaps[5], snaps[0], snaps[11], ...snaps.slice(1, 5), ...snaps.slice(6, 11)];
  eq(ctx.snapSeries(desordenados, { periodo: 'todo', ahora }).puntos.length, 12, 'todo = 12 puntos');
  eq(ctx.snapSeries(snaps, { periodo: '3m', ahora }).puntos.length, 4, '3M = septiembre a diciembre');
  eq(ctx.snapSeries(snaps, { periodo: '6m', ahora }).puntos.length, 7, '6M = junio a diciembre');
  eq(ctx.snapSeries(snaps, { periodo: '1a', ahora }).puntos.length, 12, '1A = los doce meses');
  const ser = ctx.snapSeries(desordenados, { periodo: 'todo', ahora });
  for (let i = 1; i < ser.puntos.length; i++) {
    ok(ser.puntos[i].ts > ser.puntos[i - 1].ts, 'puntos ordenados cronológicamente');
  }
  eq(ctx.snapSeries([], { periodo: 'todo', ahora }).puntos.length, 0, 'sin snapshots no hay puntos');
  eq(ctx.snapSeries(null, {}).puntos.length, 0, 'entrada inválida no rompe');
});

/* ============================================================
   3. SNAPSHOT AUTOMÁTICO MENSUAL
   ============================================================ */
test('autoSnapCheck crea un único snapshot por mes natural', () => {
  stubEfectos();
  resetEstado();
  login();
  eq(ctx.autoSnapCheck(), true, 'sin snapshots del mes se crea uno');
  eq(ctx.S.snaps.length, 1, 'un snapshot');
  eq(ctx.S.snaps[0].auto, true, 'queda marcado como automático');
  ok(ctx.S.snaps[0].activos.every((a) => typeof a.cf === 'number'), 'el automático también guarda cf');
  eq(ctx.autoSnapCheck(), false, 'el segundo intento del mismo mes no crea nada');
  eq(ctx.S.snaps.length, 1, 'sigue habiendo un snapshot');

  // Un snapshot de un mes anterior no cuenta como el del mes en curso.
  const d = new Date();
  ctx.S.snaps = [{ fecha: '15/1/2020', ts: new Date(2020, 0, 15).getTime(), totalPat: 1, cfReal: 0, cfPot: 0, activos: [] }];
  eq(ctx.autoSnapCheck(), true, 'con snapshots antiguos se crea el del mes en curso');
  eq(ctx.S.snaps.length, 2, 'se añade sin borrar el histórico');
  eq(ctx.mesClave(ctx.S.snaps[1].ts), d.getFullYear() + '-' + (d.getMonth() + 1), 'clave del mes en curso');
});

test('autoSnapCheck respeta autoSnap=false, la sesión y la carga en curso', () => {
  stubEfectos();
  resetEstado();
  login();
  ctx.S.config.autoSnap = false;
  eq(ctx.autoSnapCheck(), false, 'desactivado no crea snapshots');
  eq(ctx.S.snaps.length, 0, 'sin snapshots');

  ctx.S.config.autoSnap = true;
  logout();
  eq(ctx.autoSnapCheck(), false, 'sin sesión no crea snapshots');
  login();

  ctx.isLoading = true;
  eq(ctx.autoSnapCheck(), false, 'durante la carga no crea snapshots');
  ctx.isLoading = false;

  ctx.S.inversiones = []; ctx.S.propiedades = []; ctx.S.liquido = [];
  ctx.invalidateCalcProp();
  eq(ctx.autoSnapCheck(), false, 'sin activos no hay nada que fotografiar');
});

test('trySave dispara el snapshot automático del mes', () => {
  stubEfectos();
  resetEstado();
  login();
  restaurarTrySave();
  ctx.trySave();
  ctx.clearTimeout(ctx.saveTimer);
  stubEfectos();
  eq(ctx.S.snaps.length, 1, 'guardar cambios crea el punto del mes si falta');
  eq(ctx.S.snaps[0].auto, true, 'marcado como automático');
  ctx.trySave();
  eq(ctx.S.snaps.length, 1, 'los guardados siguientes no duplican el punto');
});

/* ============================================================
   4. CONFIGURACIÓN
   ============================================================ */
test('sanitizeConfig conserva autoSnap con default activado', () => {
  eq(ctx.sanitizeConfig(null).autoSnap, true, 'sin config el default es true');
  eq(ctx.sanitizeConfig({}).autoSnap, true, 'config vacía mantiene el default');
  eq(ctx.sanitizeConfig({ autoSnap: false }).autoSnap, false, 'false se conserva');
  eq(ctx.sanitizeConfig({ autoSnap: 'no' }).autoSnap, false, 'el valor del select se interpreta');
  eq(ctx.sanitizeConfig({ autoSnap: true, baseIRPF: '30000' }).baseIRPF, 30000, 'el resto de la config sigue saneada');
  ctx.mergeState({ config: { autoSnap: false, baseIRPF: 1000 } });
  eq(ctx.S.config.autoSnap, false, 'mergeState conserva autoSnap');
});

test('loadConfigForm y saveConfig gestionan el select de snapshot automático', () => {
  stubEfectos();
  resetEstado();
  ctx.S.config.autoSnap = false;
  ctx.loadConfigForm();
  eq(el('cfg-autoSnap').value, 'no', 'el formulario refleja el ajuste guardado');
  el('cfg-autoSnap').value = 'si';
  el('cfg-baseIRPF').value = '30000';
  ctx.saveConfig();
  eq(ctx.S.config.autoSnap, true, 'saveConfig guarda el ajuste');
  ok(saves >= 1, 'saveConfig persiste');
});

/* ============================================================
   5. RENDER
   ============================================================ */
test('renderGraficas no lanza sin snapshots y ofrece guardar uno', () => {
  stubEfectos();
  resetEstado();
  login();
  ctx.renderGraficas();
  eq(el('gr-pat-val').textContent, '—', 'KPI de patrimonio vacío');
  eq(el('gr-cf-val').textContent, '—', 'KPI de cashflow vacío');
  incluye(el('gr-pat-empty').innerHTML, 'Guardar snapshot ahora', 'botón para guardar el primer snapshot');
  incluye(el('gr-cf-empty').innerHTML, 'Guardar snapshot ahora', 'botón también en el cashflow');
  eq(el('gr-pat-sel').innerHTML, '', 'sin series que elegir');
  ok(ctx.mainChart === null, 'no se crea el chart de patrimonio');
  ok(ctx.cfChart === null, 'no se crea el chart de cashflow');
  ok(ctx.donutChart2 !== null, 'el donut sí se pinta con la cartera actual');
  ok(ctx.activoChart !== null, 'las barras de cashflow también');
});

test('renderGraficas con un solo snapshot sigue en estado vacío', () => {
  stubEfectos();
  resetEstado();
  login();
  ctx.S.snaps = snapsMensuales(1, Date.now());
  ctx.renderGraficas();
  incluye(el('gr-pat-empty').innerHTML, 'dos snapshots', 'explica que hace falta un segundo punto');
  eq(el('gr-pat-sub').textContent, '1 snapshot guardado', 'subtítulo con el recuento');
  ok(ctx.mainChart === null, 'sin evolución no hay chart');
});

test('renderGraficas con 12 snapshots pinta series, KPI y chips', () => {
  stubEfectos();
  resetEstado();
  login();
  const ahora = Date.now();
  ctx.S.snaps = snapsMensuales(12, ahora);
  resetCharts();
  ctx.renderGraficas();

  ok(ctx.mainChart !== null, 'chart de patrimonio creado');
  ok(ctx.cfChart !== null, 'chart de cashflow creado');
  eq(charts.length, 4, 'cuatro gráficas: patrimonio, cashflow, donut y barras');

  const cfg = ctx.mainChart.cfg;
  eq(cfg.type, 'line', 'la evolución es de líneas');
  eq(cfg.data.labels.length, 12, 'doce etiquetas');
  eq(cfg.data.datasets.length, 4, 'total y tres grupos por defecto');
  eq(cfg.data.datasets[0].tension, 0.35, 'curvas suaves');
  eq(cfg.data.datasets[0].pointRadius, 0, 'sin puntos en reposo');
  eq(cfg.data.datasets[0].pointHoverRadius, 4, 'punto al pasar por encima');
  eq(cfg.data.datasets[0].spanGaps, false, 'los huecos no se interpolan');
  eq(typeof cfg.data.datasets[0].backgroundColor, 'function', 'relleno degradado por serie');
  eq(cfg.options.interaction.mode, 'index', 'tooltip por índice');
  eq(cfg.options.scales.x.grid.display, false, 'sin rejilla vertical');
  eq(cfg.options.scales.y.grid.drawTicks, false, 'rejilla horizontal sin marcas');
  ok(Array.isArray(cfg.plugins) && cfg.plugins.length >= 1, 'plugin inline de crosshair');
  eq(cfg.options.plugins.legend.display, false, 'la leyenda son los chips, no la de Chart.js');
  incluye(cfg.options.scales.y.ticks.callback(12000), 'k €', 'eje Y compacto');
  incluye(cfg.options.scales.y.ticks.callback(1200000), 'M €', 'eje Y compacto en millones');

  // KPI: patrimonio creciente → chip verde con variación.
  const ser = ctx.snapSeries(ctx.S.snaps, { periodo: 'todo' });
  const ult = ser.valor.total.data[11];
  eq(el('gr-pat-val').textContent, ctx.eur(ult), 'KPI con el valor actual del total');
  eq(el('gr-pat-delta').className, 'chip g', 'variación positiva en verde');
  incluye(el('gr-pat-delta').textContent, '+', 'la variación lleva signo');
  incluye(el('gr-pat-sub').textContent, '12 snapshots', 'subtítulo con el periodo');

  // Chips de selección accesibles, con el grupo plegable de activos.
  const chips = el('gr-pat-sel').innerHTML;
  incluye(chips, 'aria-pressed="true"', 'chips con estado');
  incluye(chips, 'role="button"', 'chips accesibles');
  incluye(chips, 'Inmobiliario', 'chip de grupo');
  incluye(chips, 'Por activo (4)', 'grupo plegable con los cuatro activos');
  incluye(chips, 'Piso Vallecas', 'chip por activo');
  noIncluye(chips, 'gr-chips-act open', 'el grupo de activos arranca plegado');

  // Cashflow: total real, total potencial, grupos y activos.
  const cfgCF = ctx.cfChart.cfg;
  const labelsCF = cfgCF.data.datasets.map((d) => d.label);
  incluye(labelsCF.join('|'), 'Total real', 'serie de cashflow real');
  incluye(el('gr-cf-sel').innerHTML, 'Total potencial', 'chip del cashflow potencial');
});

test('renderGrafEvo destruye la instancia previa antes de recrear', () => {
  stubEfectos();
  resetEstado();
  login();
  ctx.S.snaps = snapsMensuales(12, Date.now());
  resetCharts();
  ctx.renderGrafEvo('pat');
  const primera = ctx.mainChart;
  ctx.renderGrafEvo('pat');
  eq(primera.destroyed, 1, 'la gráfica anterior se destruye');
  ok(ctx.mainChart !== primera, 'se crea una instancia nueva');
  ctx.renderDonut2();
  ctx.renderDonut2();
  ok(charts.filter((c) => c.destroyed > 0).length >= 2, 'donut también se destruye antes de recrear');
});

test('seleccionar un activo individual cambia la serie pintada', () => {
  stubEfectos();
  resetEstado();
  login();
  ctx.S.snaps = snapsMensuales(12, Date.now());
  ctx.renderGrafEvo('pat');
  const disp = ctx._grafDisp.pat;
  const idxPiso = disp.findIndex((s) => s.key === 'a:prop_5');
  ok(idxPiso >= 0, 'el inmueble aparece como serie disponible');

  // Añade el inmueble y quita los cuatro por defecto: nunca queda vacío.
  ctx.toggleGrafSerie('pat', idxPiso);
  ['total', 'inversiones', 'inmobiliario', 'liquidez'].forEach((k) => {
    const i = disp.findIndex((s) => s.key === k);
    if (i >= 0) ctx.toggleGrafSerie('pat', i);
  });
  eq(ctx._grafSel.pat['a:prop_5'], true, 'el activo queda seleccionado');
  eq(ctx.mainChart.cfg.data.datasets.length, 1, 'solo se pinta una serie');
  eq(ctx.mainChart.cfg.data.datasets[0].label, 'Piso Vallecas', 'la del activo elegido');
  eq(el('gr-pat-val').textContent, ctx.eur(ctx.S.snaps[11].activos[2].valor), 'el KPI sigue a la serie elegida');

  // Si se deselecciona todo, vuelve a entrar la primera serie disponible.
  ctx.toggleGrafSerie('pat', idxPiso);
  eq(ctx.mainChart.cfg.data.datasets.length, 1, 'nunca se queda sin series');
  eq(ctx.mainChart.cfg.data.datasets[0].label, 'Total', 'cae en el Total');
});

test('el modo apilado quita los totales y apila los ejes', () => {
  stubEfectos();
  resetEstado();
  login();
  ctx.S.snaps = snapsMensuales(12, Date.now());
  ctx.setGrafModo('pat', 'apilado');
  const cfg = ctx.mainChart.cfg;
  eq(cfg.options.scales.y.stacked, true, 'eje Y apilado');
  eq(cfg.data.datasets.length, 3, 'solo los tres grupos');
  noIncluye(cfg.data.datasets.map((d) => d.label).join('|'), 'Total', 'el total no se apila');
  ctx.setGrafModo('pat', 'lineas');
  eq(ctx.mainChart.cfg.options.scales.y.stacked, false, 'vuelve a líneas');
  eq(ctx.mainChart.cfg.data.datasets.length, 4, 'y recupera el total');
});

test('el selector de periodo recorta los puntos pintados', () => {
  stubEfectos();
  resetEstado();
  login();
  ctx.S.snaps = snapsMensuales(12, Date.now());
  ctx.setGrafPeriodo('pat', '3m');
  eq(ctx.mainChart.cfg.data.labels.length, 4, '3M deja cuatro puntos');
  ctx.setGrafPeriodo('pat', 'todo');
  eq(ctx.mainChart.cfg.data.labels.length, 12, 'Todo recupera los doce');
});

test('toggleGrafActivos abre el grupo plegable de activos', () => {
  stubEfectos();
  resetEstado();
  login();
  ctx.S.snaps = snapsMensuales(12, Date.now());
  ctx.renderGrafEvo('pat');
  ctx.toggleGrafActivos('pat');
  eq(ctx._grafOpen.pat, true, 'estado abierto');
  incluye(el('gr-pat-sel').innerHTML, 'gr-chips-act open', 'el bloque de activos se despliega');
  incluye(el('gr-pat-sel').innerHTML, 'aria-expanded="true"', 'el botón refleja el estado');
});

test('donut y barras pintan colores por tipo y leyenda con porcentajes', () => {
  stubEfectos();
  resetEstado();
  login();
  resetCharts();
  ctx.renderDonut2();
  ctx.renderActivoChart();
  const donut = charts[0].cfg;
  eq(donut.type, 'doughnut', 'donut');
  eq(donut.options.cutout, '68%', 'agujero amplio');
  ok(donut.options.plugins.grafDonutCentro.total > 0, 'total para el texto central');
  incluye(el('donut-leg').innerHTML, '%', 'leyenda con porcentajes');
  incluye(el('donut-leg').innerHTML, 'gr-leg-i', 'leyenda como chips');

  const barras = charts[1].cfg;
  eq(barras.type, 'bar', 'barras');
  eq(barras.options.indexAxis, 'y', 'barras horizontales');
  ok(barras.data.labels.length >= 2, 'una barra por activo con cashflow');
  const vals = barras.data.datasets[0].data;
  for (let i = 1; i < vals.length; i++) ok(vals[i] <= vals[i - 1], 'barras ordenadas de mayor a menor');
});

test('activos eliminados siguen en las gráficas marcados como tales', () => {
  stubEfectos();
  resetEstado();
  login();
  ctx.S.snaps = snapsMensuales(12, Date.now());
  ctx.S.inversiones = ctx.S.inversiones.filter((i) => i.id !== 102);
  ctx.invalidateCalcProp();
  ctx.renderGrafEvo('pat');
  incluye(el('gr-pat-sel').innerHTML, 'P2P Mintos (eliminado)', 'el activo vendido se marca');
  const disp = ctx._grafDisp.pat;
  ok(disp.some((s) => s.key === 'a:102' && s.eliminado), 'la serie queda marcada como eliminada');
});

/* ============================================================
   EJECUCIÓN
   ============================================================ */
let passed = 0, failed = 0;
for (const t of tests) {
  const antes = asserts;
  try {
    t.fn();
    passed++;
    console.log('  OK    ' + t.name + '  (' + (asserts - antes) + ' asserts)');
  } catch (err) {
    failed++;
    console.log('  FALLO ' + t.name);
    console.log('        ' + (err && err.message ? err.message : err));
  }
}

Object.keys(originales).forEach((k) => { ctx[k] = originales[k]; });

console.log('');
console.log('Resumen: ' + passed + ' OK, ' + failed + ' FALLO (total ' + tests.length + ' tests, ' + asserts + ' aserciones)');
if (failed > 0) process.exit(1);
