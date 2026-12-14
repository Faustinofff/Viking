"use client";

import { CSSProperties, useEffect, useRef, useState } from "react";

const DEMO_CSS = `
/* ===== landing ===== */
.vkd{--mint:#2EE59D;position:relative;overflow:hidden;background:#09090a;color:#f4f4f5;
  padding:56px 24px 72px;font-family:-apple-system,BlinkMacSystemFont,"Inter","Segoe UI",Roboto,sans-serif}
.vkd *{box-sizing:border-box;-webkit-tap-highlight-color:transparent}
.vkd-wrap{max-width:1120px;margin:0 auto;display:flex;flex-direction:column;align-items:center;gap:22px}
.vkd-head{display:flex;flex-direction:column;align-items:center;gap:10px;text-align:center}
.vkd-pill{display:inline-flex;align-items:center;gap:6px;border-radius:999px;padding:6px 12px;
  border:1px solid rgba(46,229,157,.32);background:rgba(46,229,157,.09);color:var(--mint);
  font-size:10.5px;font-weight:700;letter-spacing:.08em;text-transform:uppercase}
.vkd-pill svg{width:12px;height:12px;stroke:currentColor;fill:none;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
.vkd-title{margin:0;font-size:clamp(26px,6.6vw,44px);line-height:1.1;letter-spacing:-.02em;font-weight:800;text-wrap:balance;max-width:620px}
.vkd-title span{color:var(--mint)}

/* ===== marco ===== */
.vkd-stage{position:relative;display:flex;flex-direction:column;align-items:center;width:100%;max-width:265px;margin:0 auto}
.vkd-phone{position:relative;width:100%;height:490px;border-radius:40px;border:5px solid #222524;
  background:linear-gradient(155deg,#414a47 0%,#222725 38%,#121514 100%);
  box-shadow:0 30px 70px -24px rgba(0,0,0,.95),inset 0 1px 0 rgba(255,255,255,.28),0 0 0 1px rgba(255,255,255,.05);
  overflow:hidden;cursor:pointer;touch-action:pan-y;user-select:none;-webkit-user-select:none;transition:transform .18s ease}
.vkd-phone:active{transform:translateY(1px)}
.vkd-activate{position:absolute;inset:0;z-index:45;background:transparent;border:0;padding:0;border-radius:35px;cursor:pointer;touch-action:pan-y}
.vkd-activate:focus-visible{outline:2px solid var(--mint);outline-offset:-4px}
.vkd-island{position:absolute;top:8px;left:50%;transform:translateX(-50%);width:70px;height:20px;
  border-radius:999px;background:#0a0c0b;z-index:40;pointer-events:none;
  box-shadow:inset 0 0 0 1px rgba(255,255,255,.06),0 1px 3px rgba(0,0,0,.45)}

/* ===== pantalla ===== */
.vkd-screen{--bg:#F4F7F6;--card:#FFFFFF;--line:#E5ECE9;--ink:#14181B;--mut:#6B7570;
  --ac:#0F8A72;--onac:#FFFFFF;--pill:#E6F4F1;--cel:#2A9AD6;--celsoft:#E8F4FD;
  position:relative;display:flex;flex-direction:column;width:100%;height:100%;
  border-radius:35px;overflow:hidden;background:var(--bg);color:var(--ink);
  font-size:10px;line-height:1.35;letter-spacing:-.01em;pointer-events:none;
  transition:background .2s,color .2s}
.vkd-screen.dk{--bg:#0E1110;--card:#171C1A;--line:#293130;--ink:#F2F5F4;--mut:#93A09A;
  --ac:#2EE59D;--onac:#06231A;--pill:#12231D;--cel:#38BDF8;--celsoft:#0F2733}
.vkd-phone.on .vkd-screen{pointer-events:auto}

.vkd-status{flex:none;display:flex;align-items:center;justify-content:space-between;height:26px;padding:8px 14px 0;font-size:8px;font-weight:800;color:var(--ink)}
.vkd-status .sb{display:flex;align-items:center;gap:4px}
.vkd-status .bars{display:flex;align-items:flex-end;gap:1px;height:6px}
.vkd-status .bars i{width:2px;border-radius:1px;background:currentColor}
.vkd-status .bars i:nth-child(1){height:2.5px}.vkd-status .bars i:nth-child(2){height:4px}
.vkd-status .bars i:nth-child(3){height:5px}.vkd-status .bars i:nth-child(4){height:6px}
.vkd-status .bat{position:relative;width:13px;height:6.5px;border:1px solid currentColor;border-radius:2px;padding:.5px}
.vkd-status .bat:after{content:"";position:absolute;right:-2.5px;top:1.5px;width:1.5px;height:2.5px;background:currentColor;border-radius:0 1px 1px 0}
.vkd-status .bat i{display:block;height:100%;width:70%;background:currentColor;border-radius:1px}

/* ===== header ===== */
.vkd-header{flex:none;display:flex;align-items:center;gap:6px;padding:3px 12px 8px}
.vkd-brand{display:flex;align-items:center;gap:5px;font-weight:800;font-size:11.5px;letter-spacing:-.02em}
.vkd-brand .lg{width:20px;height:20px;border-radius:7px;background:linear-gradient(145deg,#12997E,#0B6B59);display:grid;place-items:center;color:#fff;flex:none}
.vkd-brand .lg svg{width:12px;height:12px;fill:currentColor}
.vkd-hdr-r{display:flex;align-items:center;gap:5px;margin-left:auto}
.vkd-theme{position:relative;display:flex;align-items:center;justify-content:space-between;width:33px;height:18px;border-radius:999px;
  background:var(--pill);border:1px solid var(--line);padding:0 3px;cursor:pointer;flex:none}
.vkd-theme svg{width:8px;height:8px;stroke:var(--mut);fill:none;stroke-width:2.2;stroke-linecap:round;z-index:1}
.vkd-theme:after{content:"";position:absolute;top:1.5px;left:1.5px;width:13px;height:13px;border-radius:50%;
  background:var(--card);box-shadow:0 1px 3px rgba(0,0,0,.25);transition:transform .2s;z-index:0}
.vkd-screen.dk .vkd-theme:after{transform:translateX(15px)}
.vkd-icon{width:20px;height:20px;border-radius:50%;border:1px solid var(--line);background:var(--card);
  color:var(--mut);display:grid;place-items:center;padding:0;cursor:pointer;flex:none}
.vkd-icon svg{width:10px;height:10px;stroke:currentColor;fill:none;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
.vkd-prof{display:flex;flex-direction:column;align-items:center;gap:1px;flex:none}
.vkd-prof .av{width:19px;height:19px;border-radius:50%;background:var(--pill);color:var(--ac);
  display:grid;place-items:center;font-size:8.5px;font-weight:800;border:1px solid rgba(15,138,114,.25)}
.vkd-prof small{font-size:6px;font-weight:800;color:var(--mut);letter-spacing:.02em}

/* ===== body ===== */
.vkd-body{flex:1;min-height:0;overflow-y:auto;overscroll-behavior:contain;padding:0 12px 62px;scrollbar-width:none}
.vkd-body::-webkit-scrollbar{display:none}
/* ===== nav flotante ===== */
.vkd-nav{position:absolute;left:8px;right:8px;bottom:7px;height:44px;z-index:30;
  display:flex;align-items:center;justify-content:space-around;
  border-radius:22px;background:var(--card);border:1px solid var(--line);
  box-shadow:0 10px 24px rgba(8,20,15,.16)}
.vkd-nav button{display:flex;flex-direction:column;align-items:center;gap:1px;
  background:none;border:0;padding:3px 4px;color:var(--mut);font-size:7px;font-weight:800;
  font-family:inherit;cursor:pointer;border-radius:11px;transition:color .15s}
.vkd-nav button svg{width:14px;height:14px;stroke:currentColor;fill:none;stroke-width:1.9;stroke-linecap:round;stroke-linejoin:round}
.vkd-nav button img{width:14px;height:14px;object-fit:contain;opacity:.55}
.vkd-nav button.on{color:var(--ac)}
.vkd-nav button.on svg{stroke-width:2.2}
.vkd-nav button.on img{opacity:1}

/* ===== tipografía interna ===== */
.vkd-h1{font-size:15px;font-weight:800;letter-spacing:-.03em;margin:0 2px}
.vkd-msub{font-size:8.5px;color:var(--mut);font-weight:600;margin:1px 2px 9px}
.vkd-lbl{display:block;font-size:7px;font-weight:800;letter-spacing:.11em;text-transform:uppercase;color:#98A19D;margin:0 2px 5px}
.vkd-screen.dk .vkd-lbl{color:var(--mut)}
.vkd-secrow{display:flex;align-items:center;justify-content:space-between;gap:6px;margin:0 0 5px}
.vkd-secrow .vkd-lbl{margin:0}
.vkd-link{font-size:7px;font-weight:800;color:var(--ac);background:none;border:0;padding:0;font-family:inherit;cursor:pointer}
.vkd-card{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:8px;margin-bottom:7px;box-shadow:0 1px 2px rgba(10,25,20,.04)}
.vkd-screen.dk .vkd-card{box-shadow:none}
.vkd-pill2{display:inline-flex;align-items:center;border-radius:999px;color:var(--ac);background:var(--pill);
  font-size:6.5px;font-weight:800;padding:2px 6px;letter-spacing:.02em}
.vkd-btn{background:var(--ac);color:var(--onac);border:0;border-radius:9px;padding:6px 8px;font-size:7.5px;font-weight:800;
  font-family:inherit;cursor:pointer;flex:none;box-shadow:0 4px 10px rgba(15,138,114,.28)}
.vkd-btn:active{transform:translateY(1px)}
.vkd-sp{flex:1;min-width:0}

/* ===== inicio ===== */
.vkd-streak{display:flex;align-items:center;gap:6px;background:var(--card);border:1px solid var(--line);border-radius:14px;padding:7px 8px;margin-bottom:6px}
.vkd-flame{width:22px;height:22px;border-radius:8px;background:var(--celsoft);color:var(--cel);display:grid;place-items:center;flex:none}
.vkd-flame svg{width:12px;height:12px;fill:currentColor;stroke:none}
.vkd-streak b{display:block;font-size:9.5px;font-weight:800}
.vkd-streak small{display:block;font-size:7px;color:var(--mut);font-weight:600}
.vkd-days{display:flex;gap:2px;margin-left:auto}
.vkd-days i{width:12px;height:16px;border-radius:5px;background:var(--bg);border:1px solid var(--line);
  display:grid;place-items:center;font-style:normal;font-size:6px;font-weight:800;color:var(--mut)}
.vkd-days i.on{background:var(--cel);border-color:var(--cel);color:#04333F}
.vkd-mets{display:grid;grid-template-columns:repeat(3,1fr);gap:4px;margin-bottom:9px}
.vkd-met{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:6px}
.vkd-met b{display:block;font-size:13px;font-weight:800;letter-spacing:-.03em;line-height:1.1}
.vkd-met small{display:block;font-size:6px;font-weight:800;color:var(--mut);text-transform:uppercase;letter-spacing:.04em;margin-top:1px}
.vkd-met.g b{color:var(--ac)}
.vkd-met.c b{color:var(--cel)}
.vkd-today{display:flex;align-items:center;gap:6px;background:var(--card);border:1px solid var(--line);border-radius:14px;padding:8px;margin-bottom:7px}
.vkd-dayb{width:25px;height:25px;border-radius:8px;background:var(--pill);color:var(--ac);display:grid;place-items:center;font-size:7.5px;font-weight:800;flex:none}
.vkd-today .t{flex:1;min-width:0}
.vkd-today b{display:block;font-size:10px;font-weight:800}
.vkd-today small{display:block;font-size:7px;color:var(--mut);font-weight:600;margin-top:.5px}
.vkd-ex{display:flex;align-items:center;gap:5px;padding:5.5px 0;border-bottom:1px solid var(--line);
  width:100%;background:none;border-left:0;border-right:0;border-top:0;text-align:left;font-family:inherit;color:inherit}
.vkd-ex:last-child{border-bottom:0}
.vkd-ex .n{flex:1;min-width:0;font-size:8.5px;font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.vkd-ex .d{font-size:7px;font-weight:700;color:var(--mut);flex:none}
.vkd-tut{flex:none;font-size:6px;font-weight:800;color:var(--ac);background:var(--pill);border:0;border-radius:999px;padding:2.5px 6px;font-family:inherit;cursor:pointer}
.vkd-mt{width:20px;height:14px;border-radius:5px;background:var(--pill);color:var(--ac);font-size:5.5px;font-weight:800;display:grid;place-items:center;flex:none}

/* ===== entrenos ===== */
.vkd-rhead{display:flex;align-items:baseline;justify-content:space-between;gap:6px;margin:2px 2px 6px}
.vkd-rhead b{font-size:9px;font-weight:800}
.vkd-rhead small{font-size:6.5px;font-weight:800;color:var(--mut);flex:none}
.vkd-daycard{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:8px;margin-bottom:7px}
.vkd-daytop{display:flex;align-items:center;gap:5px;margin-bottom:5px}
.vkd-daytop .chk{width:14px;height:14px;border-radius:50%;background:var(--ac);display:grid;place-items:center;flex:none}
.vkd-daytop .chk svg{width:7px;height:7px;stroke:var(--onac);stroke-width:3.2;fill:none;stroke-linecap:round;stroke-linejoin:round}
.vkd-daytop b{font-size:9px;font-weight:800}
.vkd-daytop .sp{flex:1}
.vkd-badge2{align-self:flex-start;display:inline-block;font-size:5.5px;font-weight:800;color:var(--ac);background:var(--pill);
  border-radius:999px;padding:2px 6px;margin-bottom:5px;letter-spacing:.02em}
.vkd-daycard.dim{opacity:.9}
.vkd-daycard.dim .vkd-daytop{margin:0}
.vkd-peek{font-size:6.5px;color:var(--mut);font-weight:600;margin-top:3px}

/* ===== ejecución ===== */
.vkd-wbar{flex:none;display:flex;align-items:center;gap:6px;padding:26px 12px 7px}
.vkd-back{display:inline-flex;align-items:center;gap:2px;background:none;border:0;color:var(--mut);
  font-size:8px;font-weight:800;font-family:inherit;padding:0;cursor:pointer;flex:none}
.vkd-wbar .mid{flex:1;text-align:center;min-width:0}
.vkd-wbar .mid b{display:block;font-size:10.5px;font-weight:800;letter-spacing:-.02em}
.vkd-wbar .mid small{display:block;font-size:6px;color:var(--mut);font-weight:700;margin-top:.5px}
.vkd-progring{width:27px;height:27px;border-radius:50%;flex:none;display:grid;place-items:center;
  background:conic-gradient(var(--ac) calc(var(--p) * 1%),var(--line) 0)}
.vkd-progring span{width:21px;height:21px;border-radius:50%;background:var(--bg);display:grid;place-items:center;
  font-size:6.5px;font-weight:800;color:var(--ac)}
.vkd-excard{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:8px;margin-bottom:7px}
.vkd-extop{display:flex;align-items:center;gap:5px;margin-bottom:4px}
.vkd-extop .num{font-size:6.5px;font-weight:800;color:var(--mut)}
.vkd-extop b{font-size:10.5px;font-weight:800;letter-spacing:-.02em;flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.vkd-extop .tg{font-size:5.5px;font-weight:800;color:var(--ac);background:var(--pill);padding:1.5px 5px;border-radius:999px;flex:none}
.vkd-spec{display:inline-flex;align-items:center;font-size:6.5px;font-weight:800;color:var(--ac);
  background:var(--pill);border-radius:999px;padding:2px 6px;margin-bottom:7px}
.vkd-actions{display:grid;grid-template-columns:1fr 1.35fr auto;gap:3px;margin-bottom:2px}
.vkd-act{border:1px solid var(--line);background:var(--bg);color:var(--ink);border-radius:8px;padding:5px 3px;
  font-size:6.5px;font-weight:800;font-family:inherit;cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.vkd-act.g{background:var(--pill);border-color:transparent;color:var(--ac)}
.vkd-acc{width:100%;display:flex;align-items:center;justify-content:space-between;gap:4px;
  background:var(--bg);border:1px solid var(--line);border-radius:9px;padding:5.5px 7px;
  font-size:7px;font-weight:800;color:var(--ink);font-family:inherit;cursor:pointer;margin-top:4px;text-align:left}
.vkd-note{background:var(--pill);border-radius:8px;padding:6px 7px;font-size:7px;font-weight:600;
  color:var(--ink);line-height:1.4;margin-top:4px}
.vkd-edots{display:flex;align-items:center;justify-content:center;gap:3px;margin-top:6px}
.vkd-edots i{width:4px;height:4px;border-radius:50%;background:var(--line)}
.vkd-edots i.on{background:var(--ac);width:9px;border-radius:3px}
.vkd-serie{display:flex;align-items:center;gap:5px;border:1px solid var(--line);border-radius:10px;
  padding:5.5px 6px;margin-bottom:4px;background:var(--card)}
.vkd-serie b{font-size:7.5px;font-weight:800;flex:none}
.vkd-serie small{font-size:6.5px;font-weight:700;color:var(--mut);flex:none}
.vkd-serie.act{border-color:var(--ac);box-shadow:0 0 0 2px rgba(15,138,114,.12)}
.vkd-serie.dn{background:var(--pill);border-color:transparent}
.vkd-serie.dn b{color:var(--mut)}
.vkd-serie .ckn{width:11px;height:11px;border-radius:50%;background:var(--ac);display:grid;place-items:center;flex:none}
.vkd-serie .ckn svg{width:6px;height:6px;stroke:var(--onac);stroke-width:3.6;fill:none;stroke-linecap:round;stroke-linejoin:round}
.vkd-kg{width:34px;border:1px solid var(--line);background:var(--bg);border-radius:6px;padding:2.5px 3px;
  font-size:7.5px;font-weight:800;color:var(--ink);font-family:inherit;text-align:center;flex:none;min-width:0}
.vkd-kg::-webkit-outer-spin-button,.vkd-kg::-webkit-inner-spin-button{-webkit-appearance:none;margin:0}
.vkd-kg:focus{outline:2px solid rgba(15,138,114,.22);border-color:var(--ac)}
.vkd-mainbtn{width:100%;background:var(--ac);color:var(--onac);border:0;border-radius:12px;padding:8px;
  font-size:8.5px;font-weight:800;font-family:inherit;cursor:pointer;margin-top:5px;
  box-shadow:0 8px 18px rgba(15,138,114,.3)}
.vkd-mainbtn:active{transform:translateY(1px)}
.vkd-rest{background:var(--card);border:1px solid var(--ac);border-radius:14px;padding:9px;text-align:center;margin-top:7px;
  box-shadow:0 0 0 3px rgba(15,138,114,.1)}
.vkd-rest small{display:block;font-size:6.5px;color:var(--mut);font-weight:800;letter-spacing:.08em;text-transform:uppercase}
.vkd-rest .tmr{font-size:24px;font-weight:800;letter-spacing:-.03em;color:var(--ac);font-variant-numeric:tabular-nums;line-height:1.15}
.vkd-rest .st{display:block;font-size:6.5px;color:var(--mut);font-weight:700;margin-top:1px}
.vkd-skip{margin-top:6px;background:var(--bg);border:1px solid var(--line);border-radius:999px;padding:4.5px 9px;
  font-size:7px;font-weight:800;color:var(--ink);font-family:inherit;cursor:pointer}
.vkd-done{text-align:center;padding:24px 8px;color:var(--mut);font-size:8px;font-weight:700}
/* ===== nutrición ===== */
.vkd-scan{display:flex;align-items:center;gap:7px;width:100%;text-align:left;background:var(--card);
  border:1.5px solid var(--cel);border-radius:14px;padding:8px;margin-bottom:7px;
  font-family:inherit;color:inherit;cursor:pointer;box-shadow:0 0 0 3px rgba(42,154,214,.08)}
.vkd-scan:active{transform:translateY(1px)}
.vkd-scan .cam{width:27px;height:27px;border-radius:9px;background:var(--celsoft);color:var(--cel);display:grid;place-items:center;flex:none}
.vkd-scan .cam svg{width:13px;height:13px;stroke:currentColor;fill:none;stroke-width:1.9;stroke-linecap:round;stroke-linejoin:round}
.vkd-scan b{display:block;font-size:9px;font-weight:800}
.vkd-scan small{display:block;font-size:6.5px;color:var(--mut);font-weight:600;margin-top:.5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.vkd-scan .arr{margin-left:auto;color:var(--cel);font-weight:800;font-size:11px;flex:none}
.vkd-macros{display:grid;grid-template-columns:repeat(4,1fr);gap:3px}
.vkd-macro{background:var(--bg);border:1px solid var(--line);border-radius:9px;padding:4.5px 2px;text-align:center}
.vkd-macro b{display:block;font-size:8.5px;font-weight:800;letter-spacing:-.02em}
.vkd-macro small{font-size:5.5px;color:var(--mut);font-weight:800;text-transform:uppercase}
.vkd-meal{display:flex;align-items:flex-start;gap:5px;padding:5.5px 0;border-bottom:1px solid var(--line);
  width:100%;background:none;border-left:0;border-right:0;border-top:0;text-align:left;font-family:inherit;color:inherit;cursor:pointer}
.vkd-meal:last-child{border-bottom:0}
.vkd-meal .chk{width:13px;height:13px;border-radius:50%;border:1.5px solid var(--line);flex:none;display:grid;place-items:center;margin-top:1.5px}
.vkd-meal .chk svg{width:6px;height:6px;stroke:var(--onac);stroke-width:3.4;fill:none;stroke-linecap:round;stroke-linejoin:round;opacity:0}
.vkd-meal.on .chk{background:var(--ac);border-color:var(--ac)}
.vkd-meal.on .chk svg{opacity:1}
.vkd-meal .tx{flex:1;min-width:0;font-size:8px;font-weight:700;line-height:1.3}
.vkd-meal .tx b{display:block;font-size:6px;font-weight:800;letter-spacing:.08em;color:var(--ac);margin-bottom:1px}
.vkd-meal em{display:block;font-size:6.5px;font-style:italic;color:var(--mut);font-weight:600;margin-top:1px;line-height:1.3}
.vkd-meal.on .tx{opacity:.55}
.vkd-meal.on .tx b{opacity:1}

/* ===== progreso ===== */
.vkd-pcard{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:8px;margin-bottom:7px}
.vkd-plbl{font-size:6.5px;font-weight:800;letter-spacing:.11em;color:var(--mut);text-transform:uppercase}
.vkd-prow{display:flex;align-items:center;gap:5px;margin-top:4px}
.vkd-big{font-size:19px;font-weight:800;letter-spacing:-.04em;line-height:1.1}
.vkd-big small{font-size:8px;color:var(--mut);font-weight:700;letter-spacing:0}
.vkd-sbtn{margin-left:auto;background:var(--pill);color:var(--ac);border:0;border-radius:8px;padding:4.5px 8px;
  font-size:7px;font-weight:800;font-family:inherit;cursor:pointer;flex:none}
.vkd-sbtn.ghost{background:var(--bg);border:1px solid var(--line);color:var(--ink)}
.vkd-kg.lg{width:46px;margin-left:auto}
.vkd-wgrid{display:grid;grid-template-columns:repeat(8,1fr);gap:3px;margin:6px 0}
.vkd-wcell{aspect-ratio:1;border-radius:6px;border:1px solid var(--line);background:var(--bg);
  display:grid;place-items:center;padding:0;cursor:pointer;min-width:0}
.vkd-wcell svg{width:7px;height:7px;fill:var(--celsoft);stroke:var(--cel);stroke-width:2}
.vkd-wcell i{width:3.5px;height:3.5px;border-radius:50%;background:var(--line);display:block}
.vkd-wcell.on{background:var(--celsoft);border-color:rgba(42,154,214,.45)}
.vkd-wtxt{font-size:7px;font-weight:800;color:var(--mut)}
.vkd-wbtns{display:flex;align-items:center;gap:4px;margin-top:5px}
.vkd-wbtns .vkd-btn{margin-left:auto;padding:5px 8px;font-size:7px}
.vkd-mets.tight{margin:6px 0 0}

/* ===== IA ===== */
.vkd-iabar{flex:none;display:flex;align-items:center;gap:6px;padding:26px 12px 6px}
.vkd-avatar{width:26px;height:26px;border-radius:50%;background:linear-gradient(145deg,#12997E,#0B6B59);
  color:#fff;display:grid;place-items:center;flex:none;box-shadow:0 0 0 2px rgba(46,229,157,.18)}
.vkd-avatar svg{width:14px;height:14px;fill:currentColor}
.vkd-live{margin-left:auto;display:inline-flex;align-items:center;gap:3px;font-size:6px;font-weight:800;color:var(--ac);
  background:var(--pill);border-radius:999px;padding:2.5px 6px;flex:none}
.vkd-live i{width:4px;height:4px;border-radius:50%;background:var(--ac);display:block;animation:vkd-blink 1.8s ease-in-out infinite}
@keyframes vkd-blink{0%,100%{opacity:1}50%{opacity:.35}}
.vkd-iabody{flex:1;min-height:0;overflow-y:auto;overscroll-behavior:contain;display:flex;flex-direction:column;gap:5px;
  padding:2px 12px 6px;scrollbar-width:none}
.vkd-iabody::-webkit-scrollbar{display:none}
.vkd-bub{max-width:90%;border-radius:12px;padding:6px 7px;font-size:8px;line-height:1.4;font-weight:600}
.vkd-bub.ai{background:var(--card);border:1px solid var(--line);border-top-left-radius:4px;align-self:flex-start}
.vkd-bub.me{background:var(--ac);color:var(--onac);border-top-right-radius:4px;align-self:flex-end}
.vkd-typing{display:inline-flex;align-items:center;gap:2.5px}
.vkd-typing i{width:3px;height:3px;border-radius:50%;background:var(--mut);display:block;animation:vkd-dot 1.1s infinite}
.vkd-typing i:nth-child(2){animation-delay:.15s}
.vkd-typing i:nth-child(3){animation-delay:.3s}
@keyframes vkd-dot{0%,60%,100%{transform:translateY(0);opacity:.5}30%{transform:translateY(-2px);opacity:1}}
.vkd-sugs{display:flex;flex-wrap:wrap;gap:3px;padding:1px 0 3px}
.vkd-sug{border:1px solid var(--line);background:var(--card);color:var(--ink);border-radius:999px;
  padding:4.5px 6px;font-size:6.5px;font-weight:700;font-family:inherit;text-align:left;cursor:pointer;max-width:100%}
.vkd-sug:active{background:var(--pill)}
.vkd-inputbar{flex:none;display:flex;gap:4px;padding:0 12px 56px}
.vkd-chatinput{flex:1;min-width:0;border:1px solid var(--line);background:var(--card);color:var(--ink);
  border-radius:999px;padding:6px 9px;font-size:7.5px;font-family:inherit;font-weight:600}
.vkd-chatinput::placeholder{color:var(--mut)}
.vkd-chatinput:focus{outline:2px solid rgba(15,138,114,.2);border-color:var(--ac)}
.vkd-send{width:26px;height:26px;border-radius:50%;background:var(--ac);color:var(--onac);border:0;
  font-size:11px;font-weight:800;font-family:inherit;cursor:pointer;flex:none;display:grid;place-items:center;padding:0}

/* ===== modal tutorial ===== */
.vkd-modal{position:absolute;inset:0;z-index:80;background:rgba(5,9,8,.74);display:flex;align-items:center;justify-content:center;
  padding:12px;backdrop-filter:blur(3px);-webkit-backdrop-filter:blur(3px)}
.vkd-modal .box{width:100%;background:var(--card);border:1px solid var(--line);border-radius:14px;padding:8px;
  box-shadow:0 20px 50px rgba(0,0,0,.5)}
.vkd-modal .hd{display:flex;align-items:center;gap:4px;margin-bottom:6px}
.vkd-modal .hd b{font-size:8px;font-weight:800;flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.vkd-modal .frame{position:relative;width:100%;aspect-ratio:16/9;border-radius:8px;overflow:hidden;background:#000}
.vkd-modal iframe{position:absolute;inset:0;width:100%;height:100%;border:0}
.vkd-thumb{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
.vkd-play{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;background:linear-gradient(to top,rgba(0,0,0,.55),rgba(0,0,0,.15));border:0;cursor:pointer;width:100%;height:100%;padding:0}
.vkd-play span{width:40px;height:40px;border-radius:50%;background:rgba(8,12,10,.78);border:2px solid rgba(255,255,255,.9);display:grid;place-items:center;color:#fff;box-shadow:0 8px 20px rgba(0,0,0,.45)}
.vkd-play svg{width:16px;height:16px;fill:currentColor;margin-left:2px}
.vkd-play:active span{transform:scale(.96)}
.vkd-ytlink{display:block;margin-top:6px;text-align:center;font-size:6.5px;font-weight:700;color:var(--mut);text-decoration:none;background:none;border:0;padding:0;width:100%;font-family:inherit;cursor:pointer}
.vkd-ytlink:hover{color:var(--ac)}
.vkd-close{width:100%;margin-top:6px;background:var(--bg);border:1px solid var(--line);border-radius:9px;
  padding:5.5px;font-size:7.5px;font-weight:800;font-family:inherit;color:var(--ink);cursor:pointer}

/* ===== controles externos ===== */
.vkd-badge{margin-top:14px;display:inline-flex;align-items:center;gap:8px;padding:9px 16px;border-radius:999px;
  background:rgba(20,25,23,.82);border:1px solid rgba(46,229,157,.24);color:#eef6f3;
  font-size:11px;font-weight:600;backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);
  box-shadow:0 12px 30px rgba(0,0,0,.5);animation:vkd-pulse 2.4s ease-in-out infinite;cursor:default}
.vkd-hand{display:inline-flex;font-size:15px;line-height:1;animation:vkd-hand 1.3s ease-in-out infinite;transform-origin:50% 80%}
@keyframes vkd-hand{0%,100%{transform:translateY(0) rotate(-8deg)}50%{transform:translateY(-5px) rotate(6deg)}}
@keyframes vkd-pulse{0%,100%{box-shadow:0 12px 30px rgba(0,0,0,.5),0 0 0 0 rgba(46,229,157,.0)}50%{box-shadow:0 12px 30px rgba(0,0,0,.5),0 0 0 8px rgba(46,229,157,.08)}}
.vkd-exit{position:absolute;top:9px;right:9px;z-index:60;display:inline-flex;align-items:center;gap:4px;
  padding:6px 10px;border-radius:999px;border:1px solid rgba(255,255,255,.2);
  background:rgba(10,14,13,.72);color:#fff;font-size:9.5px;font-weight:700;cursor:pointer;font-family:inherit;
  backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px)}

@media(min-width:640px){
  .vkd{padding:72px 24px 88px}
  .vkd-wrap{gap:26px}
  .vkd-stage{max-width:320px}
  .vkd-phone{height:600px}
  .vkd-screen{font-size:11.5px}
  .vkd-h1{font-size:17px}
  .vkd-msub{font-size:9.5px}
  .vkd-status{height:30px;padding:10px 16px 0;font-size:9px}
  .vkd-header{padding:4px 14px 9px}
  .vkd-brand{font-size:13px}
  .vkd-brand .lg{width:23px;height:23px}
  .vkd-theme{width:38px;height:20px}
  .vkd-theme:after{width:15px;height:15px}
  .vkd-screen.dk .vkd-theme:after{transform:translateX(17px)}
  .vkd-icon{width:22px;height:22px}
  .vkd-prof .av{width:22px;height:22px;font-size:9.5px}
  .vkd-prof small{font-size:6.5px}
  .vkd-body{padding:0 14px 68px}
  .vkd-nav{left:10px;right:10px;bottom:9px;height:50px;border-radius:25px}
  .vkd-nav button{font-size:8px}
  .vkd-nav button svg{width:16px;height:16px}
  .vkd-h1{font-size:17px}
  .vkd-streak{padding:8px}
  .vkd-streak b{font-size:11px}
  .vkd-streak small{font-size:8px}
  .vkd-days i{width:14px;height:18px;font-size:6.5px}
  .vkd-met b{font-size:15px}
  .vkd-met small{font-size:6.5px}
  .vkd-today b{font-size:11.5px}
  .vkd-today small{font-size:8px}
  .vkd-today .vkd-btn{font-size:8.5px;padding:7px 10px}
  .vkd-ex .n{font-size:10px}
  .vkd-ex .d{font-size:8px}
  .vkd-tut{font-size:6.5px;padding:3px 7px}
  .vkd-rhead b{font-size:10.5px}
  .vkd-daytop b{font-size:10.5px}
  .vkd-daycard{padding:10px}
  .vkd-card{padding:10px}
  .vkd-wbar{padding:30px 14px 8px}
  .vkd-wbar .mid b{font-size:12px}
  .vkd-wbar .mid small{font-size:7px}
  .vkd-extop b{font-size:12px}
  .vkd-actions{gap:4px}
  .vkd-act{font-size:7.5px;padding:6px 4px}
  .vkd-acc{font-size:8px;padding:6.5px 8px}
  .vkd-serie{padding:6.5px 7px}
  .vkd-serie b{font-size:8.5px}
  .vkd-serie small{font-size:7.5px}
  .vkd-mainbtn{font-size:9.5px;padding:9px}
  .vkd-rest .tmr{font-size:28px}
  .vkd-scan b{font-size:10.5px}
  .vkd-scan small{font-size:7.5px}
  .vkd-meal .tx{font-size:9px}
  .vkd-meal .tx b{font-size:6.5px}
  .vkd-meal em{font-size:7px}
  .vkd-big{font-size:22px}
  .vkd-iabody{padding:2px 14px 6px;gap:6px}
  .vkd-bub{font-size:9px;padding:7px 8px}
  .vkd-sug{font-size:7px}
  .vkd-inputbar{padding:0 14px 60px}
  .vkd-chatinput{font-size:8.5px}
  .vkd-badge{font-size:12px;padding:9px 16px}
}
@media(prefers-reduced-motion:reduce){.vkd *{animation:none!important;transition:none!important}}`;

type Tab = "inicio" | "entrenos" | "nutricion" | "progreso" | "ia";

const DAYS = ["L", "M", "M", "J", "V", "S", "D"];

const INICIO_EJS = [
  { n: "Press Banca", d: "4×10", tut: true },
  { n: "Press Banca Inclinado", d: "4×10", tut: true },
  { n: "Cruce de poleas", d: "4×10", tut: false },
  { n: "Jalón de Tríceps", d: "4×10", tut: false },
  { n: "Press Francés", d: "4×10", tut: false },
];

const DAY1_EJS = [
  { m: "Pec", n: "Press Banca", d: "3×10 · 90s", tut: true },
  { m: "Pec", n: "Press Banca Inclinado", d: "3×10 · 90s", tut: true },
  { m: "Pec", n: "Press Banca Declinado", d: "3×10 · 90s", tut: false },
  { m: "Trí", n: "Jalón de Tríceps", d: "3×10 · 90s", tut: true },
  { m: "Trí", n: "Press Francés", d: "3×10 · 90s", tut: true },
  { m: "Trí", n: "triceps trasnuca", d: "3×10 · 90s", tut: false },
];

const SESSION_EJS = [
  "Press Banca",
  "Press Banca Inclinado",
  "Press Banca Declinado",
  "Cruce de poleas",
  "Jalón de Tríceps",
  "Press Francés",
];

const MEALS = [
  { k: "Desayuno", t: "4 huevos y un cafe", n: "" },
  { k: "Almuerzo", t: "pollo con papas y ensalada", n: "pollo a la plancha y no mucho aceite" },
  { k: "Snack", t: "2 huevos y un cafe", n: "cafe con leche y edulcorante" },
  { k: "Cena", t: "carne con ensalada de tomate y lechuga", n: "carne magra" },
];

const SUGS = [
  "¿Qué ejercicios son mejores para pecho?",
  "¿Cuánta proteína debo consumir al día?",
  "¿Cómo mejorar mi técnica en sentadilla?",
  "¿Qué comer después de entrenar?",
];

const CHAT: Record<string, string> = {
  "¿Qué ejercicios son mejores para pecho?":
    "Para pecho priorizá press banca, press inclinado con mancuernas y aperturas en polea. 3-4 series de 8-12 reps, 2 veces por semana. Clave: retracción escapular y bajar controlando.",
  "¿Cuánta proteína debo consumir al día?":
    "Apuntá a 1,6-2,2 g de proteína por kg de peso. Si pesás 70 kg son 112-154 g por día, repartidos en 4 comidas de 25-35 g: huevos, pollo, carne, yogur griego o whey.",
  "¿Cómo mejorar mi técnica en sentadilla?":
    "Pies al ancho de hombros, rodillas hacia afuera, pecho arriba y mirada al frente. Bajá hasta que el muslo quede paralelo al piso, con el peso en el medio del pie, y subí empujando el piso.",
  "¿Qué comer después de entrenar?":
    "Dentro de 1-2 h comé proteína + carbohidratos: pollo con arroz, carne con papa o un batido con banana. Apuntá a 25-40 g de proteína para arrancar la recuperación muscular.",
};

const GENERIC =
  "¡Buenísimo! Por ahora soy la demo del asistente Viking. Probá con una de las sugerencias y vas a ver cómo te respondería el coach con IA.";

const HELMET =
  "M5 13a7 7 0 0 1 14 0v3.4h-3.2V13a3.8 3.8 0 0 0-7.6 0v3.4H5zM6.4 8.6C4.4 8.1 3 6.6 3 4.9c1.9.2 3.5 1.3 4.4 2.7M17.6 8.6c2-.5 3.4-2 3.4-3.7-1.9.2-3.5 1.3-4.4 2.7";

export default function AppAlumnoDemo() {
  const [interacting, setInteracting] = useState(false);
  const [dark, setDark] = useState(false);
  const [tab, setTab] = useState<Tab>("inicio");
  const [water, setWater] = useState(4);
  const [weight, setWeight] = useState(0);
  const [wDraft, setWDraft] = useState("");
  const [editW, setEditW] = useState(false);
  const [meals, setMeals] = useState<number[]>([]);
  const [scan, setScan] = useState<"idle" | "load" | "done">("idle");
  const [session, setSession] = useState<{ day: number; ex: number; set: number } | null>(null);
  const [rest, setRest] = useState<number | null>(null);
  const [tut, setTut] = useState<string | null>(null);
  const [tutPlaying, setTutPlaying] = useState(false);
  const [notes, setNotes] = useState(false);
  const [week, setWeek] = useState(false);
  const [msgs, setMsgs] = useState([
    {
      id: 0,
      me: false,
      t: "¡Hola! Soy tu asistente de fitness. Preguntame lo que quieras sobre entrenamiento, nutrición o ejercicios.",
    },
  ]);
  const [typing, setTyping] = useState(false);
  const [draft, setDraft] = useState("");

  const chatRef = useRef<HTMLDivElement | null>(null);
  const idRef = useRef(1);
  const chatT = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scanT = useRef<ReturnType<typeof setTimeout> | null>(null);

  const toggleMeal = (i: number) =>
    setMeals((m) => (m.includes(i) ? m.filter((x) => x !== i) : [...m, i]));

  const scanFood = () => {
    if (scan === "load") return;
    setScan("load");
    if (scanT.current) clearTimeout(scanT.current);
    scanT.current = setTimeout(() => setScan("done"), 1400);
  };

  const saveWeight = () => {
    const v = parseFloat(wDraft.replace(",", "."));
    if (!Number.isNaN(v) && v > 0) setWeight(Math.round(v * 10) / 10);
    setEditW(false);
  };

  const startSession = (day: number) => {
    setSession({ day, ex: 0, set: 0 });
    setRest(null);
    setNotes(false);
    setWeek(false);
    setTut(null);
    setTutPlaying(false);
  };

  const endRest = () => {
    setSession((s) => {
      if (!s) return null;
      if (s.set >= 3) return s.ex >= SESSION_EJS.length - 1 ? null : { ...s, ex: s.ex + 1, set: 0 };
      return s;
    });
    setRest(null);
  };

  const finishSerie = () => {
    if (!session || session.set >= 3 || rest !== null) return;
    setSession({ ...session, set: session.set + 1 });
    setRest(90);
  };

  const nextEx = () => {
    setSession((s) => (s ? (s.ex >= SESSION_EJS.length - 1 ? s : { ...s, ex: s.ex + 1, set: 0 }) : s));
    setRest(null);
    setNotes(false);
    setWeek(false);
  };

  const send = (text: string) => {
    const t = text.trim();
    if (!t || typing) return;
    setDraft("");
    idRef.current += 1;
    setMsgs((m) => [...m, { id: idRef.current, me: true, t }]);
    setTyping(true);
    if (chatT.current) clearTimeout(chatT.current);
    chatT.current = setTimeout(() => {
      setTyping(false);
      idRef.current += 1;
      setMsgs((m) => [...m, { id: idRef.current, me: false, t: CHAT[t] ?? GENERIC }]);
    }, 1000);
  };

  useEffect(() => {
    if (rest === null) return;
    if (rest > 0) {
      const t = setTimeout(() => setRest((r) => (r === null ? null : r - 1)), 1000);
      return () => clearTimeout(t);
    }
    const t = setTimeout(() => endRest(), 600);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rest]);

  useEffect(() => {
    const el = chatRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [msgs, typing, tab]);

  useEffect(
    () => () => {
      if (chatT.current) clearTimeout(chatT.current);
      if (scanT.current) clearTimeout(scanT.current);
    },
    []
  );

  const fmt = (s: number) =>
    `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;

  const totalSeries = SESSION_EJS.length * 3;
  const doneSeries = session ? session.ex * 3 + Math.min(session.set, 3) : 0;
  const pct = Math.round((doneSeries / totalSeries) * 100);

  return (
    <section className="vkd relative overflow-hidden" id="demo-app">
      <style dangerouslySetInnerHTML={{ __html: DEMO_CSS }} />

      <div className="vkd-wrap">
        <div className="vkd-head">
          <h2 className="vkd-title">
            Cómo lo recibiría <span>tu alumno</span>
          </h2>
        </div>

        <div className="vkd-stage">
          <div className={`vkd-phone${interacting ? " on" : ""}`}>
            <div className={`vkd-screen${dark ? " dk" : ""}`}>
              {session ? (
                <>
                  <div className="vkd-wbar">
                    <button
                      type="button"
                      className="vkd-back"
                      onClick={() => {
                        setSession(null);
                        setRest(null);
                        setNotes(false);
                        setWeek(false);
                      }}
                    >
                      ← Salir
                    </button>
                    <div className="mid">
                      <b>Día {session.day}</b>
                      <small>
                        Semana 1/4 · {doneSeries}/{totalSeries} series
                      </small>
                    </div>
                    <span className="vkd-progring" style={{ "--p": pct } as CSSProperties}>
                      <span>{pct}%</span>
                    </span>
                  </div>
                  <div className="vkd-body">
                    <div className="vkd-excard">
                      <div className="vkd-extop">
                        <span className="num">
                          {session!.ex + 1}/{SESSION_EJS.length}
                        </span>
                        <b>{SESSION_EJS[session!.ex]}</b>
                        <span className="tg">Pecho</span>
                      </div>
                      <div className="vkd-spec">3×10 · 90s</div>

                      <div className="vkd-actions">
                        <button
                          type="button"
                          className="vkd-act g"
                          onClick={() => setTut(SESSION_EJS[session!.ex])}
                        >
                          Tutorial
                        </button>
                        <button type="button" className="vkd-act" onClick={() => setNotes((n) => !n)}>
                          ⓘ Indicaciones del ejercicio
                        </button>
                        <button type="button" className="vkd-act" onClick={nextEx}>
                          Próximo →
                        </button>
                      </div>

                      {notes && (
                        <div className="vkd-note">
                          Retracción escapular firme, bajá controlando 2 segundos hasta rozar el pecho y subí
                          explosivo sin despegar glúteos.
                        </div>
                      )}

                      <button type="button" className="vkd-acc" onClick={() => setWeek((w) => !w)}>
                        Indicaciones de esta semana <span aria-hidden="true">{week ? "⌃" : "⌄"}</span>
                      </button>

                      {week && (
                        <div className="vkd-note">
                          Semana 1: priorizá técnica perfecta y dejá 2 repeticiones en reserva (RIR 2).
                        </div>
                      )}

                      <div className="vkd-edots" aria-hidden="true">
                        {SESSION_EJS.map((_, i) => (
                          <i key={i} className={i === session!.ex ? "on" : ""} />
                        ))}
                      </div>
                    </div>

                    <span className="vkd-lbl">Series</span>
                    {[0, 1, 2].map((i) => {
                      const done = i < session!.set;
                      const act = i === session!.set && rest === null;
                      return (
                        <div className={`vkd-serie${done ? " dn" : ""}${act ? " act" : ""}`} key={i}>
                          {done && (
                            <span className="ckn">
                              <svg viewBox="0 0 12 12" aria-hidden="true">
                                <path d="M2.5 6.4l2.2 2.2L9.5 3.6" />
                              </svg>
                            </span>
                          )}
                          <b>Serie {i + 1}</b>
                          <small>· 10 reps</small>
                          <span className="vkd-sp" />
                          <input
                            className="vkd-kg"
                            defaultValue="40"
                            inputMode="numeric"
                            aria-label={`Peso en kg de la serie ${i + 1}`}
                          />
                          <small>kg</small>
                        </div>
                      );
                    })}

                    {session!.set < 3 && rest === null && (
                      <button type="button" className="vkd-mainbtn" onClick={finishSerie}>
                        Finalizar serie {session!.set + 1}
                      </button>
                    )}
                    {rest !== null && (
                      <div className="vkd-rest">
                        <small>Descanso</small>
                        <div className="tmr">{fmt(rest)}</div>
                        <span className="st">Serie {Math.min(session!.set, 3)} de 3 completada</span>
                        <button type="button" className="vkd-skip" onClick={endRest}>
                          Saltar descanso →
                        </button>
                      </div>
                    )}
                    {session!.set >= 3 && rest === null && (
                      <div className="vkd-done">Ejercicio completado ✓</div>
                    )}
                  </div>
                </>
              ) : (
                <>
                  {tab !== "ia" && (
                    <>
                      <div className="vkd-status">
                        <span>9:41</span>
                        <span className="sb">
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

                      <div className="vkd-header">
                        <span className="vkd-brand">
                          <span className="lg">
                            <svg viewBox="0 0 24 24" aria-hidden="true">
                              <path d={HELMET} />
                            </svg>
                          </span>
                          Viking
                        </span>
                        <span className="vkd-hdr-r">
                          <button
                            type="button"
                            className="vkd-theme"
                            aria-label="Cambiar entre modo claro y oscuro"
                            aria-pressed={dark}
                            onClick={() => setDark((d) => !d)}
                          >
                            <svg viewBox="0 0 24 24" aria-hidden="true">
                              <circle cx="12" cy="12" r="4.2" />
                              <path d="M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.4 1.4M17.6 17.6L19 19M19 5l-1.4 1.4M6.4 17.6L5 19" />
                            </svg>
                            <svg viewBox="0 0 24 24" aria-hidden="true">
                              <path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z" />
                            </svg>
                          </button>
                          <button type="button" className="vkd-icon" aria-label="Calendario">
                            <svg viewBox="0 0 24 24" aria-hidden="true">
                              <rect x="3.5" y="5" width="17" height="15" rx="2.5" />
                              <path d="M3.5 9.5h17M8 3v4M16 3v4" />
                            </svg>
                          </button>
                          <span className="vkd-prof">
                            <span className="av">F</span>
                            <small>Perfil</small>
                          </span>
                        </span>
                      </div>
                    </>
                  )}

                  {tab === "ia" ? (
                    <>
                      <div className="vkd-iabar">
                        <button
                          type="button"
                          className="vkd-back"
                          onClick={() => setTab("inicio")}
                          aria-label="Volver a Inicio"
                        >
                          ‹
                        </button>
                        <span className="vkd-avatar">
                          <svg viewBox="0 0 24 24" aria-hidden="true">
                            <path d={HELMET} />
                          </svg>
                        </span>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <b
                            style={{
                              display: "block",
                              fontSize: 10,
                              fontWeight: 800,
                              letterSpacing: "-.02em",
                            }}
                          >
                            Asistente Viking
                          </b>
                          <small
                            style={{
                              display: "block",
                              fontSize: 6,
                              color: "var(--mut)",
                              fontWeight: 700,
                            }}
                          >
                            Groq IA
                          </small>
                        </div>
                        <span className="vkd-live">
                          <i />
                          IA
                        </span>
                      </div>

                      <div className="vkd-iabody" ref={chatRef}>
                        {msgs.map((m) => (
                          <div key={m.id} className={`vkd-bub ${m.me ? "me" : "ai"}`}>
                            {m.t}
                          </div>
                        ))}
                        {typing && (
                          <div className="vkd-bub ai">
                            <span className="vkd-typing" aria-label="Escribiendo">
                              <i />
                              <i />
                              <i />
                            </span>{" "}
                            Escribiendo...
                          </div>
                        )}

                        <span className="vkd-lbl" style={{ marginTop: 2 }}>
                          Sugerencias
                        </span>
                        <div className="vkd-sugs">
                          {SUGS.map((s) => (
                            <button type="button" key={s} className="vkd-sug" onClick={() => send(s)}>
                              {s}
                            </button>
                          ))}
                        </div>
                      </div>

                      <form
                        className="vkd-inputbar"
                        onSubmit={(e) => {
                          e.preventDefault();
                          send(draft);
                        }}
                      >
                        <input
                          className="vkd-chatinput"
                          value={draft}
                          onChange={(e) => setDraft(e.target.value)}
                          placeholder="Escribí tu consulta..."
                          aria-label="Mensaje para el asistente"
                        />
                        <button type="submit" className="vkd-send" aria-label="Enviar mensaje">
                          ↑
                        </button>
                      </form>
                    </>
                  ) : (
                    <div className="vkd-body">
                      {tab === "inicio" && (
                        <>
                          <div className="vkd-h1">Hola, Fausti</div>
                          <p className="vkd-msub">sábado, 12 de diciembre</p>

                          <div className="vkd-streak">
                            <span className="vkd-flame">
                              <svg viewBox="0 0 24 24" aria-hidden="true">
                                <path d="M13 2c.4 3.2 2.2 4.6 3.6 6.3A8.6 8.6 0 0 1 19 14a7 7 0 0 1-14 0c0-2.6 1.2-4.4 2.6-6C8.9 6.4 10 5 10 2.5c1.2.6 2.2 1.6 3 3.4z" />
                              </svg>
                            </span>
                            <div>
                              <b>1 día de racha</b>
                              <small>¡Seguí así!</small>
                            </div>
                            <span className="vkd-days">
                              {DAYS.map((d, i) => (
                                <i key={i} className={i === 5 ? "on" : ""}>
                                  {d}
                                </i>
                              ))}
                            </span>
                          </div>

                          <div className="vkd-mets">
                            <div className="vkd-met g">
                              <b>5</b>
                              <small>Entrenos/sem</small>
                            </div>
                            <div className="vkd-met">
                              <b>{weight}kg</b>
                              <small>Peso actual</small>
                            </div>
                            <div className="vkd-met c">
                              <b>{water}</b>
                              <small>Vasos hoy</small>
                            </div>
                          </div>

                          <div className="vkd-secrow">
                            <span className="vkd-lbl">Entreno de hoy</span>
                            <button type="button" className="vkd-link" onClick={() => setTab("entrenos")}>
                              Ver todos
                            </button>
                          </div>
                          <div className="vkd-today">
                            <span className="vkd-dayb">D2</span>
                            <div className="t">
                              <b>Día 2</b>
                              <small>Sabado · Semana 1/4</small>
                            </div>
                            <button type="button" className="vkd-btn" onClick={() => startSession(2)}>
                              Comenzar →
                            </button>
                          </div>

                          <div className="vkd-card">
                            {INICIO_EJS.map((e) => (
                              <div className="vkd-ex" key={e.n}>
                                <span className="n">{e.n}</span>
                                <span className="d">{e.d}</span>
                                {e.tut && (
                                  <button type="button" className="vkd-tut" onClick={() => { setTut(e.n); setTutPlaying(false); }}>
                                    Tutorial
                                  </button>
                                )}
                              </div>
                            ))}
                          </div>
                        </>
                      )}

                      {tab === "entrenos" && (
                        <>
                          <div className="vkd-h1">Mis Entrenos</div>
                          <p className="vkd-msub">2 rutina(s)</p>

                          <div className="vkd-rhead">
                            <b>Rutina para Martin julio</b>
                            <small>Semana 1/4</small>
                          </div>

                          <div className="vkd-daycard">
                            <div className="vkd-daytop">
                              <span className="chk">
                                <svg viewBox="0 0 12 12" aria-hidden="true">
                                  <path d="M2.5 6.4l2.2 2.2L9.5 3.6" />
                                </svg>
                              </span>
                              <b>Día 1 · Lunes</b>
                              <span className="sp" />
                              <button type="button" className="vkd-btn" onClick={() => startSession(1)}>
                                Comenzar
                              </button>
                            </div>
                            <span className="vkd-badge2">Semana 1 completada</span>
                            <div>
                              {DAY1_EJS.map((e) => (
                                <div className="vkd-ex" key={e.n}>
                                  <span className="vkd-mt">{e.m}</span>
                                  <span className="n">{e.n}</span>
                                  <span className="d">{e.d}</span>
                                  {e.tut && (
                                    <button type="button" className="vkd-tut" onClick={() => { setTut(e.n); setTutPlaying(false); }}>
                                      Tutorial
                                    </button>
                                  )}
                                </div>
                              ))}
                            </div>
                          </div>

                          <div className="vkd-daycard dim">
                            <div className="vkd-daytop">
                              <span className="vkd-dayb" style={{ width: 20, height: 20, fontSize: 6.5 }}>
                                D2
                              </span>
                              <b>Día 2 · Sabado</b>
                              <span className="sp" />
                              <button type="button" className="vkd-btn" onClick={() => startSession(2)}>
                                Comenzar
                              </button>
                            </div>
                            <p className="vkd-peek">Pecho y tríceps · Semana 1/4</p>
                          </div>
                        </>
                      )}
                      {tab === "nutricion" && (
                        <>
                          <div className="vkd-h1">Mi Nutrición</div>
                          <p className="vkd-msub">Volumen Martin</p>

                          <button type="button" className="vkd-scan" onClick={scanFood}>
                            <span className="cam">
                              <svg viewBox="0 0 24 24" aria-hidden="true">
                                <path d="M4 8.5A2.5 2.5 0 0 1 6.5 6h1.1l1-1.7h4.8l1 1.7h1.1A2.5 2.5 0 0 1 18 8.5v7A2.5 2.5 0 0 1 15.5 18h-9A2.5 2.5 0 0 1 4 15.5z" />
                                <circle cx="10" cy="12" r="2.5" />
                              </svg>
                            </span>
                            <span style={{ flex: 1, minWidth: 0 }}>
                              <b>
                                {scan === "load"
                                  ? "Escaneando..."
                                  : scan === "done"
                                    ? "Comida detectada"
                                    : "Escanear mi comida"}
                              </b>
                              <small>
                                {scan === "done"
                                  ? "Pechuga, arroz y verduras"
                                  : "Identifica calorías y macros de tu plato"}
                              </small>
                            </span>
                            <span className="arr" aria-hidden="true">
                              {scan === "load" ? "…" : "→"}
                            </span>
                          </button>

                          {scan === "done" && (
                            <div className="vkd-card">
                              <div className="vkd-macros">
                                <div className="vkd-macro">
                                  <b>620</b>
                                  <small>kcal</small>
                                </div>
                                <div className="vkd-macro">
                                  <b>48g</b>
                                  <small>Prot</small>
                                </div>
                                <div className="vkd-macro">
                                  <b>65g</b>
                                  <small>Carb</small>
                                </div>
                                <div className="vkd-macro">
                                  <b>16g</b>
                                  <small>Grasas</small>
                                </div>
                              </div>
                            </div>
                          )}

                          <div className="vkd-secrow">
                            <span className="vkd-lbl">Lunes</span>
                            <span style={{ fontSize: 6.5, fontWeight: 800, color: "var(--mut)" }}>
                              {meals.length}/4 completadas
                            </span>
                          </div>

                          <div className="vkd-card">
                            {MEALS.map((m, i) => (
                              <button
                                type="button"
                                key={m.k}
                                className={`vkd-meal${meals.includes(i) ? " on" : ""}`}
                                onClick={() => toggleMeal(i)}
                                aria-pressed={meals.includes(i)}
                              >
                                <span className="chk">
                                  <svg viewBox="0 0 12 12" aria-hidden="true">
                                    <path d="M2.5 6.4l2.2 2.2L9.5 3.6" />
                                  </svg>
                                </span>
                                <span className="tx">
                                  <b>{m.k}</b>
                                  {m.t}
                                  {m.n && <em>{m.n}</em>}
                                </span>
                              </button>
                            ))}
                          </div>
                        </>
                      )}
                      {tab === "progreso" && (
                        <>
                          <div className="vkd-h1">Mi Progreso</div>
                          <p className="vkd-msub">Seguí tu evolución día a día.</p>

                          <div className="vkd-pcard">
                            <div className="vkd-plbl">Peso corporal</div>
                            <div className="vkd-prow">
                              <span className="vkd-big">
                                {weight}
                                <small> kg</small>
                              </span>
                              {editW ? (
                                <>
                                  <input
                                    className="vkd-kg lg"
                                    value={wDraft}
                                    onChange={(e) => setWDraft(e.target.value)}
                                    inputMode="decimal"
                                    placeholder="0"
                                    aria-label="Nuevo peso en kg"
                                    onKeyDown={(e) => {
                                      if (e.key === "Enter") saveWeight();
                                    }}
                                  />
                                  <button type="button" className="vkd-sbtn" onClick={saveWeight}>
                                    Guardar
                                  </button>
                                </>
                              ) : (
                                <button
                                  type="button"
                                  className="vkd-sbtn"
                                  onClick={() => {
                                    setEditW(true);
                                    setWDraft(weight ? String(weight) : "");
                                  }}
                                >
                                  Actualizar
                                </button>
                              )}
                            </div>
                          </div>

                          <div className="vkd-pcard">
                            <div className="vkd-plbl">Agua diaria</div>
                            <div className="vkd-wgrid">
                              {Array.from({ length: 8 }).map((_, i) => (
                                <button
                                  key={i}
                                  type="button"
                                  className={`vkd-wcell${i < water ? " on" : ""}`}
                                  onClick={() => setWater(i < water ? i : i + 1)}
                                  aria-label={`Vaso ${i + 1}`}
                                >
                                  {i < water ? (
                                    <svg viewBox="0 0 24 24" aria-hidden="true">
                                      <path d="M12 3c3 4 6 7 6 11a6 6 0 0 1-12 0c0-4 3-7 6-11z" />
                                    </svg>
                                  ) : (
                                    <i />
                                  )}
                                </button>
                              ))}
                            </div>
                            <span className="vkd-wtxt">
                              {water}/8 vasos · {water * 250}ml / 2000ml
                            </span>
                            <div className="vkd-wbtns">
                              <button
                                type="button"
                                className="vkd-sbtn ghost"
                                onClick={() => setWater((w) => Math.max(0, w - 1))}
                              >
                                -1
                              </button>
                              <button
                                type="button"
                                className="vkd-btn"
                                onClick={() => setWater((w) => Math.min(8, w + 1))}
                              >
                                +1 Vaso
                              </button>
                            </div>
                          </div>

                          <div className="vkd-pcard">
                            <div className="vkd-plbl">Entreno</div>
                            <div className="vkd-mets tight">
                              <div className="vkd-met g">
                                <b>5</b>
                                <small>Esta semana</small>
                              </div>
                              <div className="vkd-met">
                                <b>28</b>
                                <small>Totales</small>
                              </div>
                              <div className="vkd-met c">
                                <b>1</b>
                                <small>Días racha</small>
                              </div>
                            </div>
                          </div>
                        </>
                      )}
                    </div>
                  )}

                  <nav className="vkd-nav" aria-label="Demo de la app del alumno">
                    <button
                      type="button"
                      className={tab === "inicio" ? "on" : ""}
                      onClick={() => setTab("inicio")}
                      aria-current={tab === "inicio" ? "page" : undefined}
                    >
                      <svg viewBox="0 0 24 24" aria-hidden="true">
                        <path d="M4 11l8-6.5L20 11v8.5a1 1 0 0 1-1 1h-4.5v-6h-5v6H5a1 1 0 0 1-1-1z" />
                      </svg>
                      Inicio
                    </button>
                    <button
                      type="button"
                      className={tab === "entrenos" ? "on" : ""}
                      onClick={() => setTab("entrenos")}
                      aria-current={tab === "entrenos" ? "page" : undefined}
                    >
                      <svg viewBox="0 0 24 24" aria-hidden="true">
                        <path d="M3 12h2m14 0h2M6 8v8M18 8v8M8.5 6v12M15.5 6v12M8.5 12h7" />
                      </svg>
                      Entrenos
                    </button>
                    <button
                      type="button"
                      className={tab === "nutricion" ? "on" : ""}
                      onClick={() => setTab("nutricion")}
                      aria-current={tab === "nutricion" ? "page" : undefined}
                    >
                      <svg viewBox="0 0 24 24" aria-hidden="true">
                        <path d="M12 8.5c-1-1.6-2.6-2.2-4.2-1.7C5.7 7.5 5 9.8 5.8 12.7c.9 3.2 2.7 6 4.4 6.2.8.1 1.2-.4 1.8-.4s1 .5 1.8.4c1.7-.2 3.5-3 4.4-6.2.8-2.9.1-5.2-2-5.9-1.6-.5-3.2.1-4.2 1.7zM12 8.5c0-1.6.7-3 2-3.8" />
                      </svg>
                      Nutrición
                    </button>
                    <button
                      type="button"
                      className={tab === "progreso" ? "on" : ""}
                      onClick={() => setTab("progreso")}
                      aria-current={tab === "progreso" ? "page" : undefined}
                    >
                      <svg viewBox="0 0 24 24" aria-hidden="true">
                        <path d="M4 20h16M7 17v-6M12 17V6M17 17v-9" />
                      </svg>
                      Progreso
                    </button>
                    <button
                      type="button"
                      className={tab === "ia" ? "on" : ""}
                      onClick={() => setTab("ia")}
                      aria-current={tab === "ia" ? "page" : undefined}
                    >
                      <img src="/vikingIA.png" alt="" />
                      IA
                    </button>
                  </nav>
                </>
              )}
              {tut && (
                <div className="vkd-modal" role="dialog" aria-modal="true" aria-label={`Tutorial — ${tut}`}>
                  <div className="box">
                    <div className="hd">
                      <b>Tutorial — {tut}</b>
                      <button
                        type="button"
                        className="vkd-back"
                        onClick={() => { setTut(null); setTutPlaying(false); }}
                        aria-label="Cerrar tutorial"
                      >
                        ✕
                      </button>
                    </div>
                    <div className="frame">
                      {tutPlaying ? (
                        <iframe
                          src="https://www.youtube.com/embed/TAH8RxOS0VI?autoplay=1&playsinline=1&rel=0&modestbranding=1&color=white"
                          title={`Tutorial — ${tut}`}
                          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                          allowFullScreen
                        />
                      ) : (
                        <>
                          <img
                            src="https://i.ytimg.com/vi/TAH8RxOS0VI/hqdefault.jpg"
                            alt=""
                            className="vkd-thumb"
                            loading="lazy"
                          />
                          <button
                            type="button"
                            className="vkd-play"
                            onClick={() => setTutPlaying(true)}
                            aria-label="Reproducir tutorial"
                          >
                            <span>
                              <svg viewBox="0 0 24 24" aria-hidden="true">
                                <path d="M8 5.5v13l11-6.5L8 5.5z" />
                              </svg>
                            </span>
                          </button>
                        </>
                      )}
                    </div>
                    <button
                      type="button"
                      className="vkd-ytlink"
                      onClick={() => window.open("https://youtu.be/TAH8RxOS0VI?si=xp4Ey9FVS4RANwMp", "_blank", "noopener,noreferrer")}
                    >
                      Abrir en YouTube ↗
                    </button>
                    <button type="button" className="vkd-close" onClick={() => { setTut(null); setTutPlaying(false); }}>
                      Cerrar
                    </button>
                  </div>
                </div>
              )}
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
              <button
                type="button"
                className="vkd-exit"
                onClick={() => {
                  setInteracting(false);
                  setTut(null);
                  setTutPlaying(false);
                }}
              >
                Salir ✕
              </button>
            )}
          </div>

          {!interacting && (
            <div className="vkd-badge" aria-hidden="true">
              <span className="vkd-hand">👆</span>
              <span>Usá este celular para navegar la app</span>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
