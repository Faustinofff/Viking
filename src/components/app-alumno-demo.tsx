"use client";

import { useEffect, useRef } from "react";

const DEMO_CSS = `
.vkd{--pg:#09090a;--pgtxt:#f4f4f5;--pgmut:#9a9aa1;--accp:#12a082;
  background:var(--pg);color:var(--pgtxt);padding:72px 16px 80px;font-family:-apple-system,BlinkMacSystemFont,"Inter","Segoe UI",Roboto,sans-serif}
.vkd *{box-sizing:border-box;-webkit-tap-highlight-color:transparent}
.vkd-wrap{max-width:1120px;margin:0 auto;display:flex;flex-direction:column;align-items:center;gap:40px}
.vkd-title{font-size:clamp(28px,4.4vw,52px);line-height:1.08;letter-spacing:-.02em;margin:0;font-weight:800;text-align:center;text-wrap:balance;padding:0 16px}
.vkd-title span{color:#1fc4a2}
.vkd-stage{--ph-w:390px;--ph-h:812px;--ph-scale:1;width:calc(var(--ph-w) * var(--ph-scale));height:calc(var(--ph-h) * var(--ph-scale));display:flex;align-items:flex-start;justify-content:center}

/* ---------- teléfono ---------- */
.vkd .ph{position:relative;width:390px;height:812px;border-radius:52px;padding:11px;background:#16161a;flex:none;
  transform:scale(var(--ph-scale));transform-origin:top center;
  box-shadow:0 0 0 2px #2a2a30,0 40px 90px rgba(0,0,0,.6),0 0 90px rgba(18,160,130,.16)}
.vkd .ph:before{content:"";position:absolute;top:19px;left:50%;transform:translateX(-50%);width:104px;height:28px;border-radius:20px;background:#000;z-index:60}
.vkd .app{position:relative;width:100%;height:100%;border-radius:42px;overflow:hidden;
  --bg:#111112;--card:#1f1e1f;--card2:#282829;--line:rgba(255,255,255,.07);--tx:#f2f2f3;--mu:#8e8e93;--ac:#12a082;--act:#22c3a2;--acs:rgba(18,160,130,.2);
  --nav:rgba(34,34,36,.82);--shade:rgba(0,0,0,.62);--blue:#34a8dc;--done:rgba(18,160,130,.2);
  background:var(--bg);color:var(--tx);font-size:14px;transition:background .25s,color .25s}
.vkd .app.light{--bg:#f2f4f5;--card:#fff;--card2:#f1f3f4;--line:rgba(0,0,0,.08);--tx:#14181b;--mu:#6d7378;--ac:#0f9279;--act:#0c8a72;--acs:rgba(15,146,121,.14);
  --nav:rgba(255,255,255,.88);--shade:rgba(15,20,22,.45);--blue:#2a8fc2;--done:rgba(15,146,121,.14)}
.vkd .app *{font-family:inherit}
.vkd .statusb{position:absolute;top:0;left:0;right:0;height:46px;display:flex;justify-content:space-between;align-items:center;padding:6px 26px 0;font:600 14px system-ui;z-index:50;pointer-events:none;color:var(--tx)}
.vkd .statusb em{font-style:normal;font-size:12px;opacity:.9}
.vkd .hdr{position:absolute;top:0;left:0;right:0;height:112px;padding:42px 18px 0;display:flex;align-items:center;gap:10px;background:var(--bg);border-bottom:1px solid var(--line);z-index:20}
.vkd .hdr img{width:46px;height:49px;border-radius:11px;object-fit:cover;background:#000}
.vkd .hdr .nm{font-weight:700;font-size:17px;margin-left:6px;flex:1}
.vkd .sw{width:44px;height:24px;border-radius:14px;background:var(--card2);border:1px solid var(--line);position:relative;cursor:pointer;flex:none}
.vkd .sw:after{content:"";position:absolute;top:2px;left:2px;width:18px;height:18px;border-radius:50%;background:var(--tx);transition:transform .2s;opacity:.92}
.vkd .app.light .sw{background:var(--ac)}
.vkd .app.light .sw:after{transform:translateX(20px);background:#fff}
.vkd .ico{width:22px;height:22px;stroke:var(--mu);fill:none;stroke-width:1.6;stroke-linecap:round;stroke-linejoin:round}
.vkd .hb{background:none;border:0;padding:4px;display:grid;place-items:center;cursor:default}
.vkd .prf{display:flex;flex-direction:column;align-items:center;gap:1px;font-size:9px;color:var(--mu)}
.vkd .prf b{width:32px;height:32px;border-radius:50%;background:var(--acs);color:var(--act);display:grid;place-items:center;font-size:14px;font-weight:600}
.vkd .view{position:absolute;top:112px;left:0;right:0;bottom:0;overflow-y:auto;padding:22px 18px 130px;scrollbar-width:none;display:none}
.vkd .view::-webkit-scrollbar{display:none}
.vkd .view.on{display:block;animation:vkin .28s ease}
@keyframes vkin{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}
.vkd h3.t{font-size:25px;margin:0 0 4px;font-weight:700;letter-spacing:-.01em}
.vkd .sub{color:var(--mu);font-size:14px;margin:0 0 20px}
.vkd .card{background:var(--card);border:1px solid var(--line);border-radius:18px;padding:16px;margin-bottom:14px}
.vkd .lbl{font-size:12.5px;letter-spacing:.09em;font-weight:700;color:var(--mu);text-transform:uppercase}
.vkd .row{display:flex;align-items:center}
.vkd .sp{flex:1}
.vkd .link{color:var(--act);font-size:13px;font-weight:500;background:none;border:0;padding:0;cursor:pointer}
.vkd .btn{background:var(--ac);color:#fff;border:0;border-radius:13px;font-weight:700;font-size:16px;padding:0 18px;height:52px;width:100%;cursor:pointer;transition:transform .1s,filter .15s}
.vkd .btn:active{transform:scale(.98)}
.vkd .btn.sm{height:34px;width:auto;font-size:13px;border-radius:9px;padding:0 14px}
.vkd .btn.ghost{background:none;color:var(--mu);font-weight:500;height:36px;margin-top:6px}
.vkd .pill{display:inline-block;border:1px solid var(--line);color:var(--mu);border-radius:20px;padding:3px 11px;font-size:12px}
.vkd .tag{border:1px solid var(--ac);color:var(--act);background:var(--acs);border-radius:8px;padding:4px 10px;font-size:11.5px;font-weight:600;cursor:pointer;display:inline-flex;gap:5px;align-items:center}
.vkd .tag.s{padding:2px 8px;font-size:10px}
/* inicio */
.vkd .week{display:flex;justify-content:space-between;margin-top:14px}
.vkd .week i{width:34px;height:34px;border-radius:50%;border:1.5px solid var(--line);display:grid;place-items:center;font:500 12px system-ui;font-style:normal;color:var(--mu)}
.vkd .week i.t{background:var(--ac);border-color:var(--ac);color:#fff;font-weight:700}
.vkd .week i.r{border-color:var(--act);color:var(--act)}
.vkd .scan{display:flex;gap:12px;align-items:center;cursor:pointer}
.vkd .scan .ib{width:44px;height:44px;border-radius:12px;background:var(--acs);display:grid;place-items:center}
.vkd .scan .ib .ico{stroke:var(--act)}
.vkd .scan b{font-size:14.5px}.vkd .scan small{display:block;color:var(--mu);font-size:12px;margin-top:2px}
.vkd .beta{background:var(--acs);color:var(--act);border-radius:6px;padding:1px 6px;font-size:10px;margin-left:6px;font-weight:600}
.vkd .stats{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin-bottom:22px}
.vkd .stats div{background:var(--card);border:1px solid var(--line);border-radius:16px;padding:16px 6px 14px;text-align:center}
.vkd .stats b{display:block;font-size:24px;color:var(--act)}
.vkd .stats b.n{color:var(--tx)}
.vkd .stats small{color:var(--mu);font-size:11.5px;display:block;margin-top:3px;line-height:1.25}
.vkd .ex{display:flex;align-items:center;gap:8px;background:var(--card2);border-radius:10px;padding:10px 12px;margin-top:6px;font-size:14px}
.vkd .ex .sp{flex:1}.vkd .ex .m{font-size:11px;color:var(--mu);width:22px}.vkd .ex .d{color:var(--mu);font-size:12.5px}
.vkd .meal{display:flex;gap:10px;align-items:center;font-size:15px;padding:9px 4px;cursor:pointer}
.vkd .ck{width:20px;height:20px;border-radius:50%;border:1.6px solid var(--mu);flex:none;display:grid;place-items:center;transition:.15s}
.vkd .ck.on{background:var(--ac);border-color:var(--ac)}
.vkd .ck.on:after{content:"";width:5px;height:9px;border:solid #fff;border-width:0 2px 2px 0;transform:rotate(45deg) translate(-1px,-1px)}
/* entrenos */
.vkd .dia{background:var(--card);border:1px solid var(--line);border-radius:18px;padding:14px;margin-bottom:14px}
.vkd .dia h4{margin:0;font-size:18px}.vkd .dia small{color:var(--mu);font-size:13px}
.vkd .dia .ck{width:22px;height:22px}
.vkd .sess{border-color:rgba(18,160,130,.5);background:linear-gradient(0deg,var(--card),var(--card))}
/* sesión */
.vkd .sess-top{position:absolute;top:112px;left:0;right:0;z-index:15;background:var(--bg);padding:10px 14px 0}
.vkd .sess-top .a{font-size:13px;color:var(--mu);background:none;border:0;cursor:pointer;padding:0}
.vkd .sess-top .c{text-align:center;font-weight:600;font-size:14px;flex:1;line-height:1.25}
.vkd .sess-top .c small{color:var(--mu);font-weight:400;font-size:11.5px}
.vkd .sess-top .c u{color:var(--act);cursor:pointer}
.vkd .ring{width:32px;height:32px;border-radius:50%;display:grid;place-items:center;font-size:9px;font-weight:700;background:conic-gradient(var(--ac) calc(var(--p,0)*1%),var(--line) 0)}
.vkd .ring span{width:26px;height:26px;border-radius:50%;background:var(--bg);display:grid;place-items:center}
.vkd .bar{height:5px;background:var(--line);border-radius:3px;margin:10px 0 0;overflow:hidden}
.vkd .bar i{display:block;height:100%;background:var(--ac);width:0;transition:width .4s}
.vkd .sview{top:200px;padding-top:12px}
.vkd .xc{background:var(--card);border:1px solid var(--line);border-radius:20px;padding:16px}
.vkd .xc .n{color:var(--act);font-size:11px;font-weight:600}
.vkd .xc h2{margin:2px 0 4px;font-size:24px;letter-spacing:-.01em}
.vkd .acc{display:flex;justify-content:space-between;align-items:center;background:var(--card2);border:1px solid var(--line);border-radius:11px;padding:13px 12px;margin:14px 0 8px;font-size:13.5px;font-weight:500;cursor:pointer}
.vkd .acc svg{width:14px;height:14px;stroke:var(--mu);fill:none;stroke-width:2;transition:transform .2s}
.vkd .acc.o svg{transform:rotate(180deg)}
.vkd .wk{display:grid;grid-template-columns:repeat(4,1fr);gap:7px;margin-bottom:8px}
.vkd .wk button{background:var(--card2);border:1px solid var(--line);border-radius:9px;color:var(--tx);padding:9px 2px;font-size:12.5px;line-height:1.2;cursor:pointer}
.vkd .ind{background:var(--card2);border:1px solid var(--line);border-radius:11px;padding:11px 12px;margin:12px 0 0}
.vkd .ind small{display:block;font-size:10px;letter-spacing:.08em;color:var(--mu);font-weight:700;margin-bottom:4px;text-transform:uppercase}
.vkd .ser{display:flex;align-items:center;gap:12px;background:var(--card2);border:1px solid var(--line);border-radius:12px;padding:12px;margin-top:8px;cursor:pointer;transition:.2s}
.vkd .ser .ck{width:26px;height:26px}
.vkd .ser b{font-weight:500}.vkd .ser small{color:var(--mu);font-size:12px}
.vkd .ser input{margin-left:auto;width:62px;height:30px;border-radius:8px;border:1px solid var(--line);background:var(--card);color:var(--tx);text-align:center;font-size:13px;outline:none}
.vkd .ser.cur{border-color:rgba(18,160,130,.6)}
.vkd .ser.dn{background:var(--done);border-color:rgba(18,160,130,.45)}
.vkd .dots{display:flex;justify-content:center;align-items:center;margin:14px 0 0}
.vkd .dots i{width:9px;height:9px;border-radius:50%;background:var(--line)}
.vkd .dots i.on{background:var(--tx)}.vkd .dots i.dn{background:var(--ac)}
.vkd .dots s{width:14px;height:2px;background:var(--line);margin:0 3px}
.vkd .rest{background:var(--card);border:1px solid var(--line);border-radius:20px;padding:18px;text-align:center;margin-top:14px;animation:vkin .3s}
.vkd .rest .lbl{color:var(--act)}
.vkd .rest .tm{font-size:50px;font-weight:300;letter-spacing:.01em;margin:6px 0 8px;font-variant-numeric:tabular-nums}
.vkd .rest button{background:none;border:0;color:var(--mu);font-size:14px;cursor:pointer}
/* nutrición */
.vkd .glow{border-color:rgba(34,195,162,.7);box-shadow:0 0 22px rgba(34,195,162,.25)}
.vkd .nd{margin-bottom:14px;background:var(--card);border:1px solid var(--line);border-radius:18px;padding:16px}
.vkd .nd.hoy{border-color:rgba(18,160,130,.6);box-shadow:0 0 18px rgba(18,160,130,.12)}
.vkd .nd h5{margin:0 0 10px;font-size:14px;letter-spacing:.08em;color:var(--mu);font-weight:600;display:flex;align-items:center;gap:8px}
.vkd .nd.hoy h5{color:var(--act)}
.vkd .nd h5:before{content:"";width:7px;height:7px;border-radius:50%;background:var(--mu)}
.vkd .nd.hoy h5:before{background:var(--act)}
.vkd .nd.hoy h5 em{font-style:normal;color:var(--mu);font-weight:400;letter-spacing:0}
.vkd .nm2{background:var(--card2);border-radius:11px;padding:11px 12px;margin-top:7px;display:flex;gap:10px;align-items:flex-start;cursor:pointer;font-size:13.5px}
.vkd .nm2 .ck{margin-top:1px}
.vkd .nm2 b{color:var(--act);letter-spacing:.06em;font-size:12.5px;font-weight:600}
.vkd .nm2 i{display:block;color:var(--mu);font-size:12.5px;margin-top:2px}
/* progreso */
.vkd .big{font-size:50px;font-weight:300;text-align:center;margin:14px 0 8px}.vkd .big small{font-size:18px;color:var(--mu)}
.vkd .drops{display:flex;gap:7px;margin:14px 0}
.vkd .drops i{flex:1;aspect-ratio:1;border-radius:9px;border:1.5px solid var(--line);display:grid;place-items:center;color:transparent;font-style:normal}
.vkd .drops i.on{border-color:var(--blue);background:rgba(52,168,220,.16);color:var(--blue)}
.vkd .drops i svg{width:60%;height:60%;fill:currentColor}
.vkd .agua{display:flex;align-items:center;gap:10px;color:var(--mu);font-size:13px}
.vkd .agua .sp{line-height:1.35}
.vkd .sm2{width:40px;height:46px;border-radius:9px;background:var(--card2);border:1px solid var(--line);color:var(--tx);cursor:pointer;font-size:15px}
.vkd .trio{display:flex;justify-content:space-around;margin-top:16px;text-align:center}
.vkd .trio b{font-size:28px;display:block}.vkd .trio small{color:var(--mu);font-size:12px}
/* IA */
.vkd .chat{position:absolute;inset:0;display:none;flex-direction:column;background:var(--bg);z-index:25}
.vkd .chat.on{display:flex}
.vkd .chat .top{padding:46px 18px 12px;display:flex;gap:12px;align-items:center;border-bottom:1px solid var(--line)}
.vkd .chat .top img{width:36px;height:38px;border-radius:9px;object-fit:cover}
.vkd .chat .top b{display:block;font-size:15px}.vkd .chat .top small{color:var(--mu);font-size:11px}
.vkd .chat .top .bk{background:none;border:0;color:var(--mu);font-size:22px;cursor:pointer;padding:0 6px}
.vkd .msgs{flex:1;overflow-y:auto;padding:16px 14px;display:flex;flex-direction:column;gap:12px;scrollbar-width:none}
.vkd .msgs::-webkit-scrollbar{display:none}
.vkd .mrow{display:flex;gap:9px;align-items:flex-end;animation:vkin .25s}
.vkd .mrow img{width:22px;height:23px;border-radius:6px;object-fit:cover;opacity:.9}
.vkd .b{max-width:84%;padding:12px 14px;border-radius:16px;font-size:14px;line-height:1.5}
.vkd .b.bot{background:var(--card);border:1px solid var(--line);border-top-left-radius:6px}
.vkd .b.me{background:var(--ac);color:#fff;margin-left:auto;border-bottom-right-radius:6px}
.vkd .mrow.me{justify-content:flex-end}
.vkd .b.typ{color:var(--mu)}
.vkd .coach{display:inline-flex;gap:6px;align-items:center;background:var(--acs);color:var(--act);border-radius:9px;padding:5px 10px;font-size:11.5px;margin:2px 0 0 31px}
.vkd .chips{padding:10px 14px 4px;display:flex;flex-wrap:wrap;gap:8px}
.vkd .chips button{background:var(--card);border:1px solid var(--line);color:var(--tx);border-radius:18px;padding:9px 13px;font-size:12.5px;cursor:pointer;text-align:left;transition:.15s}
.vkd .chips button:hover{border-color:var(--ac)}
.vkd .chips button[disabled]{opacity:.45;pointer-events:none}
.vkd .chips p{width:100%;margin:0 0 2px;font-size:11px;color:var(--mu);letter-spacing:.06em;text-transform:uppercase}
.vkd .inp{padding:6px 14px 100px;display:flex;gap:9px}
.vkd .inp div{flex:1;height:44px;border-radius:11px;border:1px solid var(--line);background:var(--card);display:flex;align-items:center;padding:0 13px;color:var(--mu);font-size:13.5px}
.vkd .inp span{background:var(--ac);opacity:.55;color:#fff;border-radius:11px;padding:0 17px;display:grid;place-items:center;font-weight:600;font-size:13.5px}
/* nav */
.vkd .nav{position:absolute;left:18px;right:18px;bottom:20px;height:78px;border-radius:40px;background:var(--nav);backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px);border:1px solid var(--line);display:flex;justify-content:space-around;align-items:center;padding:0 8px;z-index:40;box-shadow:0 8px 28px rgba(0,0,0,.25)}
.vkd .nav button{background:none;border:0;display:flex;flex-direction:column;align-items:center;gap:3px;color:var(--mu);font-size:10.5px;cursor:pointer;width:62px;padding:0}
.vkd .nav button .c{width:52px;height:34px;border-radius:17px;display:grid;place-items:center;transition:.2s}
.vkd .nav button.on{color:var(--act);font-weight:600}
.vkd .nav button.on .c{background:var(--acs)}
.vkd .nav button.on .ico{stroke:var(--act)}
.vkd .nav img{width:22px;height:23px;border-radius:5px;object-fit:cover;filter:grayscale(1);opacity:.75}
.vkd .nav .on img{filter:none;opacity:1}
/* modales */
.vkd .ov{position:absolute;inset:0;background:var(--shade);backdrop-filter:blur(3px);-webkit-backdrop-filter:blur(3px);z-index:70;display:none;align-items:center;justify-content:center;padding:20px}
.vkd .ov.on{display:flex;animation:vkf .2s}
@keyframes vkf{from{opacity:0}to{opacity:1}}
.vkd .md{width:100%;background:var(--card);border:1px solid var(--line);border-radius:20px;padding:20px;animation:vkin .25s}
.vkd .md h6{margin:0;font-size:19px;text-align:center}
.vkd .md .s{color:var(--mu);font-size:12.5px;text-align:center;margin:6px 0 16px}
.vkd .md .k{color:var(--act);font-size:11px;letter-spacing:.1em;font-weight:700;margin-bottom:8px}
.vkd .md p{margin:0 0 16px;font-size:14px;letter-spacing:.02em}
.vkd .wsel{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin-bottom:14px}
.vkd .wsel button{height:46px;border-radius:10px;border:1px solid var(--line);background:var(--card2);color:var(--tx);font-size:16px;cursor:pointer}
.vkd .wsel button.on{background:var(--ac);color:#fff;border-color:var(--ac)}
.vkd .vid{position:relative;aspect-ratio:9/16;max-height:430px;margin:12px auto 0;background:#000;border-radius:12px;overflow:hidden}
.vkd .vid iframe{position:absolute;inset:0;width:100%;height:100%;border:0}
.vkd .vid .play{position:absolute;inset:0;display:grid;place-items:center;background:linear-gradient(135deg,#1c3b4d,#0d1f2a);color:#fff;cursor:pointer;border:0;width:100%}
.vkd .vid .play b{display:block;font-size:15px;margin-top:10px;font-weight:600}
.vkd .vid .play span{width:62px;height:44px;border-radius:12px;background:#f00;display:grid;place-items:center;margin:0 auto}
.vkd .vid .play span:after{content:"";border-left:16px solid #fff;border-top:10px solid transparent;border-bottom:10px solid transparent;margin-left:4px}
.vkd .mh{display:flex;align-items:center;justify-content:space-between}
.vkd .mh h6{text-align:left;font-size:16px}
.vkd .x{width:32px;height:32px;border-radius:50%;background:var(--card2);border:0;color:var(--tx);cursor:pointer;font-size:16px}
.vkd .tip{position:absolute;left:50%;top:128px;transform:translateX(-50%);background:var(--tx);color:var(--bg);padding:9px 15px;border-radius:20px;font-size:12.5px;z-index:90;opacity:0;pointer-events:none;transition:.25s;white-space:nowrap}
.vkd .tip.on{opacity:1}
.vkd .fin{text-align:center;padding:6px 0}
.vkd .fin .em{font-size:44px}
.vkd .pulse{animation:vkb 1.8s infinite}
@keyframes vkb{0%,100%{box-shadow:0 0 0 0 rgba(18,160,130,.55)}60%{box-shadow:0 0 0 10px rgba(18,160,130,0)}}

@media(max-width:900px){.vkd{padding:48px 0 60px}.vkd-wrap{gap:28px}}
/* En celular la demo se achica completa (marco de iPhone incluido) en lugar de ocupar toda la pantalla */
@media(max-width:430px){.vkd-stage{--ph-scale:.82}}
@media(max-width:360px){.vkd-stage{--ph-scale:.72}}
@supports (width:calc(1px * tan(atan2(1px,1px)))){
  .vkd-stage{--ph-scale:min(1,tan(atan2(calc(100vw - 32px),var(--ph-w))))}
}
@media(prefers-reduced-motion:reduce){.vkd *{animation:none!important;transition:none!important}}`;

// yt: ID del video de YouTube del tutorial (hoy todos usan el mismo Short: S7NrsueBHhA)
const DIA1 = [
  { n: "Press Banca", m: "Pecho", g: "Pec", s: 3, r: 10, d: 90, yt: "S7NrsueBHhA", ind: "no arquear la espalda" },
  { n: "Press Banca Inclinado", m: "Pecho", g: "Pec", s: 3, r: 10, d: 90, yt: "S7NrsueBHhA", ind: "espalda sin arquear demasiado" },
  { n: "Press Banca Declinado", m: "Pecho", g: "Pec", s: 3, r: 10, d: 90, yt: "S7NrsueBHhA", ind: "controlá la bajada, 2 segundos" },
  { n: "Jalón de Tríceps", m: "Tríceps", g: "Trí", s: 3, r: 10, d: 90, yt: "S7NrsueBHhA", ind: "codos pegados al cuerpo" },
  { n: "Press Francés", m: "Tríceps", g: "Trí", s: 3, r: 10, d: 90, yt: "S7NrsueBHhA", ind: "" },
  { n: "Tríceps trasnuca", m: "Tríceps", g: "Trí", s: 3, r: 10, d: 90, yt: "S7NrsueBHhA", ind: "" },
];
const SEMANAS = ["3 SERIES EN TODOS LOS EJERCICIOS", "4 SERIES EN TODOS LOS EJERCICIOS", "4 SERIES · SUBÍ 2,5 KG RESPECTO A LA SEMANA 2", "SEMANA DE DESCARGA: 2 SERIES AL 70%"];
const DIAS_OTROS: [string, string][] = [["Día 2", "Martes"], ["Día 3", "Miércoles"]];
const DIETA: any[] = [
  ["LUNES", [["Desayuno", "4 huevos y un café"], ["Almuerzo", "pollo con papas y ensalada", "pollo a la plancha y no mucho aceite"], ["Snack", "2 huevos y un café", "café con leche y edulcorante"], ["Cena", "carne con ensalada de tomate y lechuga", "carne magra"]]],
  ["MARTES", null], ["MIÉRCOLES", null], ["JUEVES", null], ["VIERNES", null], ["SÁBADO", null, 1], ["DOMINGO", null],
];
const PREGUNTAS: [string, string][] = [
  ["¿Qué ejercicios son mejores para pecho?", "Para pecho, priorizá el press de banca con barra o mancuernas, variando ángulos (inclinado, declinado) para trabajar todas las fibras. Sumá fondos en paralelas y press con mancuernas en banco plano para mayor estímulo."],
  ["¿Cuántas series y repeticiones para ganar músculo?", "Para hipertrofia, lo más usado es 3–4 series de 8 a 12 repeticiones por ejercicio, con 60–90 segundos de descanso, llegando cerca del fallo técnico en las últimas repeticiones. Lo clave es progresar de a poco: más peso o una repetición más cada semana."],
  ["¿Cómo estructuro una semana de entrenamiento?", "Un esquema simple es dividir por grupos: Día 1 pecho y tríceps, Día 2 espalda y bíceps, Día 3 piernas, Día 4 hombros y abdomen. Dejá al menos un día de descanso entre sesiones del mismo músculo."],
  ["¿Cuánta proteína necesito por día?", "Como referencia general, entre 1,6 y 2,2 g de proteína por kilo de peso corporal por día, repartidos en 3–5 comidas. Ajustalo con tu entrenador según tu objetivo."],
  ["¿Cómo entro en calor antes de entrenar?", "Hacé 5–8 minutos de cardio suave y después 1–2 series de aproximación con poco peso del primer ejercicio. Eso prepara las articulaciones y mejora el rendimiento de la primera serie real."],
];
const DAYS = ["L", "M", "M", "J", "V", "S", "D"];
const RUTINA = "Rutina para Martín · Semana 1/4";
const LOGO = "/Viking.png";
const ICO_DROP = '<svg viewBox="0 0 24 24"><path d="M12 3c3 4 6 7 6 11a6 6 0 0 1-12 0c0-4 3-7 6-11z"/></svg>';
const CHECK = '<svg class="ico" viewBox="0 0 24 24" style="width:14px;height:14px"><circle cx="12" cy="12" r="9"/><path d="M12 8v4.5M12 16h.01"/></svg>';

export default function AppAlumnoDemo() {
  const rootRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;

    const $ = (selector: string, scope?: ParentNode): any => (scope ?? root).querySelector(selector);
    const $$ = (selector: string, scope?: ParentNode): any[] => Array.from((scope ?? root).querySelectorAll(selector));

    $$("img[data-logo]").forEach((i) => { i.src = LOGO; });
    const app = $("#vkapp");
    const state: any = { tab: "ini", water: 0, peso: 0, done: false, meals: {}, sess: null };

    let restTimer: ReturnType<typeof setInterval> | null = null;
    let tipTimer: ReturnType<typeof setTimeout> | null = null;
    const typingTimers = new Set<ReturnType<typeof setTimeout>>();

    /* ---------- utilidades ---------- */
    function tip(t: string) {
      const e = $("#vktip");
      e.textContent = t;
      e.classList.add("on");
      if (tipTimer) clearTimeout(tipTimer);
      tipTimer = setTimeout(() => { e.classList.remove("on"); }, 2200);
    }
    function modal(html: string, cls?: string) {
      const o = $("#vkov");
      $("#vkmd").innerHTML = html;
      o.classList.add("on");
      o.onclick = function (e: any) { if (e.target === o && cls !== "lock") closeM(); };
    }
    function closeM() { const o = $("#vkov"); o.classList.remove("on"); $("#vkmd").innerHTML = ""; }

    /* ---------- navegación ---------- */
    function go(t: string) {
      if (t === "ent" && state.sess) { openSess(); return; }
      state.tab = t;
      $$("#vknav button").forEach((b) => { b.classList.toggle("on", b.dataset.nav === t); });
      $("#vkchat").classList.toggle("on", t === "ia");
      $("#sessWrap").style.display = "none";
      if (t === "ia") initChat();
      ["ini", "ent", "nut", "pro"].forEach((k) => { $("#v-" + k).classList.toggle("on", k === t); });
      if (t === "ent") renderEnt();
      if (t === "ini") renderIni();
      if (t === "pro") renderPro();
      const v = $("#v-" + t);
      if (v) v.scrollTop = 0;
    }
    function onAppClick(e: MouseEvent) {
      const target = e.target as HTMLElement;
      const n = target.closest("[data-nav]") as HTMLElement | null;
      if (n) { go(n.dataset.nav as string); return; }
      const s = target.closest('[data-go="scan"]');
      if (s) {
        modal('<h6>Escanear comida</h6><p class="s" style="margin-bottom:18px">En la app real sacás una foto de tu plato y la IA estima calorías y macros. Esta función no está disponible en la demo.</p><button class="btn" id="mclose">Entendido</button>');
        $("#mclose").onclick = closeM;
      }
    }
    app.addEventListener("click", onAppClick);
    $("#vkbk").onclick = function () { go(state.sess ? "ent" : "ini"); };

    /* ---------- tema ---------- */
    function theme() {
      app.classList.toggle("light");
      $("#vksw").setAttribute("aria-checked", app.classList.contains("light"));
    }
    $("#vksw").onclick = theme;
    $("#vksw").onkeydown = function (e: any) {
      if (e.key === "Enter" || e.key === " ") { e.preventDefault(); theme(); }
    };

    /* ---------- inicio ---------- */
    function renderIni() {
      const d = new Date(), wd = (d.getDay() + 6) % 7;
      const meses = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
      const dias = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
      $("#vkfecha").textContent = dias[d.getDay()] + ", " + d.getDate() + " de " + meses[d.getMonth()];
      $("#vkweek").innerHTML = DAYS.map(function (l, i) { return '<i class="' + (i === wd ? "t" : (i === (wd + 4) % 7 ? "r" : "")) + '">' + l + "</i>"; }).join("");
      $("#st-peso").textContent = state.peso ? state.peso + "kg" : "0kg";
      $("#st-vasos").textContent = state.water;
      $("#st-ent").textContent = 4;
      $("#hoyEnt").innerHTML = '<div class="row"><div><b style="font-size:18px">Día 1</b><div class="sub" style="margin:2px 0 0">Lunes · Semana 1/4</div></div><span class="sp"></span>' +
        (state.done ? '<span class="link">¡Completado!</span>' : '<button class="link pulse" style="border-radius:8px;padding:6px 8px;font-size:14px" id="hCom">Comenzar →</button>') + "</div>" +
        DIA1.slice(0, 3).map(function (x, i) { return '<div class="ex"><span class="sp">' + x.n + '</span><span class="d">' + x.s + "×" + x.r + '</span>' + (i < 3 ? '<span class="tag s" data-tut="' + i + '">Tutorial</span>' : "") + "</div>"; }).join("") +
        '<div class="ex"><span class="sp" style="color:var(--mu)">+ 3 ejercicios más</span></div>';
      const hc = $("#hCom");
      if (hc) hc.onclick = startFlow;
      $("#hoyMeal").innerHTML = DIETA[0][1].map(function (m: any, i: number) {
        const k = "h" + i;
        return '<div class="meal" data-m="' + k + '"><span class="ck ' + (state.meals[k] ? "on" : "") + '"></span>' + m[0] + "</div>";
      }).join("");
    }
    function onIniClick(e: MouseEvent) {
      const target = e.target as HTMLElement;
      const m = target.closest("[data-m]") as HTMLElement | null;
      if (m) { state.meals[m.dataset.m as string] = !state.meals[m.dataset.m as string]; $(".ck", m).classList.toggle("on"); }
      const t = target.closest("[data-tut]") as HTMLElement | null;
      if (t) tutorial(+(t.dataset.tut as string));
    }
    $("#v-ini").addEventListener("click", onIniClick);

    /* ---------- entrenos ---------- */
    function renderEnt() {
      let h = '<h3 class="t">Mis Entrenos</h3><p class="sub">1 rutina(s)</p>';
      if (state.started && !state.done) h += '<div class="card sess"><div class="row"><span class="lbl" style="color:var(--act)">Sesión en curso</span><span class="sp"></span><button class="btn sm" id="cont">Continuar →</button></div><div style="margin-top:10px;font-size:14px;color:var(--tx)"><span style="color:var(--act)">●</span> Entreno empezado</div></div>';
      h += '<div class="row" style="margin-bottom:8px"><b style="color:var(--act);font-size:13px">' + RUTINA.split(" · ")[0] + '</b><span class="sp"></span><small style="color:var(--mu)">' + RUTINA.split(" · ")[1] + "</small></div>";
      h += '<div class="dia"><div class="row"><span class="ck ' + (state.done ? "on" : "") + '" style="margin-right:12px"></span><div><h4>Día 1</h4><small>Lunes</small></div><span class="sp"></span><button class="btn sm ' + (state.done ? "" : "pulse") + '" id="com1">' + (state.done ? "Repetir" : "Comenzar") + "</button></div>" +
        DIA1.map(function (x, i) { return '<div class="ex"><span class="m">' + x.g + '</span><span class="sp">' + x.n + '</span><span class="d">' + x.s + "×" + x.r + " · " + x.d + 's</span>' + (i < 3 ? '<span class="tag s" data-tut="' + i + '">Tutorial</span>' : "") + "</div>"; }).join("") + "</div>";
      DIAS_OTROS.forEach(function (d) { h += '<div class="dia"><div class="row"><span class="ck" style="margin-right:12px"></span><div><h4>' + d[0] + '</h4><small>' + d[1] + '</small></div><span class="sp"></span><button class="btn sm" data-lock="1">Comenzar</button></div></div>'; });
      $("#v-ent").innerHTML = h;
      const c = $("#com1");
      if (c) c.onclick = startFlow;
      const k = $("#cont");
      if (k) k.onclick = function () { openSess(); };
    }
    function onEntClick(e: MouseEvent) {
      const target = e.target as HTMLElement;
      const t = target.closest("[data-tut]") as HTMLElement | null;
      if (t) tutorial(+(t.dataset.tut as string));
      if (target.closest("[data-lock]")) tip("En la demo probá el Día 1 😉");
    }
    $("#v-ent").addEventListener("click", onEntClick);

    /* ---------- semana → sesión ---------- */
    function startFlow() {
      let sel = 1;
      modal('<h6>¿En qué semana vas?</h6><p class="s">Elegí la semana para ver tu entreno</p><div class="wsel">' + [1, 2, 3, 4].map(function (n) { return '<button data-w="' + n + '" class="' + (n === 1 ? "on" : "") + '">' + n + "</button>"; }).join("") + '</div><button class="btn" id="wok">Aceptar</button><button class="btn ghost" id="wno">Cancelar</button>', "lock");
      $$(".wsel button").forEach(function (b) { b.onclick = function () { sel = +b.dataset.w; $$(".wsel button").forEach(function (x) { x.classList.toggle("on", x === b); }); }; });
      $("#wno").onclick = closeM;
      $("#wok").onclick = function () { closeM(); state.week = sel; resetSess(); openSess(); };
    }
    function resetSess() {
      state.sess = { ex: 0, done: DIA1.map(function () { return 0; }), open: false, ind: false, rest: null };
      state.started = true;
    }
    function openSess() {
      if (!state.sess) { if (state.saved) { state.sess = state.saved; state.saved = null; } else resetSess(); }
      state.tab = "ent";
      $$("#vknav button").forEach(function (b) { b.classList.toggle("on", b.dataset.nav === "ent"); });
      ["ini", "ent", "nut", "pro"].forEach(function (k) { $("#v-" + k).classList.remove("on"); });
      $("#vkchat").classList.remove("on");
      $("#sessWrap").style.display = "block";
      renderSess();
    }
    $("#vkexit").onclick = function () {
      stopRest();
      const s = state.sess;
      if (s) s.rest = null;
      $("#sessWrap").style.display = "none";
      const keep = s && total() > 0;
      state.sess = null;
      state.saved = keep ? s : null;
      state.started = !!keep;
      go("ent");
    };
    function total() { const s = state.sess; return s ? s.done.reduce(function (a: number, b: number) { return a + b; }, 0) : 0; }
    function renderSess() {
      const s = state.sess;
      if (!s) return;
      const ex = DIA1[s.ex], tot = DIA1.length * 3, dn = total(), p = Math.round(dn / tot * 100);
      $("#sHead").innerHTML = "Día 1<br><small>Semana " + state.week + "/4 · " + dn + "/" + tot + ' series · <u id="cwk">Cambiar semana</u></small>';
      $("#sRing").style.setProperty("--p", p);
      $("#sRing span").textContent = p + "%";
      $("#sBar").style.width = p + "%";
      const cur = s.done[s.ex];
      let h = '<div class="xc"><div class="n">' + (s.ex + 1) + "/" + DIA1.length + "</div><h2>" + ex.n + '</h2><div class="row" style="gap:8px;color:var(--mu);font-size:13px">' + ex.m + ' <span class="pill">' + ex.s + "×" + ex.r + " · " + ex.d + 's</span></div>' +
        '<div class="row" style="gap:7px;margin-top:14px;flex-wrap:wrap"><span class="tag" id="bTut">Tutorial</span><span class="tag" id="bInd">' + CHECK + ' Indicaciones del ejercicio</span><span class="tag" id="bNext">Próximo →</span></div>';
      if (s.ind && ex.ind) h += '<div class="ind"><small>Indicaciones del ejercicio</small>' + ex.ind + "</div>";
      h += '<div class="acc ' + (s.open ? "o" : "") + '" id="bAcc">Indicaciones de esta semana<svg viewBox="0 0 24 24"><path d="M6 9l6 6 6-6"/></svg></div>';
      if (s.open) h += '<div class="wk">' + [1, 2, 3, 4].map(function (n) { return '<button data-wk="' + n + '">Semana<br>' + n + "</button>"; }).join("") + "</div>";
      for (let i = 0; i < ex.s; i++) {
        const d = i < cur, c = i === cur && !s.rest;
        h += '<div class="ser ' + (d ? "dn" : (i === cur ? "cur" : "")) + '" data-se="' + i + '"><span class="ck ' + (d ? "on" : "") + '"></span><b>Serie ' + (i + 1) + "</b><small>" + ex.r + " reps</small>" + (d || i === cur ? '<input inputmode="numeric" placeholder="kg" value="' + (d ? (20 + s.ex * 2.5 + i * 2.5) : "") + '" onclick="event.stopPropagation()">' : "") + "</div>";
      }
      const last = cur >= ex.s;
      h += (s.rest !== null ? "" : '<button class="btn" style="margin-top:16px" id="bFin">' + (last ? (s.ex === DIA1.length - 1 ? "Finalizar entreno" : "Siguiente ejercicio →") : "Finalizar serie " + (cur + 1)) + "</button>");
      h += "</div>";
      if (s.rest !== null) h += '<div class="rest"><div class="lbl">Descanso</div><div class="tm" id="tm">' + fmt(s.rest) + '</div><button id="bSkip">Saltar descanso →</button></div>';
      h += '<div class="dots">' + DIA1.map(function (x, i) { return (i ? "<s></s>" : "") + '<i class="' + (i === s.ex ? "on" : (s.done[i] >= 3 ? "dn" : "")) + '"></i>'; }).join("") + "</div>";
      $("#sView").innerHTML = h;
      if (state.lastEx !== s.ex) { state.lastEx = s.ex; $("#sView").scrollTop = 0; }
      const q = function (id: string) { return $(id, $("#sView")); };
      q("#bTut").onclick = function () { tutorial(s.ex); };
      q("#bInd").onclick = function () { if (!ex.ind) { tip("Este ejercicio no tiene indicaciones"); return; } s.ind = !s.ind; renderSess(); };
      q("#bNext").onclick = function () { nextEx(); };
      q("#bAcc").onclick = function () { s.open = !s.open; renderSess(); };
      $$("[data-wk]", $("#sView")).forEach(function (b) { b.onclick = function () { const n = +b.dataset.wk; modal('<div class="k">INDICACIÓN SEMANAL</div><p>' + SEMANAS[n - 1] + '</p><button class="btn" id="mclose">Entendido</button>'); $("#mclose").onclick = closeM; }; });
      const f = q("#bFin");
      if (f) f.onclick = finishSet;
      const sk = q("#bSkip");
      if (sk) sk.onclick = function () { stopRest(); s.rest = null; afterRest(); };
      $("#cwk").onclick = function () { startFlowChange(); };
    }
    function startFlowChange() {
      modal('<h6>¿En qué semana vas?</h6><p class="s">Elegí la semana para ver tu entreno</p><div class="wsel">' + [1, 2, 3, 4].map(function (n) { return '<button data-w="' + n + '" class="' + (n === state.week ? "on" : "") + '">' + n + "</button>"; }).join("") + '</div><button class="btn" id="wok">Aceptar</button><button class="btn ghost" id="wno">Cancelar</button>', "lock");
      let sel = state.week;
      $$(".wsel button").forEach(function (b) { b.onclick = function () { sel = +b.dataset.w; $$(".wsel button").forEach(function (x) { x.classList.toggle("on", x === b); }); }; });
      $("#wno").onclick = closeM;
      $("#wok").onclick = function () { state.week = sel; closeM(); renderSess(); };
    }
    function fmt(n: number) { return Math.floor(n / 60) + ":" + ("0" + (n % 60)).slice(-2); }
    function stopRest() { if (restTimer) { clearInterval(restTimer); restTimer = null; } }
    function finishSet() {
      const s = state.sess, ex = DIA1[s.ex];
      if (s.done[s.ex] >= ex.s) { nextEx(); return; }
      s.done[s.ex]++;
      if (total() === DIA1.length * 3) { return endWorkout(); }
      if (s.done[s.ex] >= ex.s) {
        s.rest = null;
        renderSess();
        return nextPrompt();
      }
      s.rest = ex.d;
      renderSess();
      restTimer = setInterval(function () {
        s.rest--;
        const t = $("#tm");
        if (t) t.textContent = fmt(Math.max(s.rest, 0));
        if (s.rest <= 0) { stopRest(); s.rest = null; afterRest(); }
      }, 1000);
    }
    function afterRest() { renderSess(); }
    function nextEx() {
      const s = state.sess;
      stopRest();
      s.rest = null;
      if (s.ex < DIA1.length - 1) { s.ex++; s.ind = false; s.open = false; renderSess(); }
      else tip("Es el último ejercicio");
    }
    function nextPrompt() {
      const s = state.sess;
      if (s.ex >= DIA1.length - 1) return;
      const nx = DIA1[s.ex + 1];
      modal('<div class="k">PRÓXIMO EJERCICIO</div><h6 style="text-align:left;font-size:20px">' + nx.n + '</h6><div style="color:var(--mu);font-size:13px;margin:4px 0 12px">' + nx.m + '</div><div style="display:flex;gap:8px;margin-bottom:14px"><span class="pill">' + nx.s + "×" + nx.r + " · " + nx.d + 's</span>' + (nx.ind ? '<span class="pill">Tiene indicaciones</span>' : "") + "</div>" + (nx.ind ? '<div class="ind" style="margin:0 0 16px"><small>Indicaciones del ejercicio</small>' + nx.ind + "</div>" : "") + '<button class="btn" id="mclose" style="height:46px;font-size:15px">Aceptar</button>', "lock");
      $("#mclose").onclick = function () { closeM(); s.ex++; s.ind = false; s.open = false; renderSess(); };
    }
    function endWorkout() {
      stopRest();
      state.done = true;
      state.started = false;
      state.saved = null;
      modal('<div class="fin"><div class="em">💪</div><h6 style="font-size:22px;margin:8px 0">¡Entreno completado!</h6><p class="s" style="margin-bottom:18px">18 de 18 series. Tu entrenador ya puede ver tu progreso.</p><button class="btn" id="mclose">Ver mi progreso</button></div>', "lock");
      $("#mclose").onclick = function () { closeM(); state.sess = null; $("#sessWrap").style.display = "none"; go("pro"); };
    }

    /* ---------- tutorial en video ---------- */
    function tutorial(i: number) {
      const x = DIA1[i];
      const v = x.yt ? '<div class="vid"><button class="play" id="pl"><div><span></span><b>Tocá para ver el tutorial</b></div></button></div>' :
        '<div class="vid"><button class="play" id="pl"><div><span></span><b>Cómo hacer ' + x.n + '</b></div></button></div>';
      modal('<div class="mh"><h6>Tutorial</h6><button class="x" id="mx" aria-label="Cerrar">✕</button></div><div style="color:var(--mu);font-size:12.5px;margin-top:2px">' + x.n + "</div>" + v);
      $("#mx").onclick = closeM;
      $("#pl").onclick = function () {
        if (x.yt) {
          $(".vid").innerHTML = '<iframe src="https://www.youtube-nocookie.com/embed/' + x.yt + '?autoplay=1&rel=0&playsinline=1" allow="autoplay;encrypted-media;picture-in-picture" allowfullscreen title="Tutorial ' + x.n + '"></iframe>';
        } else {
          window.open("https://www.youtube.com/results?search_query=" + encodeURIComponent("cómo hacer " + x.n + " técnica"), "_blank", "noopener");
        }
      };
    }

    /* ---------- nutrición ---------- */
    function renderNut() {
      const base = DIETA[0][1];
      $("#nutDays").innerHTML = DIETA.map(function (d, di) {
        const hoy = d[2] ? " hoy" : "";
        return '<div class="nd' + hoy + '"><h5>' + d[0] + (d[2] ? " <em>(HOY)</em>" : "") + "</h5>" + base.map(function (m: any, i: number) {
          const k = "n" + di + i;
          return '<div class="nm2" data-m="' + k + '"><span class="ck ' + (state.meals[k] ? "on" : "") + '"></span><div><b>' + m[0].toUpperCase() + "</b> — " + m[1] + (m[2] ? "<i>" + m[2] + "</i>" : "") + "</div></div>";
        }).join("") + "</div>";
      }).join("");
    }
    function onNutClick(e: MouseEvent) {
      const m = (e.target as HTMLElement).closest("[data-m]") as HTMLElement | null;
      if (m) { state.meals[m.dataset.m as string] = !state.meals[m.dataset.m as string]; $(".ck", m).classList.toggle("on"); }
    }
    $("#v-nut").addEventListener("click", onNutClick);

    /* ---------- progreso ---------- */
    function renderPro() {
      $("#pesoV").textContent = state.peso;
      $("#vkdrops").innerHTML = [0, 1, 2, 3, 4, 5, 6, 7].map(function (i) { return '<i class="' + (i < state.water ? "on" : "") + '">' + ICO_DROP + "</i>"; }).join("");
      $("#vkagtxt").innerHTML = state.water + "/8 vasos · " + (state.water * 250) + "ml /<br>2000ml";
      $("#pr-c").textContent = state.done ? 1 : 0;
      $("#pr-a").textContent = state.done ? "100%" : "0%";
    }
    $("#vkmas").onclick = function () { if (state.water < 8) state.water++; renderPro(); };
    $("#vkmenos").onclick = function () { if (state.water > 0) state.water--; renderPro(); };
    $("#vkpeso").onclick = function () {
      modal('<h6>Actualizar peso</h6><p class="s">Registrá tu peso de hoy</p><div style="display:flex;gap:8px;justify-content:center;margin-bottom:14px"><button class="sm2" id="pm">−</button><div class="big" style="margin:0;font-size:38px" id="pv">' + (state.peso || 72) + '</div><button class="sm2" id="pp">+</button></div><button class="btn" id="ps">Guardar</button>');
      let v = state.peso || 72;
      $("#pm").onclick = function () { v = Math.max(30, v - 0.5); $("#pv").textContent = v; };
      $("#pp").onclick = function () { v += 0.5; $("#pv").textContent = v; };
      $("#ps").onclick = function () { state.peso = v; closeM(); renderPro(); };
    };

    /* ---------- IA simulada (respuestas precargadas, sin IA real) ---------- */
    let chatInit = false;
    function initChat() {
      if (chatInit) return;
      chatInit = true;
      const m = $("#msgs");
      m.innerHTML = '<div class="mrow"><img data-logo alt=""><div class="b bot">¡Hola! Soy tu asistente de fitness. Preguntame lo que quieras sobre entrenamiento, nutrición o ejercicios.</div></div>';
      const c = $("#chips");
      c.innerHTML = "<p>Probá preguntarle</p>" + PREGUNTAS.map(function (q, i) { return '<button data-q="' + i + '">' + q[0] + "</button>"; }).join("");
      c.onclick = function (e: MouseEvent) {
        const b = (e.target as HTMLElement).closest("[data-q]") as HTMLElement | null;
        if (!b) return;
        ask(+(b.dataset.q as string), b);
      };
      $$("img[data-logo]", m).forEach(function (i) { i.src = LOGO; });
      $$("img[data-logo]", c).forEach(function (i) { i.src = LOGO; });
    }
    function ask(i: number, btn: any) {
      const q = PREGUNTAS[i], m = $("#msgs");
      btn.disabled = true;
      m.insertAdjacentHTML("beforeend", '<div class="mrow me"><div class="b me">' + q[0] + "</div></div>");
      m.insertAdjacentHTML("beforeend", '<div class="mrow" id="typ"><img data-logo alt=""><div class="b bot typ">Escribiendo…</div></div>');
      const typImg = $("#typ img");
      if (typImg) typImg.src = LOGO;
      m.scrollTop = m.scrollHeight;
      const first = setTimeout(function () {
        typingTimers.delete(first);
        const t = $("#typ");
        t.removeAttribute("id");
        const b = $(".b", t);
        b.classList.remove("typ");
        b.textContent = "";
        const words = q[1].split(" ");
        let k = 0;
        (function w() {
          b.textContent += (k ? " " : "") + words[k++];
          m.scrollTop = m.scrollHeight;
          if (k < words.length) {
            const next = setTimeout(function () { typingTimers.delete(next); w(); }, 34);
            typingTimers.add(next);
          } else {
            m.insertAdjacentHTML("beforeend", '<div class="coach">💬 Preguntale a tu entrenador</div>');
            m.scrollTop = m.scrollHeight;
            btn.disabled = false;
            btn.style.display = "none";
          }
        })();
      }, 1100);
      typingTimers.add(first);
    }

    /* ---------- init ---------- */
    renderNut(); renderIni(); renderPro(); renderEnt();
    let seen = false;
    let seenObserver: IntersectionObserver | null = null;
    if ("IntersectionObserver" in window) {
      seenObserver = new IntersectionObserver(function (en) { en.forEach(function (x) { if (x.isIntersecting && !seen) { seen = true; } }); }, { threshold: 0.3 });
      seenObserver.observe(root);
    }

    return () => {
      app.removeEventListener("click", onAppClick);
      $("#v-ini")?.removeEventListener("click", onIniClick);
      $("#v-ent")?.removeEventListener("click", onEntClick);
      $("#v-nut")?.removeEventListener("click", onNutClick);
      if (restTimer) clearInterval(restTimer);
      if (tipTimer) clearTimeout(tipTimer);
      typingTimers.forEach(function (t) { clearTimeout(t); });
      typingTimers.clear();
      seenObserver?.disconnect();
    };
  }, []);

  return (
    <section ref={rootRef} className="vkd" id="demo-app">
      <style dangerouslySetInnerHTML={{ __html: DEMO_CSS }} />

      <div className="vkd-wrap">
        <h2 className="vkd-title">Experimentá vos mismo <span>cómo lo recibiría tu alumno:</span></h2>

        <div className="vkd-stage">
          <div className="ph">
            <div className="app" id="vkapp">
              <div className="statusb"><span>9:41</span><em>5G ▮▮▮</em></div>
              <div className="hdr" id="vkhdr">
                <img data-logo alt="Viking" /><span className="nm">Viking</span>
                <div className="sw" id="vksw" role="switch" aria-label="Cambiar tema claro u oscuro" tabIndex={0}></div>
                <span className="hb"><svg className="ico" viewBox="0 0 24 24"><rect x="3.5" y="5" width="17" height="15" rx="2.5" /><path d="M8 3v4M16 3v4M3.5 10h17" /></svg></span>
                <div className="prf"><b>M</b>Perfil</div>
              </div>
              <div className="tip" id="vktip"></div>

              {/* INICIO */}
              <div className="view on" id="v-ini">
                <h3 className="t">Hola, Martín</h3><p className="sub" id="vkfecha"></p>
                <div className="card"><div className="row" style={{ gap: 8, fontWeight: 600, fontSize: 15 }}><svg className="ico" style={{ stroke: "var(--act)" }} viewBox="0 0 24 24"><path d="M12 3c1 3.5 5 5 5 9.5a5 5 0 0 1-10 0c0-2 1-3 2-4 .3 1.4 1 2 2 2 0-2.5 0-5 1-7.5z" /></svg>1 día de racha</div><div className="week" id="vkweek"></div></div>
                <div className="card scan" data-go="scan"><div className="ib"><svg className="ico" viewBox="0 0 24 24"><path d="M4 8h3l1.5-2h7L17 8h3v11H4z" /><circle cx="12" cy="13" r="3.4" /></svg></div><div className="sp"><b>Escanear comida<span className="beta">Beta</span></b><small>Sacá una foto y obtené los macros</small></div><svg className="ico" viewBox="0 0 24 24"><path d="M12 4l1.5 4 4 1.5-4 1.5L12 15l-1.5-4L6.5 9.5l4-1.5zM18 15l.8 2 2 .8-2 .8L18 21l-.8-2.4-2-.8 2-.8z" /></svg></div>
                <div className="stats"><div><b id="st-ent">4</b><small>Entrenos/sem</small></div><div><b className="n" id="st-peso">0kg</b><small>Peso<br />actual</small></div><div><b id="st-vasos">0</b><small>Vasos hoy</small></div></div>
                <div className="row" style={{ marginBottom: 10 }}><span className="lbl">Entreno de hoy</span><span className="sp"></span><button className="link" data-nav="ent">Ver todos</button></div>
                <div className="card" id="hoyEnt"></div>
                <div className="row" style={{ margin: "18px 0 10px" }}><span className="lbl">Comidas de hoy</span><span className="sp"></span><button className="link" data-nav="nut">Ver plan</button></div>
                <div className="card" id="hoyMeal"></div>
              </div>

              {/* ENTRENOS */}
              <div className="view" id="v-ent"></div>

              {/* NUTRICIÓN */}
              <div className="view" id="v-nut">
                <h3 className="t">Mi Nutrición</h3><p className="sub">Volumen Martin</p>
                <div className="card scan glow" data-go="scan"><div className="ib"><svg className="ico" viewBox="0 0 24 24"><path d="M4 8h3l1.5-2h7L17 8h3v11H4z" /><circle cx="12" cy="13" r="3.4" /></svg></div><div className="sp"><b>Escanear mi comida</b><small>Identifica calorías y macros de tu plato</small></div><svg className="ico" viewBox="0 0 24 24"><path d="M9 6l6 6-6 6" /></svg></div>
                <div id="nutDays"></div>
              </div>

              {/* PROGRESO */}
              <div className="view" id="v-pro">
                <h3 className="t">Mi Progreso</h3><p className="sub">Seguí tu evolución día a día.</p>
                <div className="card" style={{ padding: 20 }}><div className="row"><span className="lbl">Peso corporal</span><span className="sp"></span><button className="link" id="vkpeso">Actualizar</button></div><div className="big"><span id="pesoV">0</span> <small>kg</small></div></div>
                <div className="card" style={{ padding: 20 }}><span className="lbl">Agua diaria</span><div className="drops" id="vkdrops"></div>
                  <div className="agua"><span className="sp" id="vkagtxt"></span><button className="sm2" id="vkmenos">−1</button><button className="btn sm" style={{ height: 46, width: 78, lineHeight: 1.15, fontSize: 13 }} id="vkmas">+1<br />Vaso</button></div></div>
                <div className="card" style={{ padding: 20 }}><span className="lbl">Entrenos</span><div className="trio"><div><b style={{ color: "var(--act)" }} id="pr-c">0</b><small>Completados</small></div><div><b id="pr-t">1</b><small>Totales</small></div><div><b id="pr-a">0%</b><small>Adherencia</small></div></div></div>
              </div>

              {/* SESIÓN DE ENTRENO */}
              <div id="sessWrap" style={{ display: "none" }}>
                <div className="sess-top">
                  <div className="row" style={{ gap: 6 }}><button className="a" id="vkexit">← Salir</button>
                    <div className="c" id="sHead"></div><div className="ring" id="sRing"><span>0%</span></div></div>
                  <div className="bar"><i id="sBar"></i></div>
                </div>
                <div className="view sview on" id="sView"></div>
              </div>

              {/* IA */}
              <div className="chat" id="vkchat">
                <div className="top"><button className="bk" id="vkbk" aria-label="Volver">‹</button><img data-logo alt="" /><div><b>Asistente Viking</b><small>Asistente IA de entrenamiento</small></div></div>
                <div className="msgs" id="msgs"></div>
                <div className="chips" id="chips"></div>
                <div className="inp"><div>Elegí una pregunta de arriba…</div><span>Enviar</span></div>
              </div>

              <nav className="nav" id="vknav">
                <button data-nav="ini" className="on"><span className="c"><svg className="ico" viewBox="0 0 24 24"><path d="M4 11l8-6.5L20 11v8.5a1 1 0 0 1-1 1h-4.5v-6h-5v6H5a1 1 0 0 1-1-1z" /></svg></span>Inicio</button>
                <button data-nav="ent"><span className="c"><svg className="ico" viewBox="0 0 24 24"><path d="M3 12h2m14 0h2M6 8v8M18 8v8M8.5 6v12M15.5 6v12M8.5 12h7" /></svg></span>Entrenos</button>
                <button data-nav="nut"><span className="c"><svg className="ico" viewBox="0 0 24 24"><path d="M12 8.5c-1-1.6-2.6-2.2-4.2-1.7C5.7 7.5 5 9.8 5.8 12.7c.9 3.2 2.7 6 4.4 6.2.8.1 1.2-.4 1.8-.4s1 .5 1.8.4c1.7-.2 3.5-3 4.4-6.2.8-2.9.1-5.2-2-5.9-1.6-.5-3.2.1-4.2 1.7zM12 8.5c0-1.6.7-3 2-3.8" /></svg></span>Nutrición</button>
                <button data-nav="pro"><span className="c"><svg className="ico" viewBox="0 0 24 24"><path d="M4 20h16M7 17v-6M12 17V6M17 17v-9" /></svg></span>Progreso</button>
                <button data-nav="ia"><span className="c"><img data-logo alt="" /></span>IA</button>
              </nav>

              {/* modal genérico */}
              <div className="ov" id="vkov"><div className="md" id="vkmd"></div></div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
