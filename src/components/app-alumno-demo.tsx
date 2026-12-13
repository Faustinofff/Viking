"use client";

import { CSSProperties, useState } from "react";

const DEMO_CSS = `
.vkd{--mint:#2EE59D;--ac:#0d9b78;--ink:#14181b;--mut:#6b7570;--line:#e5ebe8;--card:#fff;--bg:#F4F7F6;
  position:relative;overflow:hidden;background:#09090a;color:#f4f4f5;
  padding:56px 24px 72px;
  font-family:-apple-system,BlinkMacSystemFont,"Inter","Segoe UI",Roboto,sans-serif}
.vkd *{box-sizing:border-box;-webkit-tap-highlight-color:transparent}
.vkd-wrap{max-width:1120px;margin:0 auto;display:flex;flex-direction:column;align-items:center;gap:22px}
.vkd-head{display:flex;flex-direction:column;align-items:center;gap:10px;text-align:center}
.vkd-pill{display:inline-flex;align-items:center;gap:6px;border-radius:999px;padding:6px 12px;
  border:1px solid rgba(46,229,157,.32);background:rgba(46,229,157,.09);color:var(--mint);
  font-size:10.5px;font-weight:700;letter-spacing:.08em;text-transform:uppercase}
.vkd-pill svg{width:12px;height:12px;stroke:currentColor;fill:none;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
.vkd-title{margin:0;font-size:clamp(26px,6.6vw,44px);line-height:1.1;letter-spacing:-.02em;font-weight:800;text-wrap:balance;max-width:620px}
.vkd-title span{color:var(--mint)}

/* ---------- marco del teléfono ---------- */
.vkd-stage{position:relative;display:flex;flex-direction:column;align-items:center;width:100%;max-width:265px;margin:0 auto}
.vkd-phone{position:relative;width:100%;height:490px;border-radius:40px;border:5px solid #222524;
  background:linear-gradient(155deg,#414a47 0%,#222725 38%,#121514 100%);
  box-shadow:0 30px 70px -24px rgba(0,0,0,.95),inset 0 1px 0 rgba(255,255,255,.28),0 0 0 1px rgba(255,255,255,.05);
  overflow:hidden;cursor:pointer;touch-action:pan-y;user-select:none;-webkit-user-select:none;
  transition:transform .18s ease}
.vkd-phone:active{transform:translateY(1px)}
.vkd-activate{position:absolute;inset:0;z-index:45;background:transparent;border:0;padding:0;
  border-radius:35px;cursor:pointer;touch-action:pan-y}
.vkd-activate:focus-visible{outline:2px solid var(--mint);outline-offset:-4px}
.vkd-island{position:absolute;top:8px;left:50%;transform:translateX(-50%);width:70px;height:20px;
  border-radius:999px;background:#0a0c0b;z-index:40;pointer-events:none;
  box-shadow:inset 0 0 0 1px rgba(255,255,255,.06),0 1px 3px rgba(0,0,0,.45)}

/* ---------- pantalla ---------- */
.vkd-screen{position:relative;display:flex;flex-direction:column;width:100%;height:100%;
  border-radius:35px;overflow:hidden;background:var(--bg);color:var(--ink);
  pointer-events:none;font-size:12px;line-height:1.32;letter-spacing:-.01em}
.vkd-phone.on .vkd-screen{pointer-events:auto}

.vkd-status{flex:none;display:flex;align-items:center;justify-content:space-between;
  height:30px;padding:7px 14px 0;font-size:9.5px;font-weight:700;color:#2b3230}
.vkd-status .sig{display:flex;align-items:center;gap:4px}
.vkd-status .bars{display:flex;align-items:flex-end;gap:1.5px;height:8px}
.vkd-status .bars i{width:2.5px;border-radius:1px;background:#2b3230}
.vkd-status .bars i:nth-child(1){height:3px}
.vkd-status .bars i:nth-child(2){height:5px}
.vkd-status .bars i:nth-child(3){height:7px}
.vkd-status .bars i:nth-child(4){height:8px}
.vkd-status .bat{position:relative;width:15px;height:7.5px;border:1px solid #2b3230;border-radius:2px;padding:1px}
.vkd-status .bat:after{content:"";position:absolute;right:-3px;top:2px;width:1.5px;height:3px;background:#2b3230;border-radius:0 1px 1px 0}
.vkd-status .bat i{display:block;height:100%;width:72%;background:#2b3230;border-radius:1px}

.vkd-body{flex:1;min-height:0;overflow-y:auto;overscroll-behavior:contain;padding:0 12px 64px;scrollbar-width:none}
.vkd-body::-webkit-scrollbar{display:none}

/* ---------- navegación ---------- */
.vkd-nav{position:absolute;left:9px;right:9px;bottom:8px;height:46px;z-index:30;
  display:flex;align-items:center;justify-content:space-around;
  border-radius:23px;background:rgba(255,255,255,.94);border:1px solid var(--line);
  box-shadow:0 8px 22px rgba(15,25,20,.14);backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px)}
.vkd-nav button{display:flex;flex-direction:column;align-items:center;gap:2px;
  background:none;border:0;padding:4px 5px;color:#8a938f;font-size:8px;font-weight:700;
  font-family:inherit;cursor:pointer;border-radius:12px;transition:color .15s}
.vkd-nav button svg{width:15px;height:15px;stroke:currentColor;fill:none;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
.vkd-nav button.on{color:var(--ac)}

/* ---------- contenido ---------- */
.vkd-h3{font-size:14px;font-weight:800;letter-spacing:-.02em;margin:6px 2px 1px}
.vkd-sub{font-size:9px;color:var(--mut);margin:0 2px 10px}
.vkd-lbl{display:block;font-size:8.5px;font-weight:800;letter-spacing:.1em;text-transform:uppercase;color:#98a19d;margin:10px 2px 6px}
.vkd-card{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:10px;margin-bottom:8px;
  box-shadow:0 1px 2px rgba(15,25,20,.04)}
.vkd-row{display:flex;align-items:center;gap:6px}
.vkd-row .sp{flex:1}

.vkd-greet{display:flex;align-items:center;gap:8px;padding:2px 2px 10px}
.vkd-ava{width:26px;height:26px;border-radius:50%;flex:none;display:grid;place-items:center;
  background:var(--ac);color:#fff;font-size:11px;font-weight:800;box-shadow:0 0 0 2px rgba(13,155,120,.18)}
.vkd-greet b{display:block;font-size:12.5px;font-weight:800;letter-spacing:-.01em}
.vkd-greet small{display:block;font-size:9px;color:var(--mut);font-weight:600}
.vkd-greet .sp{flex:1}
.vkd-bell{width:22px;height:22px;border-radius:50%;background:#fff;border:1px solid var(--line);display:grid;place-items:center;color:#6b7570;flex:none}
.vkd-bell svg{width:11px;height:11px;stroke:currentColor;fill:none;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}

.vkd-today{display:flex;align-items:center;gap:10px}
.vkd-ring{width:50px;height:50px;border-radius:50%;flex:none;display:grid;place-items:center;
  background:conic-gradient(var(--ac) calc(var(--p) * 1%),#e8eeeb 0)}
.vkd-ring span{width:38px;height:38px;border-radius:50%;background:#fff;display:grid;place-items:center;
  font-size:9.5px;font-weight:800;color:var(--ac)}
.vkd-today em{display:block;font-style:normal;font-size:8px;font-weight:800;letter-spacing:.09em;text-transform:uppercase;color:#98a19d}
.vkd-today b{display:block;font-size:12px;font-weight:800;margin:1px 0}
.vkd-today small{display:block;font-size:9px;color:var(--mut);font-weight:600}

.vkd-ex{display:flex;align-items:center;gap:8px;width:100%;background:none;border:0;padding:7px 2px;
  font-family:inherit;color:inherit;text-align:left;cursor:pointer;border-bottom:1px solid #f0f4f2}
.vkd-ex:last-child{border-bottom:0}
.vkd-ex .n{flex:1;font-size:10.5px;font-weight:600;transition:color .15s}
.vkd-ex .d{font-size:9px;color:var(--mut);font-variant-numeric:tabular-nums;font-weight:600}
.vkd-check{width:16px;height:16px;border-radius:50%;border:1.6px solid #cfd8d4;flex:none;display:grid;place-items:center;transition:.15s}
.vkd-check:after{content:"";width:4px;height:7px;border:solid #fff;border-width:0 1.6px 1.6px 0;transform:rotate(45deg) translate(-.5px,-.5px);opacity:0}
.vkd-ex.on .vkd-check{background:var(--ac);border-color:var(--ac)}
.vkd-ex.on .vkd-check:after{opacity:1}
.vkd-ex.on .n{color:#98a19d;text-decoration:line-through}

.vkd-water{display:flex;align-items:center;gap:8px}
.vkd-water svg{width:13px;height:13px;fill:none;stroke:#2a9ad6;stroke-width:1.8;flex:none}
.vkd-water b{font-size:10px;font-weight:800}
.vkd-water small{font-size:8.5px;color:var(--mut);font-weight:600}
.vkd-water .sp{flex:1}
.vkd-mini{width:22px;height:22px;border-radius:7px;border:1px solid var(--line);background:#fff;color:#3b4440;
  font-size:12px;font-weight:700;line-height:1;cursor:pointer;display:grid;place-items:center;font-family:inherit}

.vkd-week{display:flex;justify-content:space-between;margin:0 0 10px}
.vkd-week i{width:22px;height:22px;border-radius:50%;display:grid;place-items:center;font-style:normal;
  font-size:8px;font-weight:800;color:#8a938f;border:1px solid var(--line);background:#fff}
.vkd-week i.t{background:var(--ac);border-color:var(--ac);color:#fff}
.vkd-week i.d{background:#e6f6f0;border-color:#cbeee1;color:var(--ac)}
.vkd-day b{font-size:11px;font-weight:800}
.vkd-day small{display:block;font-size:8.5px;color:var(--mut);margin-top:1px;font-weight:600}
.vkd-tag{font-size:7.5px;font-weight:800;letter-spacing:.07em;text-transform:uppercase;color:var(--ac);
  background:#e6f6f0;border-radius:999px;padding:2px 7px}
.vkd-lock{display:flex;align-items:center;gap:8px;color:#98a19d;font-size:9.5px;font-weight:700;
  background:#fbfcfc;border-style:dashed}
.vkd-lock svg{width:11px;height:11px;stroke:#b3bbb7;fill:none;stroke-width:1.8;flex:none}

.vkd-macro{margin-bottom:8px}
.vkd-macro:last-child{margin-bottom:0}
.vkd-macro .t{display:flex;justify-content:space-between;font-size:8.5px;font-weight:800;color:#5f6a65;margin-bottom:3px}
.vkd-macro .t span{color:#98a19d;font-weight:600}
.vkd-macro .bar{height:4px;border-radius:2px;background:#e8eeeb;overflow:hidden}
.vkd-macro .bar i{display:block;height:100%;border-radius:2px;background:var(--ac)}
.vkd-macro.carbs .bar i{background:#2a9ad6}
.vkd-macro.fats .bar i{background:#f2a54a}

.vkd-meal{display:flex;align-items:center;gap:8px;width:100%;background:none;border:0;padding:6px 2px;
  font-family:inherit;text-align:left;cursor:pointer;border-bottom:1px solid #f0f4f2}
.vkd-meal:last-child{border-bottom:0}
.vkd-meal .m{flex:1}
.vkd-meal b{display:block;font-size:10px;font-weight:700;transition:color .15s}
.vkd-meal small{display:block;font-size:8.5px;color:var(--mut);font-weight:600}
.vkd-meal.on b{color:#98a19d;text-decoration:line-through}

.vkd-weight{font-size:22px;font-weight:800;letter-spacing:-.03em;margin:2px 0 1px}
.vkd-weight small{font-size:10px;font-weight:600;color:var(--mut);letter-spacing:0}
.vkd-delta{font-size:8.5px;font-weight:800;color:var(--ac)}
.vkd-chart{display:flex;align-items:flex-end;justify-content:space-between;gap:6px;height:52px;margin-top:6px;padding:0 2px}
.vkd-chart .c{flex:1;display:flex;flex-direction:column;align-items:center;gap:3px;height:100%;justify-content:flex-end}
.vkd-chart .c i{display:block;width:100%;max-width:16px;border-radius:4px 4px 2px 2px;background:#d9ebe5}
.vkd-chart .c.on i{background:linear-gradient(180deg,var(--ac),#0a7f63)}
.vkd-chart .c small{font-size:7.5px;font-weight:800;color:#98a19d}
.vkd-dots{display:flex;gap:3px;margin:8px 0 6px}
.vkd-dots i{flex:1;height:14px;border-radius:4px;background:#eef3f1;border:1px solid #e2e9e6}
.vkd-dots i.on{background:#2a9ad6;border-color:#2a9ad6}

/* ---------- controles externos ---------- */
.vkd-badge{margin-top:14px;display:inline-flex;align-items:center;gap:6px;padding:8px 14px;border-radius:999px;
  background:rgba(20,25,23,.78);border:1px solid rgba(255,255,255,.14);color:#e9efec;
  font-size:11px;font-weight:600;backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);
  box-shadow:0 12px 30px rgba(0,0,0,.5);animation:vkd-pulse 2.4s ease-in-out infinite}
@keyframes vkd-pulse{0%,100%{box-shadow:0 12px 30px rgba(0,0,0,.5)}50%{box-shadow:0 12px 30px rgba(0,0,0,.5),0 0 0 7px rgba(46,229,157,.07)}}
.vkd-exit{position:absolute;top:9px;right:9px;z-index:60;display:inline-flex;align-items:center;gap:4px;
  padding:6px 10px;border-radius:999px;border:1px solid rgba(255,255,255,.2);
  background:rgba(10,14,13,.72);color:#fff;font-size:9.5px;font-weight:700;cursor:pointer;font-family:inherit;
  backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px)}

@media(min-width:640px){
  .vkd{padding:72px 24px 88px}
  .vkd-wrap{gap:26px}
  .vkd-stage{max-width:320px}
  .vkd-phone{height:600px}
  .vkd-greet b{font-size:13.5px}
  .vkd-greet small{font-size:9.5px}
  .vkd-today b{font-size:13px}
  .vkd-today small{font-size:9.5px}
  .vkd-ex .n{font-size:11.5px}
  .vkd-ex .d{font-size:9.5px}
  .vkd-h3{font-size:16px}
  .vkd-sub{font-size:9.5px}
  .vkd-week i{width:25px;height:25px;font-size:8.5px}
  .vkd-day b{font-size:12px}
  .vkd-day small{font-size:9px}
  .vkd-meal b{font-size:11px}
  .vkd-meal small{font-size:9px}
  .vkd-weight{font-size:25px}
  .vkd-nav button{font-size:8.5px}
  .vkd-nav button svg{width:16px;height:16px}
  .vkd-badge{font-size:12px;padding:9px 16px}
}
@media(prefers-reduced-motion:reduce){.vkd *{animation:none!important;transition:none!important}}`;

type Tab = "inicio" | "entrenos" | "nutricion" | "progreso";

const NAV: { id: Tab; label: string; path: string }[] = [
  { id: "inicio", label: "Inicio", path: "M4 11l8-6.5L20 11v8.5a1 1 0 0 1-1 1h-4.5v-6h-5v6H5a1 1 0 0 1-1-1z" },
  { id: "entrenos", label: "Entrenos", path: "M3 12h2m14 0h2M6 8v8M18 8v8M8.5 6v12M15.5 6v12M8.5 12h7" },
  {
    id: "nutricion",
    label: "Nutrición",
    path: "M12 8.5c-1-1.6-2.6-2.2-4.2-1.7C5.7 7.5 5 9.8 5.8 12.7c.9 3.2 2.7 6 4.4 6.2.8.1 1.2-.4 1.8-.4s1 .5 1.8.4c1.7-.2 3.5-3 4.4-6.2.8-2.9.1-5.2-2-5.9-1.6-.5-3.2.1-4.2 1.7zM12 8.5c0-1.6.7-3 2-3.8",
  },
  { id: "progreso", label: "Progreso", path: "M4 20h16M7 17v-6M12 17V6M17 17v-9" },
];

const EJERCICIOS = [
  { n: "Press banca", d: "4 × 10" },
  { n: "Press inclinado", d: "3 × 10" },
  { n: "Aperturas", d: "3 × 12" },
  { n: "Fondos en paralelas", d: "3 × 10" },
];

const COMIDAS = [
  { n: "Desayuno", d: "4 huevos y café" },
  { n: "Almuerzo", d: "Pollo, papas y ensalada" },
  { n: "Cena", d: "Carne magra y tomate" },
];

const MACROS = [
  { n: "Proteína", v: "120 / 160 g", p: 75, cls: "" },
  { n: "Carbos", v: "160 / 240 g", p: 66, cls: "carbs" },
  { n: "Grasas", v: "52 / 80 g", p: 65, cls: "fats" },
];

const SEMANA = ["L", "M", "M", "J", "V", "S", "D"];

export default function AppAlumnoDemo() {
  const [interacting, setInteracting] = useState(false);
  const [tab, setTab] = useState<Tab>("inicio");
  const [done, setDone] = useState<number[]>([]);
  const [meals, setMeals] = useState<number[]>([]);
  const [water, setWater] = useState(5);

  const pct = Math.round((done.length / EJERCICIOS.length) * 100);

  const toggle = (list: number[], setList: (v: number[]) => void, i: number) =>
    setList(list.includes(i) ? list.filter((x) => x !== i) : [...list, i]);

  return (
    <section className="vkd relative overflow-hidden" id="demo-app">
      <style dangerouslySetInnerHTML={{ __html: DEMO_CSS }} />

      <div className="vkd-wrap">
        <div className="vkd-head">
          <span className="vkd-pill">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M12 4v10m0 0l-3.5-3.5M12 14l3.5-3.5M5 19h14" />
            </svg>
            Instalar App
          </span>
          <h2 className="vkd-title">
            Cómo lo recibiría <span>tu alumno</span>
          </h2>
        </div>

        <div className="vkd-stage">
          <div className={`vkd-phone${interacting ? " on" : ""}`}>
            <div className="vkd-screen">
              <div className="vkd-status">
                <span>9:41</span>
                <span className="sig">
                  <span className="bars" aria-hidden="true">
                    <i />
                    <i />
                    <i />
                    <i />
                  </span>
                  <span className="bat" aria-hidden="true">
                    <i />
                  </span>
                </span>
              </div>

              <div className="vkd-body">
                {tab === "inicio" && (
                  <>
                    <div className="vkd-greet">
                      <span className="vkd-ava">M</span>
                      <div>
                        <b>Hola, Martín</b>
                        <small>Semana 3 · Día 2</small>
                      </div>
                      <span className="sp" />
                      <span className="vkd-bell">
                        <svg viewBox="0 0 24 24" aria-hidden="true">
                          <path d="M18 15H6l1-1.6V10a5 5 0 0 1 10 0v3.4zM10 18a2 2 0 0 0 4 0" />
                        </svg>
                      </span>
                    </div>

                    <div className="vkd-card vkd-today">
                      <div className="vkd-ring" style={{ "--p": pct } as CSSProperties}>
                        <span>{pct}%</span>
                      </div>
                      <div>
                        <em>Entreno de hoy</em>
                        <b>Pecho y tríceps</b>
                        <small>
                          {done.length} de {EJERCICIOS.length} ejercicios
                        </small>
                      </div>
                    </div>

                    <span className="vkd-lbl">Ejercicios</span>
                    <div className="vkd-card">
                      {EJERCICIOS.map((ej, i) => (
                        <button
                          key={ej.n}
                          type="button"
                          className={`vkd-ex${done.includes(i) ? " on" : ""}`}
                          onClick={() => toggle(done, setDone, i)}
                        >
                          <span className="vkd-check" aria-hidden="true" />
                          <span className="n">{ej.n}</span>
                          <span className="d">{ej.d}</span>
                        </button>
                      ))}
                    </div>

                    <div className="vkd-card vkd-water">
                      <svg viewBox="0 0 24 24" aria-hidden="true">
                        <path d="M12 3c3 4 6 7 6 11a6 6 0 0 1-12 0c0-4 3-7 6-11z" />
                      </svg>
                      <b>Agua</b>
                      <small>{water} de 8 vasos</small>
                      <span className="sp" />
                      <button
                        type="button"
                        className="vkd-mini"
                        aria-label="Quitar un vaso de agua"
                        onClick={() => setWater((w) => Math.max(0, w - 1))}
                      >
                        −
                      </button>
                      <button
                        type="button"
                        className="vkd-mini"
                        aria-label="Sumar un vaso de agua"
                        onClick={() => setWater((w) => Math.min(8, w + 1))}
                      >
                        +
                      </button>
                    </div>
                  </>
                )}

                {tab === "entrenos" && (
                  <>
                    <h3 className="vkd-h3">Mis entrenos</h3>
                    <p className="vkd-sub">1 rutina activa</p>

                    <div className="vkd-week">
                      {SEMANA.map((d, i) => (
                        <i key={i} className={i === 1 ? "t" : i < 1 ? "d" : ""}>
                          {d}
                        </i>
                      ))}
                    </div>

                    <div className="vkd-card vkd-day">
                      <div className="vkd-row" style={{ marginBottom: 6 }}>
                        <b>Día 1</b>
                        <span className="sp" />
                        <span className="vkd-tag">Hoy</span>
                      </div>
                      <small style={{ marginBottom: 4 }}>Pecho y tríceps · 4 ejercicios</small>
                      {EJERCICIOS.map((ej) => (
                        <div className="vkd-ex" key={ej.n} style={{ cursor: "default" }}>
                          <span className="vkd-check" aria-hidden="true" />
                          <span className="n">{ej.n}</span>
                          <span className="d">{ej.d}</span>
                        </div>
                      ))}
                    </div>

                    <div className="vkd-card vkd-lock">
                      <svg viewBox="0 0 24 24" aria-hidden="true">
                        <rect x="5" y="10" width="14" height="10" rx="2" />
                        <path d="M8 10V7a4 4 0 0 1 8 0v3" />
                      </svg>
                      Día 2 · Espalda y bíceps
                    </div>
                  </>
                )}

                {tab === "nutricion" && (
                  <>
                    <h3 className="vkd-h3">Mi nutrición</h3>
                    <p className="vkd-sub">Volumen · 2.400 kcal</p>

                    <div className="vkd-card">
                      {MACROS.map((m) => (
                        <div className={`vkd-macro ${m.cls}`} key={m.n}>
                          <div className="t">
                            {m.n}
                            <span>{m.v}</span>
                          </div>
                          <div className="bar">
                            <i style={{ width: `${m.p}%` }} />
                          </div>
                        </div>
                      ))}
                    </div>

                    <span className="vkd-lbl">Comidas de hoy</span>
                    <div className="vkd-card">
                      {COMIDAS.map((c, i) => (
                        <button
                          key={c.n}
                          type="button"
                          className={`vkd-meal${meals.includes(i) ? " on" : ""}`}
                          onClick={() => toggle(meals, setMeals, i)}
                        >
                          <span className="vkd-check" aria-hidden="true" />
                          <span className="m">
                            <b>{c.n}</b>
                            <small>{c.d}</small>
                          </span>
                        </button>
                      ))}
                    </div>
                  </>
                )}

                {tab === "progreso" && (
                  <>
                    <h3 className="vkd-h3">Mi progreso</h3>
                    <p className="vkd-sub">Últimas 4 semanas</p>

                    <div className="vkd-card">
                      <span className="vkd-lbl" style={{ margin: "0 0 2px" }}>
                        Peso actual
                      </span>
                      <div className="vkd-weight">
                        72,4 <small>kg</small>
                      </div>
                      <span className="vkd-delta">↓ 1,2 kg este mes</span>
                    </div>

                    <div className="vkd-card">
                      <span className="vkd-lbl" style={{ margin: "0 0 2px" }}>
                        Evolución
                      </span>
                      <div className="vkd-chart">
                        {[["S1", 62], ["S2", 78], ["S3", 70], ["S4", 92]].map(([lbl, h], i) => (
                          <span className={`c${i === 3 ? " on" : ""}`} key={lbl as string}>
                            <i style={{ height: `${h as number}%` }} />
                            <small>{lbl}</small>
                          </span>
                        ))}
                      </div>
                    </div>

                    <div className="vkd-card">
                      <div className="vkd-row">
                        <span className="vkd-lbl" style={{ margin: 0 }}>
                          Agua hoy
                        </span>
                        <span className="sp" />
                        <small style={{ fontSize: 8.5, color: "var(--mut)", fontWeight: 700 }}>
                          {water} / 8 vasos
                        </small>
                      </div>
                      <div className="vkd-dots">
                        {Array.from({ length: 8 }).map((_, i) => (
                          <i key={i} className={i < water ? "on" : ""} />
                        ))}
                      </div>
                      <div className="vkd-row">
                        <button
                          type="button"
                          className="vkd-mini"
                          aria-label="Quitar un vaso de agua"
                          onClick={() => setWater((w) => Math.max(0, w - 1))}
                        >
                          −
                        </button>
                        <button
                          type="button"
                          className="vkd-mini"
                          aria-label="Sumar un vaso de agua"
                          onClick={() => setWater((w) => Math.min(8, w + 1))}
                        >
                          +
                        </button>
                        <span className="sp" />
                        <span className="vkd-delta">Meta: 2 L</span>
                      </div>
                    </div>
                  </>
                )}
              </div>

              <nav className="vkd-nav" aria-label="Demo de la app del alumno">
                {NAV.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className={tab === item.id ? "on" : ""}
                    onClick={() => setTab(item.id)}
                    aria-current={tab === item.id ? "page" : undefined}
                  >
                    <svg viewBox="0 0 24 24" aria-hidden="true">
                      <path d={item.path} />
                    </svg>
                    {item.label}
                  </button>
                ))}
              </nav>
            </div>

            <span className="vkd-island" aria-hidden="true" />

            {!interacting && (
              <button
                type="button"
                className="vkd-activate"
                aria-label="Activar la demo interactiva de la app del alumno"
                onClick={() => setInteracting(true)}
              />
            )}

            {interacting && (
              <button type="button" className="vkd-exit" onClick={() => setInteracting(false)}>
                Salir ✕
              </button>
            )}
          </div>

          {!interacting && <div className="vkd-badge">👆 Tocá para probar la app</div>}
        </div>
      </div>
    </section>
  );
}
