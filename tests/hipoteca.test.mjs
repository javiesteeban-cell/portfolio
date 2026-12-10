// Test Node puro (sin dependencias): el saldo pendiente de la hipoteca avanza mes a mes
// y el equity de cada inmueble (y el patrimonio total) crece con la amortización.
// Mismo arnés vm que tests/inmo.test.mjs, con un Date controlable para simular el paso del tiempo.
// Ejecutar: node tests/hipoteca.test.mjs

import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const HTML = path.join(__dirname, '..', 'app', 'index.html');

function extraerJS(htmlPath) {
  const html = fs.readFileSync(htmlPath, 'utf8');
  const m = html.match(/<script>\n([\s\S]*?)\n<\/script>/);
  if (!m) throw new Error('No se encontró el <script> inline');
  return m[1];
}
function makeEl(id) {
  return {
    id, value: '', textContent: '', innerHTML: '', outerHTML: '', className: '', checked: false, disabled: false,
    style: { setProperty() {}, removeProperty() {}, getPropertyValue() { return ''; } }, dataset: {}, files: [],
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
    addEventListener() {}, removeEventListener() {}, appendChild() {}, removeChild() {}, remove() {},
    focus() {}, blur() {}, click() {}, select() {}, setAttribute() {}, getAttribute() { return null; },
    insertAdjacentHTML() {}, scrollIntoView() {}, closest() { return null; },
    querySelector() { return null; }, querySelectorAll() { return []; }, getContext() { return {}; },
  };
}
function makeStorage() {
  const map = new Map();
  return { getItem: (k) => (map.has(k) ? map.get(k) : null), setItem: (k, v) => { map.set(k, String(v)); }, removeItem: (k) => { map.delete(k); }, clear: () => map.clear() };
}

// Reloj controlable: new Date() sin argumentos y Date.now() devuelven "ahora" simulado.
let fakeNow = null;
const RealDate = Date;
class FakeDate extends RealDate {
  constructor(...a) { if (a.length === 0 && fakeNow !== null) super(fakeNow); else super(...a); }
  static now() { return fakeNow !== null ? fakeNow : RealDate.now(); }
}
function setNow(iso) { fakeNow = new RealDate(iso + 'T12:00:00').getTime(); }

function crearContexto() {
  const els = new Map();
  const document = {
    getElementById(id) { if (!els.has(id)) els.set(id, makeEl(id)); return els.get(id); },
    createElement(tag) { return makeEl(tag); },
    querySelector() { return null; }, querySelectorAll() { return []; },
    addEventListener() {}, removeEventListener() {}, body: makeEl('body'),
  };
  const sandbox = {
    console, document, Date: FakeDate,
    location: { origin: 'http://localhost', protocol: 'http:', href: 'http://localhost/' },
    localStorage: makeStorage(), sessionStorage: makeStorage(),
    setTimeout, clearTimeout, setInterval, clearInterval,
    requestAnimationFrame: (cb) => setTimeout(cb, 0), cancelAnimationFrame: (h) => clearTimeout(h),
    TextEncoder, fetch: async () => ({ ok: false, status: 0, json: async () => null }),
    crypto: { subtle: { digest: async () => new ArrayBuffer(32) } },
    Chart: function Chart() { return { destroy() {}, update() {} }; },
    Blob: function Blob() {}, FileReader: function FileReader() {},
    URL: { createObjectURL: () => '', revokeObjectURL: () => {} },
    navigator: { userAgent: 'node' }, alert() {},
  };
  sandbox.window = sandbox; sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(extraerJS(HTML), sandbox, { filename: 'app/index.html#script' });
  return sandbox;
}
const ctx = crearContexto();

let asserts = 0; const tests = [];
function test(name, fn) { tests.push({ name, fn }); }
function fail(msg) { throw new Error(msg); }
function eq(a, b, msg) { asserts++; if (a !== b) fail(msg + ': esperado ' + JSON.stringify(b) + ', obtenido ' + JSON.stringify(a)); }
function ok(c, msg) { asserts++; if (!c) fail(msg); }
function near(a, b, msg, tol = 0.01) { asserts++; if (Math.abs(a - b) > tol) fail(msg + ': esperado ' + b + ', obtenido ' + a); }

function pad(n) { return (n < 10 ? '0' : '') + n; }
function tablaBanco(nFilas, saldoInicial, amorti, interes, desde) {
  // formato "banco": fecha dd/mm/yyyy, base (saldo antes de pagar), amorti, interes, cuota, saldo (después)
  const filas = []; let saldo = saldoInicial;
  const d0 = new RealDate(desde + 'T00:00:00');
  for (let i = 0; i < nFilas; i++) {
    const d = new RealDate(d0.getFullYear(), d0.getMonth() + i, d0.getDate());
    filas.push({ n: i + 1, fecha: pad(d.getDate()) + '/' + pad(d.getMonth() + 1) + '/' + d.getFullYear(),
      base: saldo, amorti, interes, cuota: amorti + interes, saldo: saldo - amorti });
    saldo -= amorti;
  }
  return filas;
}
function tablaSimple(nFilas, saldoInicial, amorti, interes) {
  const filas = []; let saldo = saldoInicial;
  for (let i = 0; i < nFilas; i++) { saldo -= amorti; filas.push({ n: i + 1, cuota: amorti + interes, interes, amorti, saldo }); }
  return filas;
}
function propBase(extra) {
  return Object.assign({
    id: 1, uso: 'alquiler', nombre: 'Piso test', valor: 200000, entrada: 40000, gastos: 22000, comisionInmo: 0, reforma: 0,
    alquiler: 900, ibi: 400, seguro: 200, comunidad: 600, otrosGastos: 0, precioCompra: 200000, pctEntrada: 20,
    tin: 3, plazoAnios: 25, cuotaNum: 1, modoHipoteca: 'auto', fechaPrimeraCuota: '', cuotasPagadas: 0, amortiTable: null,
    facturas: [], tipoAlquiler: 'vivienda', fechaContrato: '', reduccionPct: null, valorCatastral: null, pctSuelo: null, pctImputacion: 2, vacio: {},
  }, extra || {});
}
function estado(props) {
  ctx.S = { inversiones: [], propiedades: props, snaps: [], liquido: [], objetivo: { partidas: [] },
    config: { baseIRPF: 30000, cfInmoModo: 'anio', autoSnap: false }, _savedAt: 0 };
  ctx.invalidateCalcProp();
}

test('Tabla del banco con fechas: la cuota actual sigue al calendario y el saldo baja cada mes', () => {
  const p = propBase({ modoHipoteca: 'tabla', fechaPrimeraCuota: '2026-01-05', amortiTable: tablaBanco(36, 160000, 500, 300, '2026-01-05') });
  estado([p]);
  setNow('2026-03-15'); ctx.invalidateCalcProp();
  let c = ctx.calcProp(p);
  eq(c.cuotaActualInfo.n, 3, 'marzo 2026 es la cuota 3');
  near(c.saldoPendiente, 159000, 'saldo = base de la cuota 3 (dos cuotas ya amortizadas)');
  near(c.equityProp, 200000 - 159000, 'equity = valor − saldo');
  const patMarzo = ctx.calcResumenTotales();
  setNow('2026-04-15'); ctx.invalidateCalcProp();
  c = ctx.calcProp(p);
  eq(c.cuotaActualInfo.n, 4, 'abril es la cuota 4');
  near(c.saldoPendiente, 158500, 'un mes después el saldo baja la amortización mensual');
  const patAbril = ctx.calcResumenTotales();
  near(patAbril.totalProp - patMarzo.totalProp, 500, 'el equity del inmueble sube 500 € al mes');
  // Un año después
  setNow('2027-03-15'); ctx.invalidateCalcProp();
  c = ctx.calcProp(p);
  eq(c.cuotaActualInfo.n, 15, 'marzo 2027 es la cuota 15');
  near(c.equityProp, 200000 - 153000, 'tras 14 cuotas amortizadas el equity ha subido 7.000 €');
});

test('Tabla simple sin fechas: avanza por la fecha de la primera cuota', () => {
  const p = propBase({ modoHipoteca: 'tabla', fechaPrimeraCuota: '2025-06-01', amortiTable: tablaSimple(120, 160000, 500, 300) });
  estado([p]);
  setNow('2026-01-10'); ctx.invalidateCalcProp();
  const a = ctx.calcProp(p);
  eq(a.cuotaActualInfo.n, 8, 'enero 2026 es la cuota 8');
  setNow('2026-02-10'); ctx.invalidateCalcProp();
  const b = ctx.calcProp(p);
  eq(b.cuotaActualInfo.n, 9, 'febrero es la cuota 9');
  near(a.saldoPendiente - b.saldoPendiente, 500, 'el saldo baja 500 € de un mes al siguiente');
  ok(b.equityProp > a.equityProp, 'el equity crece');
});

test('Cuadro francés con fecha de primera cuota: la cuota actual avanza sola cada mes', () => {
  const p = propBase({ modoHipoteca: 'auto', fechaPrimeraCuota: '2025-01-01', cuotaNum: 1 });
  estado([p]);
  setNow('2026-03-20'); ctx.invalidateCalcProp();
  const a = ctx.calcProp(p);
  ok(a.cuotaActualInfo && a.cuotaActualInfo.n === 15, 'marzo 2026 es la cuota 15 (obtenido ' + JSON.stringify(a.cuotaActualInfo) + ')');
  eq(a.cuotaActualInfo.total, 300, '25 años son 300 cuotas');
  setNow('2026-04-20'); ctx.invalidateCalcProp();
  const b = ctx.calcProp(p);
  eq(b.cuotaActualInfo.n, 16, 'abril es la cuota 16');
  ok(b.saldoPendiente < a.saldoPendiente, 'el saldo pendiente baja');
  near(a.saldoPendiente - b.saldoPendiente, b.amortiMensual, 'baja exactamente la amortización de la cuota 16', 0.5);
  ok(b.equityProp > a.equityProp, 'el equity sube');
  // Coherencia con el motor de intereses por ejercicio (misma fuente)
  const hip = ctx.interesesYCuotaAnio(p, 2026);
  eq(hip.fuente, 'frances', 'intereses del año por cuadro francés');
});

test('Cuadro francés sin fecha: el saldo no avanza y la interfaz lo avisa', () => {
  const p = propBase({ modoHipoteca: 'auto', fechaPrimeraCuota: '', cuotaNum: 24 });
  estado([p]);
  setNow('2026-03-20'); ctx.invalidateCalcProp();
  const a = ctx.calcProp(p);
  setNow('2026-09-20'); ctx.invalidateCalcProp();
  const b = ctx.calcProp(p);
  near(a.saldoPendiente, b.saldoPendiente, 'sin fecha, el saldo se queda fijo en la cuota 24');
  eq(a.cuotaActualInfo, null, 'sin información de cuota actual');
  const html = ctx.propHipotecaHTML(p, b);
  ok(html.indexOf('Avance mensual automático') >= 0 && html.indexOf('chip am">No') >= 0, 'la subpestaña Hipoteca avisa de que no avanza');
  ok(html.indexOf('fecha de la primera cuota') >= 0, 'el aviso explica cómo arreglarlo');
});

test('La subpestaña Hipoteca confirma el avance automático cuando hay fecha', () => {
  const p = propBase({ modoHipoteca: 'tabla', fechaPrimeraCuota: '2026-01-05', amortiTable: tablaBanco(36, 160000, 500, 300, '2026-01-05') });
  estado([p]);
  setNow('2026-05-15'); ctx.invalidateCalcProp();
  const html = ctx.propHipotecaHTML(p, ctx.calcProp(p));
  ok(html.indexOf('chip g">Sí') >= 0 && html.indexOf('cuota 5 de 36') >= 0, 'muestra "Sí" y la cuota actual');
});

test('La caché de calcProp caduca al cambiar de mes sin invalidación explícita', () => {
  const p = propBase({ modoHipoteca: 'tabla', fechaPrimeraCuota: '2026-01-05', amortiTable: tablaBanco(36, 160000, 500, 300, '2026-01-05') });
  estado([p]);
  setNow('2026-06-15'); ctx.invalidateCalcProp();
  const a = ctx.calcProp(p);
  setNow('2026-07-15');           // sin invalidateCalcProp
  const b = ctx.calcProp(p);
  near(a.saldoPendiente - b.saldoPendiente, 500, 'al cambiar de mes el resultado se recalcula');
});

test('Los snapshots guardan el equity actualizado del inmueble', () => {
  const p = propBase({ modoHipoteca: 'tabla', fechaPrimeraCuota: '2026-01-05', amortiTable: tablaBanco(36, 160000, 500, 300, '2026-01-05') });
  estado([p]);
  setNow('2026-03-15'); ctx.invalidateCalcProp();
  const s1 = ctx.buildSnap(false);
  setNow('2026-04-15'); ctx.invalidateCalcProp();
  const s2 = ctx.buildSnap(false);
  const e1 = s1.activos.find((a) => a.id === 'prop_1').valor;
  const e2 = s2.activos.find((a) => a.id === 'prop_1').valor;
  near(e2 - e1, 500, 'el snapshot del mes siguiente recoge 500 € más de equity');
  near(s2.totalPat - s1.totalPat, 500, 'y el patrimonio total del snapshot sube lo mismo');
});

/* ============================================================
   Cuota real del banco y capital pendiente real
   ============================================================ */

test('Cuota real: el tipo implícito recupera el TIN de la fórmula', () => {
  const cuota = ctx.calcAmortiFrances(160000, 3, 25, 1).cuota;   // 160.000 €, 25 años, 3 %
  const p = propBase({ fechaPrimeraCuota: '2025-01-01', tin: 0, cuotaReal: cuota });
  estado([p]);
  setNow('2026-03-20'); ctx.invalidateCalcProp();
  const hm = ctx.calcHipotecaMensual(p);
  ok(hm.tinImplicito, 'el tipo se marca como implícito');
  eq(hm.avisoHipoteca, '', 'sin aviso: la cuota es coherente');
  near(hm.tinEfectivo, 3, 'el TIN implícito es el 3 % original', 0.001);
  near(hm.cuotaMensual, cuota, 'la cuota calculada coincide con la real');
  // El inmueble sigue calculándose aunque el TIN esté vacío
  const c = ctx.calcProp(p);
  ok(c.cuotaMensual > 0 && c.saldoPendiente > 0, 'calcProp usa la cuota real sin TIN');
  near(c.tinEfectivo, 3, 'calcProp expone el TIN efectivo', 0.001);
});

test('Cuota real distinta del TIN: sube el tipo y cuadra interés + amortización', () => {
  const base = ctx.calcAmortiFrances(160000, 3, 25, 1).cuota;
  const real = base + 40;
  const p = propBase({ fechaPrimeraCuota: '2025-01-01', cuotaReal: real });
  estado([p]);
  setNow('2026-03-20'); ctx.invalidateCalcProp();
  const hm = ctx.calcHipotecaMensual(p);
  ok(hm.tinEfectivo > 3, 'el tipo implícito supera el 3 % declarado (' + hm.tinEfectivo + ')');
  near(hm.cuotaMensual, real, 'la cuota es la real del banco');
  near(hm.interesesMensual + hm.amortiMensual, real, 'intereses + amortización = cuota real');
});

test('Capital pendiente real: el saldo arranca en la referencia y baja cada mes', () => {
  const p = propBase({ fechaPrimeraCuota: '2025-01-01', saldoRef: 150000, saldoRefFecha: '2026-03-01' });
  estado([p]);
  // Préstamo equivalente: 150.000 € desde la cuota 15 de 300 → 286 cuotas al 3 %
  const r1 = ctx.calcAmortiFrances(150000, 3, 286 / 12, 1);
  const r2 = ctx.calcAmortiFrances(150000, 3, 286 / 12, 2);
  setNow('2026-03-20'); ctx.invalidateCalcProp();
  const a = ctx.calcProp(p);
  eq(a.cuotaActualInfo.n, 15, 'marzo 2026 es la cuota 15 del préstamo');
  near(a.saldoRef, 150000, 'se expone el capital de referencia');
  eq(a.saldoRefFecha, '2026-03-01', 'y su fecha');
  near(a.saldoPendiente, 150000 - r1.amortiMes, 'el saldo del mes de referencia es 150.000 − su amortización');
  near(a.equityProp, 200000 - (150000 - r1.amortiMes), 'equity = valor − saldo');
  setNow('2026-04-20'); ctx.invalidateCalcProp();
  const b = ctx.calcProp(p);
  near(a.saldoPendiente - b.saldoPendiente, r2.amortiMes, 'el mes siguiente baja la amortización de la cuota 2 del equivalente');
  near(b.equityProp - a.equityProp, r2.amortiMes, 'el equity sube lo mismo que baja el saldo');
});

test('Cuota real y capital pendiente juntos: el tipo se deduce del préstamo equivalente', () => {
  const real = ctx.calcAmortiFrances(150000, 3, 286 / 12, 1).cuota;
  const p = propBase({ fechaPrimeraCuota: '2025-01-01', tin: 0, saldoRef: 150000, saldoRefFecha: '2026-03-01', cuotaReal: real });
  estado([p]);
  setNow('2026-03-20'); ctx.invalidateCalcProp();
  const hm = ctx.calcHipotecaMensual(p);
  near(hm.tinEfectivo, 3, 'el tipo implícito se resuelve sobre el capital pendiente', 0.001);
  near(hm.cuotaMensual, real, 'la cuota es la real');
});

test('Cuota real incoherente: avisa y se queda con el TIN introducido', () => {
  const p = propBase({ fechaPrimeraCuota: '2025-01-01', cuotaReal: 100 });
  estado([p]);
  setNow('2026-03-20'); ctx.invalidateCalcProp();
  const hm = ctx.calcHipotecaMensual(p);
  ok(hm.avisoHipoteca.indexOf('cuota real') === 0, 'hay aviso: ' + JSON.stringify(hm.avisoHipoteca));
  ok(!hm.tinImplicito, 'no se usa tipo implícito');
  near(hm.tinEfectivo, 3, 'se mantiene el TIN introducido');
  const ref = ctx.calcAmortiFrances(160000, 3, 25, 15);
  near(hm.cuotaMensual, ref.cuota, 'la cuota es la del cuadro francés con el TIN');
  const html = ctx.propHipotecaHTML(p, ctx.calcProp(p));
  ok(html.indexOf('Cuota real del banco') >= 0, 'la subpestaña muestra la cuota real');
  ok(html.indexOf('Cuota real demasiado baja') >= 0, 'y el aviso');
});

test('La subpestaña Hipoteca muestra el TIN implícito y la referencia de capital', () => {
  const real = ctx.calcAmortiFrances(150000, 3, 286 / 12, 1).cuota;
  const p = propBase({ fechaPrimeraCuota: '2025-01-01', tin: 0, saldoRef: 150000, saldoRefFecha: '2026-03-01', cuotaReal: real });
  estado([p]);
  setNow('2026-03-20'); ctx.invalidateCalcProp();
  const html = ctx.propHipotecaHTML(p, ctx.calcProp(p));
  ok(html.indexOf('TIN efectivo') >= 0 && html.indexOf('chip mu">implícito') >= 0, 'muestra el TIN efectivo como implícito');
  ok(html.indexOf('Capital pendiente de referencia') >= 0 && html.indexOf('01/03/2026') >= 0, 'muestra el capital de referencia y su fecha');
});

test('Intereses del ejercicio con cuota real: 12 cuotas = 12 x cuota real', () => {
  const real = ctx.calcAmortiFrances(160000, 3, 25, 1).cuota + 40;
  const p = propBase({ fechaPrimeraCuota: '2025-01-01', tin: 0, cuotaReal: real });
  estado([p]);
  setNow('2026-06-20'); ctx.invalidateCalcProp();
  const hip = ctx.interesesYCuotaAnio(p, 2026);
  eq(hip.fuente, 'frances', 'sigue siendo cuadro francés');
  eq(hip.cuotasAnio, 12, 'doce cuotas en el ejercicio');
  near(hip.cuotas, 12 * real, 'la suma de cuotas del año es 12 x la cuota real', 0.05);
  ok(hip.intereses > 0 && hip.intereses < hip.cuotas, 'los intereses son parte de las cuotas');
  ok(!hip.aprox, 'con ancla temporal el ejercicio no es aproximado');
});

test('Capital pendiente posterior a enero: el ejercicio mantiene 12 cuotas y se marca aproximado', () => {
  const p = propBase({ fechaPrimeraCuota: '2025-01-01', saldoRef: 150000, saldoRefFecha: '2026-03-01' });
  estado([p]);
  setNow('2026-06-20'); ctx.invalidateCalcProp();
  const hip = ctx.interesesYCuotaAnio(p, 2026);
  eq(hip.cuotasAnio, 12, 'el año sigue teniendo 12 cuotas');
  ok(hip.aprox, 'los meses previos a la referencia se marcan como aproximados');
});

test('Persistencia: sanitizePropiedades y mergePropEdit conservan los campos nuevos', () => {
  const san = ctx.sanitizePropiedades([
    propBase({ cuotaReal: '712.34', saldoRef: '149500.5', saldoRefFecha: '2026-03-01' }),
    propBase({ id: 2, cuotaReal: undefined, saldoRef: -50, saldoRefFecha: '2026-13-40' }),
  ]);
  near(san[0].cuotaReal, 712.34, 'la cuota real se guarda como número');
  near(san[0].saldoRef, 149500.5, 'el capital pendiente se guarda como número');
  eq(san[0].saldoRefFecha, '2026-03-01', 'la fecha ISO válida se conserva');
  eq(san[1].cuotaReal, null, 'sin cuota real queda null');
  eq(san[1].saldoRef, 0, 'un importe negativo se acota a 0');
  eq(san[1].saldoRefFecha, '', 'una fecha inválida se descarta');
  // mergePropEdit: el formulario de otra pestaña no borra lo guardado
  const prev = san[0];
  const merged = ctx.mergePropEdit(prev, { id: prev.id, nombre: 'Piso test', valor: 210000 });
  near(merged.cuotaReal, 712.34, 'la cuota real sobrevive a una edición parcial');
  near(merged.saldoRef, 149500.5, 'el capital pendiente sobrevive');
  eq(merged.saldoRefFecha, '2026-03-01', 'y su fecha');
});

let okCount = 0, failCount = 0;
for (const t of tests) {
  try { t.fn(); okCount++; console.log('  OK    ' + t.name); }
  catch (e) { failCount++; console.log('  FALLO ' + t.name + '\n        ' + e.message); }
}
console.log('\nResumen: ' + okCount + ' OK, ' + failCount + ' FALLO (total ' + tests.length + ' tests, ' + asserts + ' aserciones)');
process.exit(failCount ? 1 : 0);
