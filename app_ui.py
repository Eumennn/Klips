"""The KLIPS app window: one page served by the helper at http://127.0.0.1:48123/app.

The helper opens it in a browser "app" window (no tabs or address bar). The page only talks to
its own helper, with the X-KLIPS-UI header (see ui_request_ok in clip_helper.py).
"""

PAGE = r"""<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>KLIPS</title>
<link rel="icon" href="/ui/icon.png">
<meta name="theme-color" content="#141318" id="themeColor">
<style>
  :root{
    --page:#ffffff; --side:#f6f5f9; --card:#ffffff; --soft:#f4f3f7; --soft2:#e9e8ef;
    --line:#e7e5ee; --text:#1d1d1f; --mute:#6e6e73; --dim:#a1a1a8;
    --acc:#7c3aed; --accsoft:#7c3aed14; --ok:#22c55e; --warn:#f59e0b;
    --shadow:0 1px 2px #0000000a,0 8px 24px #1d1d1f0f;
    --grad:linear-gradient(135deg,#8b5cf6,#ec4899);
    --spring:cubic-bezier(.34,1.56,.64,1);
    color-scheme:light;
  }
  [data-theme=dark]{
    --page:#141318; --side:#1b1a21; --card:#1f1e25; --soft:#25242b; --soft2:#2f2e36;
    --line:#2c2a33; --text:#f5f5f7; --mute:#a1a1aa; --dim:#6b6a73; --accsoft:#8b5cf626;
    --shadow:0 1px 2px #0006,0 8px 24px #0005;
    color-scheme:dark;
  }
  *{box-sizing:border-box;margin:0;padding:0}
  html,body{height:100%}
  body{background:var(--page);color:var(--text);font-family:"Segoe UI Variable Display","Segoe UI Variable","Segoe UI",-apple-system,BlinkMacSystemFont,system-ui,sans-serif;
    overflow:hidden;transition:background .35s,color .35s;-webkit-font-smoothing:antialiased}
  button{font:inherit;color:inherit}
  body.loading .app{opacity:0}.app{transition:opacity .25s}
  .app{height:100vh;display:grid;grid-template-columns:220px 1fr;min-width:760px}
  /* sidebar */
  .side{background:var(--side);border-right:1px solid var(--line);padding:16px 12px;display:flex;flex-direction:column;min-height:0;transition:background .35s}
  .brand{display:flex;align-items:center;gap:10px;padding:4px 8px 18px}
  .logo{width:30px;height:30px;border-radius:9px;background:var(--grad);display:grid;place-items:center;box-shadow:0 6px 16px #8b5cf655;flex:none}
  .logo svg{width:16px;height:16px}
  .brand b{font-size:15px;font-weight:700;letter-spacing:-.2px;display:block}
  .brand small{font-size:11px;color:var(--dim);font-weight:500;display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:140px}
  .navs{position:relative;display:flex;flex-direction:column;gap:2px}
  .pill{position:absolute;left:0;right:0;top:0;height:38px;border-radius:10px;background:var(--card);box-shadow:var(--shadow);transition:transform .45s var(--spring)}
  .nav{position:relative;display:flex;align-items:center;gap:11px;height:38px;padding:0 12px;border-radius:10px;color:var(--mute);font-size:13.5px;font-weight:500;cursor:pointer;transition:color .2s;border:0;background:none;text-align:left;width:100%}
  .nav:hover{color:var(--text)}
  .nav:focus-visible{outline:2px solid var(--acc);outline-offset:-2px}
  .nav.on{color:var(--text);font-weight:600}
  .nav svg{width:18px;height:18px;flex:none}
  .nav.on svg{color:var(--acc)}
  .nav .n{margin-left:auto;font-size:11px;font-weight:600;color:var(--mute)}
  .sec{font-size:11px;font-weight:600;color:var(--dim);padding:18px 12px 6px}
  .stat{margin-top:auto;padding:14px;border-radius:14px;background:var(--card);box-shadow:var(--shadow)}
  .stat .row1{display:flex;align-items:center;gap:8px;font-size:12.5px;font-weight:600}
  .dot{width:8px;height:8px;border-radius:50%;background:var(--ok);position:relative;flex:none}
  .dot::after{content:"";position:absolute;inset:-4px;border-radius:50%;border:2px solid var(--ok);opacity:0;animation:ping 2.2s infinite}
  .dot.off{background:var(--warn)}.dot.off::after{border-color:var(--warn)}
  @keyframes ping{0%{transform:scale(.6);opacity:.7}100%{transform:scale(1.8);opacity:0}}
  .stat small{display:block;color:var(--mute);font-size:11.5px;margin-top:6px;line-height:1.45}
  /* main */
  .main{display:grid;grid-template-rows:52px 1fr;min-width:0;min-height:0}
  .top{display:flex;align-items:center;gap:10px;padding:0 22px 0 30px}
  .top .sp{flex:1;align-self:stretch}
  /* own title bar buttons, only in the frameless KLIPS window */
  .wc{display:none;align-self:flex-start;margin:0 -22px 0 6px}
  body.framed .wc{display:flex}
  .wc button{width:46px;height:36px;border:0;background:none;color:var(--mute);display:grid;place-items:center;cursor:pointer;transition:background .15s,color .15s}
  .wc button:hover{background:var(--soft2);color:var(--text)}
  .wc button.x:hover{background:#e81123;color:#fff}
  .wc svg{width:11px;height:11px}
  /* macOS: the usual three lights, top left */
  body.mac .wc{display:none}
  .tl{display:none;gap:8px;padding:0 8px 14px}
  body.framed.mac .tl{display:flex}
  .tl button{width:12px;height:12px;border-radius:50%;border:0;padding:0;cursor:pointer;display:grid;place-items:center;color:#0000}
  .tl:hover button{color:#0008}
  .tl svg{width:8px;height:8px}
  .tl .c{background:#ff5f57}.tl .m{background:#febc2e}.tl .z{background:#28c840}
  .search{display:flex;align-items:center;gap:8px;background:var(--soft);border-radius:10px;padding:0 12px;height:34px;width:230px;color:var(--dim);transition:.25s}
  .search:focus-within{background:var(--card);box-shadow:0 0 0 2px var(--acc)}
  .search input{border:0;background:none;outline:none;font:13px inherit;color:var(--text);width:100%}
  .search input::placeholder{color:var(--dim)}
  .theme{display:flex;background:var(--soft);border-radius:20px;padding:3px;gap:2px}
  .theme button{width:30px;height:26px;border-radius:20px;display:grid;place-items:center;color:var(--mute);cursor:pointer;transition:.25s;border:0;background:none}
  .theme button.on{background:var(--card);color:var(--text);box-shadow:var(--shadow)}
  [data-theme=dark] .theme button.on,[data-theme=dark] .seg button.on{background:#3a3844}
  .theme svg{width:14px;height:14px}
  .content{overflow:auto;padding:4px 30px 34px;min-height:0;position:relative}
  .content::-webkit-scrollbar{width:10px}.content::-webkit-scrollbar-thumb{background:var(--soft2);border-radius:9px;border:3px solid var(--page)}
  .view{display:none}.view.on{display:block;animation:fadeUp .45s var(--spring) both}
  @keyframes fadeUp{from{opacity:0;transform:translateY(14px)}}
  h1{font-size:30px;font-weight:700;letter-spacing:-.6px}
  .sub{color:var(--mute);font-size:14px;margin-top:4px}
  .hello{display:flex;align-items:flex-end;gap:16px;margin:4px 0 20px;flex-wrap:wrap}
  .hello .sp{flex:1}
  .chipstat{display:flex;gap:8px;flex-wrap:wrap}
  .chipstat span{font-size:12px;font-weight:600;padding:7px 12px;border-radius:20px;background:var(--soft);color:var(--mute)}
  .banner{display:none;align-items:center;gap:12px;padding:12px 14px 12px 16px;border-radius:14px;background:#f59e0b1f;color:var(--text);font-size:13.5px;font-weight:500;margin-bottom:16px}
  .banner.on{display:flex}.banner span{flex:1}
  .banner.upd{background:var(--accsoft)}
  .banner.upd .btn:disabled{opacity:.6;transform:none;cursor:default}
  /* paste box */
  .spot{display:flex;align-items:center;gap:10px;background:var(--soft);border-radius:16px;padding:7px 7px 7px 16px;margin-bottom:22px;transition:.3s;border:1.5px solid transparent;position:relative;overflow:hidden}
  .spot:focus-within{background:var(--card);border-color:var(--acc);box-shadow:0 0 0 5px var(--accsoft)}
  .spot>svg{color:var(--dim);flex:none}
  .spot input{flex:1;min-width:0;border:0;background:none;outline:none;font:15px inherit;color:var(--text)}
  .spot input::placeholder{color:var(--dim)}
  .spot .bar{position:absolute;left:0;bottom:0;height:3px;width:0;background:var(--grad);transition:width .35s}
  .btn{border:0;border-radius:11px;padding:10px 18px;font:600 13.5px inherit;cursor:pointer;background:var(--grad);color:#fff;transition:transform .3s var(--spring),box-shadow .3s,opacity .2s;box-shadow:0 6px 18px #8b5cf650;white-space:nowrap}
  .btn:hover{transform:scale(1.04)}.btn:active{transform:scale(.96)}
  .btn[disabled]{opacity:.6;pointer-events:none}
  .btn.plain{background:var(--soft);color:var(--text);box-shadow:none;font-weight:500;padding:8px 14px}
  .btn.danger{background:#ef4444;box-shadow:none}
  .seg{display:flex;background:var(--soft2);border-radius:10px;padding:3px;gap:2px;flex:none}
  .spot .seg{background:var(--soft2)}
  .seg button{border:0;background:none;font-size:12.5px;font-weight:500;padding:5px 11px;border-radius:8px;color:var(--mute);cursor:pointer;transition:.25s}
  .seg button.on{background:var(--card);color:var(--text);box-shadow:var(--shadow);font-weight:600}
  /* filters */
  .filters{display:flex;gap:6px;margin-bottom:18px;flex-wrap:wrap}
  .f{font-size:13px;font-weight:500;padding:7px 14px;border-radius:20px;color:var(--mute);cursor:pointer;transition:.25s;border:0;background:none}
  .f:hover{background:var(--soft);color:var(--text)}
  .f.on{background:var(--text);color:var(--page);font-weight:600}
  /* cards */
  .grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:18px}
  .clip{background:var(--card);border-radius:18px;overflow:hidden;box-shadow:var(--shadow);transition:transform .4s var(--spring),box-shadow .3s;animation:pop .55s var(--spring) both;position:relative}
  [data-theme=light] .clip{box-shadow:0 0 0 1px var(--line),var(--shadow)}
  @keyframes pop{from{opacity:0;transform:translateY(18px) scale(.96)}}
  .clip:hover{transform:translateY(-5px) rotate(-.4deg);box-shadow:0 2px 4px #0000000d,0 22px 44px #4c1d9526}
  .th{height:200px;position:relative;overflow:hidden;background:#000}
  .art{position:absolute;inset:-20%;animation:drift 14s ease-in-out infinite alternate}
  .th img,.th video{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;transition:transform 6s ease-out}
  .clip:hover .th img{transform:scale(1.08)}
  @keyframes drift{to{transform:translate(6%,-5%) scale(1.08) rotate(3deg)}}
  .badge{position:absolute;top:10px;left:10px;font-size:11px;font-weight:600;padding:4px 10px;border-radius:20px;background:#ffffffe0;color:#1d1d1f;backdrop-filter:blur(8px)}
  .dur{position:absolute;bottom:10px;right:10px;font-size:11.5px;font-weight:600;padding:3px 8px;border-radius:8px;background:#0000008c;color:#fff;backdrop-filter:blur(8px)}
  .spd{position:absolute;bottom:10px;left:10px;font-size:11px;font-weight:700;padding:3px 8px;border-radius:8px;background:#fff;color:#7c3aed}
  .tools{position:absolute;top:8px;right:8px;display:flex;gap:6px;opacity:0;transform:translateY(-4px);transition:.3s var(--spring)}
  .clip:hover .tools,.clip:focus-within .tools{opacity:1;transform:none}
  .tools button{width:30px;height:30px;border-radius:9px;border:0;background:#000000a0;color:#fff;display:grid;place-items:center;cursor:pointer;backdrop-filter:blur(8px)}
  .tools button:hover{background:#000}
  .tools svg{width:15px;height:15px}
  .th>.badge,.th>.dur,.th>.spd,.th>.tools{z-index:2}
  .sv{background:var(--soft);color:var(--text)}
  [data-theme=dark] .sv{color:var(--text)}
  .meta{display:flex;align-items:center;gap:10px;padding:12px 12px 12px 14px}
  .meta>div{flex:1;min-width:0}
  .meta b{font-size:13.5px;font-weight:600;display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .meta small{color:var(--mute);font-size:12px;display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .cp{width:40px;height:40px;border-radius:12px;border:0;background:var(--accsoft);color:var(--acc);display:grid;place-items:center;cursor:pointer;flex:none;transition:transform .35s var(--spring),background .3s;position:relative}
  [data-theme=dark] .cp{color:#c4b5fd}
  .cp:hover{transform:scale(1.1)}.cp:active{transform:scale(.9)}
  .cp.done{background:var(--ok);color:#fff}
  .cp.bad{background:#ef4444;color:#fff}
  .cp svg{width:18px;height:18px}
  .cp .ring{position:absolute;inset:0;width:40px;height:40px;transform:rotate(-90deg)}
  .empty{text-align:center;padding:60px 20px;color:var(--mute)}
  .empty .big{width:84px;height:84px;margin:0 auto 18px;border-radius:26px;background:var(--grad);display:grid;place-items:center;box-shadow:0 18px 40px #8b5cf650;animation:bob 3s ease-in-out infinite}
  @keyframes bob{50%{transform:translateY(-8px) rotate(-4deg)}}
  .empty b{display:block;font-size:18px;color:var(--text);margin-bottom:6px}
  /* settings */
  .group{margin-bottom:22px}
  .group h3{font-size:13px;font-weight:600;color:var(--mute);margin:0 0 8px 4px}
  .list{background:var(--card);border-radius:16px;box-shadow:var(--shadow);overflow:hidden}
  [data-theme=light] .list{box-shadow:0 0 0 1px var(--line)}
  .row{display:flex;align-items:center;gap:14px;padding:13px 16px}
  .row+.row{border-top:1px solid var(--line)}
  .ico{width:30px;height:30px;border-radius:8px;display:grid;place-items:center;color:#fff;flex:none}
  .ico svg{width:16px;height:16px}
  .row .txt{flex:1;min-width:0}
  .row b{font-size:14px;font-weight:500;display:block}.row .txt span{display:block;color:var(--mute);font-size:12px;margin-top:1px}
  .tg{width:46px;height:28px;border-radius:20px;background:var(--soft2);position:relative;flex:none;cursor:pointer;transition:background .3s;border:0}
  .tg::after{content:"";position:absolute;top:3px;left:3px;width:22px;height:22px;border-radius:50%;background:#fff;box-shadow:0 2px 6px #0003;transition:transform .4s var(--spring)}
  .tg.on{background:var(--acc)}.tg.on::after{transform:translateX(18px)}
  .two{display:grid;grid-template-columns:repeat(auto-fit,minmax(330px,1fr));gap:0 18px}
  /* about */
  .hero{border-radius:20px;padding:34px;background:var(--grad);color:#fff;position:relative;overflow:hidden;margin-bottom:18px}
  .hero::after{content:"";position:absolute;width:340px;height:340px;right:-80px;top:-120px;border-radius:50%;background:#ffffff26;animation:drift 8s ease-in-out infinite alternate}
  .hero h2{font-size:32px;letter-spacing:-.6px;line-height:1.1;position:relative;white-space:pre-line}
  .hero p{opacity:.88;margin-top:8px;font-size:14px;position:relative}
  .nums{display:flex;gap:28px;margin-top:22px;position:relative}
  .nums b{font-size:26px;display:block}.nums span{font-size:12px;opacity:.85}
  a.row,a.nav{color:inherit;text-decoration:none}
  a.nav{color:var(--mute)}
  a.row:hover{background:var(--soft)}
  .toast{position:fixed;left:calc(50% + 110px);bottom:26px;transform:translate(-50%,30px) scale(.9);opacity:0;background:var(--text);color:var(--page);font-size:13px;font-weight:600;padding:11px 18px;border-radius:14px;display:flex;gap:9px;align-items:center;box-shadow:0 18px 50px #0004;transition:.45s var(--spring);pointer-events:none;z-index:5;max-width:520px}
  .toast.on{opacity:1;transform:translate(-50%,0) scale(1)}
  .toast.bad svg{display:none}
  @media (prefers-reduced-motion:reduce){*,*::before,*::after{animation:none!important;transition:none!important}}
</style>
</head>
<body class="loading">
<div class="app">
  <aside class="side">
    <div class="brand pywebview-drag-region">
      <div class="logo"><svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round"><circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M8.6 7.6 20 18M8.6 16.4 20 6"/></svg></div>
      <div><b>KLIPS</b><small data-i="tag"></small></div>
    </div>
    <div class="navs" id="navs">
      <div class="pill" id="pill"></div>
      <button class="nav on" data-v="clips"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="16" rx="4"/><path d="m10 9 5 3-5 3z" fill="currentColor"/></svg><span data-i="nav_clips"></span><span class="n" id="navCount"></span></button>
      <button class="nav" data-v="settings"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/></svg><span data-i="nav_settings"></span></button>
      <button class="nav" data-v="about"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/></svg><span data-i="nav_about"></span></button>
    </div>
    <div class="sec" data-i="quick"></div>
    <button class="nav" id="openFolder"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg><span data-i="folder"></span></button>
    <a class="nav" href="https://klips.click/#android" target="_blank" rel="noopener"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="7" y="2" width="10" height="20" rx="3"/><path d="M11 18h2"/></svg><span data-i="phone"></span></a>
    <div class="stat">
      <div class="row1"><span class="dot" id="dot"></span><span id="stState"></span></div>
      <small id="stExt"></small>
      <small id="stWeek"></small>
    </div>
  </aside>

  <div class="main">
    <div class="top pywebview-drag-region" id="topBar">
      <label class="search" id="searchBox"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/></svg><input id="search" data-ip="search"></label>
      <span class="sp pywebview-drag-region"></span>
      <div class="theme" id="themeBtns">
        <button data-t="light" data-it="light"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg></button>
        <button data-t="dark" data-it="dark"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/></svg></button>
      </div>
    </div>

    <div class="content" id="content">
      <section class="view on" id="clips">
        <div class="hello">
          <div><h1 data-i="clips_title"></h1><div class="sub" data-i="clips_sub"></div></div>
          <span class="sp"></span>
          <div class="chipstat" id="chips"></div>
        </div>
        <div class="banner upd" id="upd" role="status"><span id="updText"></span><button class="btn" id="updGo" data-i="upd_btn"></button></div>
        <div class="banner" id="paused"><span data-i="paused_b"></span><button class="btn" id="turnOn" data-i="turn_on"></button></div>
        <form class="spot" id="spot">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/></svg>
          <input id="link" data-ip="paste_ph" autocomplete="off" spellcheck="false">
          <div class="seg" id="fmt"><button type="button" class="on" data-f="mp4" data-i="video"></button><button type="button" data-f="mp3" data-i="audio"></button></div>
          <button class="btn" id="go" data-i="copy"></button>
          <i class="bar" id="bar"></i>
        </form>
        <div class="filters" id="filters"></div>
        <div class="grid" id="grid"></div>
        <div class="empty" id="empty" hidden>
          <div class="big"><svg width="38" height="38" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round"><circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M8.6 7.6 20 18M8.6 16.4 20 6"/></svg></div>
          <b id="emptyT"></b><span id="emptyS"></span>
        </div>
      </section>

      <section class="view" id="settings">
        <div class="hello"><div><h1 data-i="set_title"></h1><div class="sub" data-i="set_sub"></div></div></div>
        <div class="two">
          <div>
            <div class="group"><h3 data-i="g_service"></h3><div class="list">
              <div class="row"><div class="ico" style="background:#22c55e"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M13 2 4 14h7l-1 8 9-12h-7z"/></svg></div><div class="txt"><b data-i="s_active"></b><span data-i="s_active_d"></span></div><button class="tg" data-k="active"></button></div>
              <div class="row" id="rowAuto"><div class="ico" style="background:#3b82f6"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M12 3v9M6.3 7.3a8 8 0 1 0 11.4 0"/></svg></div><div class="txt"><b data-i="s_auto"></b><span data-i="s_auto_d"></span></div><button class="tg" data-k="autostart"></button></div>
              <div class="row"><div class="ico" style="background:#64748b"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M14 4h6v6M20 4l-8 8M10 6H6a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-4"/></svg></div><div class="txt"><b data-i="s_setup"></b><span data-i="s_setup_d"></span></div><button class="btn plain" id="wizard" data-i="open_btn"></button></div>
            </div></div>
            <div class="group"><h3 data-i="g_look"></h3><div class="list">
              <div class="row"><div class="ico" style="background:#8b5cf6"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 0 0 18z" fill="currentColor"/></svg></div><div class="txt"><b data-i="s_theme"></b></div>
                <div class="seg" id="themeSeg"><button data-t="light" data-i="light"></button><button data-t="dark" data-i="dark"></button><button data-t="system" data-i="system"></button></div></div>
              <div class="row"><div class="ico" style="background:#ec4899"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><rect x="3" y="5" width="18" height="14" rx="3"/><path d="M8 12h8"/></svg></div><div class="txt"><b data-i="s_ext"></b><span data-i="s_ext_d"></span></div></div>
            </div></div>
          </div>
          <div>
            <div class="group"><h3 data-i="g_list"></h3><div class="list">
              <div class="row"><div class="ico" style="background:#f59e0b"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M4 6h16M4 12h16M4 18h10"/></svg></div><div class="txt"><b data-i="s_hist"></b><span data-i="s_hist_d"></span></div><button class="tg" data-k="history"></button></div>
              <div class="row"><div class="ico" style="background:#ef4444"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14"/></svg></div><div class="txt"><b data-i="s_clear"></b><span data-i="s_clear_d"></span></div><button class="btn plain" id="clearHist" data-i="clear_btn"></button></div>
              <div class="row"><div class="ico" style="background:#14b8a6"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M12 8v4l3 2"/><circle cx="12" cy="12" r="9"/></svg></div><div class="txt"><b data-i="s_temp"></b><span data-i="s_temp_d"></span></div><button class="btn plain" id="cleanTemp" data-i="del_btn"></button></div>
            </div></div>
          </div>
        </div>
      </section>

      <section class="view" id="about">
        <div class="hero">
          <h2 data-i="about_title"></h2>
          <p data-i="about_sub"></p>
          <div class="nums"><div><b id="nWeek">0</b><span data-i="n_week"></span></div><div><b id="nTotal">0</b><span data-i="n_total"></span></div><div><b id="nVer"></b><span data-i="n_ver"></span></div></div>
        </div>
        <div class="list">
          <a class="row" href="https://klips.click" target="_blank" rel="noopener"><div class="ico" style="background:#8b5cf6"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/></svg></div><div class="txt"><b>klips.click</b><span data-i="a_site"></span></div></a>
          <a class="row" href="https://github.com/Eumennn/Klips" target="_blank" rel="noopener"><div class="ico" style="background:#334155"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M8 9l-4 3 4 3M16 9l4 3-4 3M14 5l-4 14"/></svg></div><div class="txt"><b>GitHub</b><span data-i="a_code"></span></div></a>
          <a class="row" href="https://github.com/Eumennn/Klips/issues" target="_blank" rel="noopener"><div class="ico" style="background:#ec4899"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M4 5h16v11H8l-4 4z"/></svg></div><div class="txt"><b data-i="a_bug"></b><span data-i="a_bug_d"></span></div></a>
        </div>
      </section>
    </div>
  </div>
</div>
<div class="toast" id="toast"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#22c55e" stroke-width="3"><path d="m5 12 5 5 9-10"/></svg><span id="toastT"></span></div>

<script>
"use strict";
const L = {
 en:{tag:"Copy videos, not links",nav_clips:"Clips",nav_settings:"Settings",nav_about:"About",quick:"Quick",folder:"Clips folder",phone:"Get it on your phone",
  st_on:"Ready",st_off:"Paused",ext_ok:"Extension connected",ext_no:"Extension not connected yet",week:"{n} clips this week",
  clips_title:"Clips",clips_sub:"Every video you copy shows up here. Copy it again with one click.",chip_week:"{n} this week",chip_last:"last one {ago}",
  paste_ph:"Paste a video link and the video itself gets copied",copy:"Copy",video:"Video",audio:"Audio",all:"All",search:"Search clips",
  copied:"Copied. Paste with {key}",working:"Copying…",failed:"Couldn't copy this video.",empty_t:"No clips yet",empty_s:"Press Klip under a video, or paste a link above.",
  nores:"No clips match.",paused_b:"KLIPS is paused, so videos won't be copied.",turn_on:"Turn on",open_src:"Open the original",remove:"Remove from list",copy_again:"Copy again",upd_b:"KLIPS {v} is out. It installs in under a minute.",upd_btn:"Update",upd_busy:"Updating… {pct}%",upd_fail:"The update didn't work. Try again in a few minutes.",save:"Save to Downloads",saved:"Saved to Downloads: {name}",
  set_title:"Settings",set_sub:"Changes are saved right away.",g_service:"Service",s_active:"KLIPS is on",s_active_d:"Turn off to pause copying.",
  s_auto:"Start with the computer",s_auto_d:"So the extension always finds KLIPS.",s_setup:"Setup and troubleshooting",s_setup_d:"Opens the setup window.",open_btn:"Open",
  g_list:"Clip list",s_hist:"Remember my clips",s_hist_d:"The list stays on this computer.",s_clear:"Clear the list",s_clear_d:"Removes every clip and picture from the list.",clear_btn:"Clear",sure:"Sure?",
  s_temp:"Delete temporary files",s_temp_d:"Copied videos are deleted after 10 minutes anyway.",del_btn:"Delete",done:"Done",
  g_look:"Look",s_theme:"Theme",light:"Light",dark:"Dark",system:"System",s_ext:"Quality, speed and keeping copies",s_ext_d:"These are in the extension: right-click the Klip button.",
  about_title:"Copy videos.\nNot links.",about_sub:"Press Klip, then paste in any chat. The video itself goes.",n_week:"this week",n_total:"in the list",n_ver:"version",
  a_site:"Website and help",a_code:"Open source, MIT",a_bug:"Report a problem",a_bug_d:"Opens GitHub issues"},
 tr:{tag:"Video kopyala, link değil",nav_clips:"Klipler",nav_settings:"Ayarlar",nav_about:"Hakkında",quick:"Hızlı",folder:"Klip klasörü",phone:"Telefona kur",
  st_on:"Hazır",st_off:"Duraklatıldı",ext_ok:"Eklenti bağlı",ext_no:"Eklenti henüz bağlanmadı",week:"Bu hafta {n} klip",
  clips_title:"Klipler",clips_sub:"Kopyaladığın her video burada. Tekrar kopyalamak için tek tık.",chip_week:"bu hafta {n}",chip_last:"son klip {ago}",
  paste_ph:"Bir video bağlantısı yapıştır, videonun kendisi kopyalansın",copy:"Kopyala",video:"Video",audio:"Ses",all:"Tümü",search:"Kliplerde ara",
  copied:"Kopyalandı. {key} ile yapıştır",working:"Kopyalanıyor…",failed:"Bu video kopyalanamadı.",empty_t:"Henüz klip yok",empty_s:"Bir videonun altındaki Klip'e bas ya da yukarıya bir bağlantı yapıştır.",
  nores:"Eşleşen klip yok.",paused_b:"KLIPS duraklatıldı, videolar kopyalanmaz.",turn_on:"Aç",open_src:"Orijinalini aç",remove:"Listeden kaldır",copy_again:"Tekrar kopyala",upd_b:"KLIPS {v} çıktı. Bir dakikadan kısa sürede kurulur.",upd_btn:"Güncelle",upd_busy:"Güncelleniyor… %{pct}",upd_fail:"Güncelleme olmadı. Birkaç dakika sonra tekrar dene.",save:"İndirilenler'e kaydet",saved:"İndirilenler'e kaydedildi: {name}",
  set_title:"Ayarlar",set_sub:"Değişiklikler hemen kaydedilir.",g_service:"Servis",s_active:"KLIPS açık",s_active_d:"Kopyalamayı durdurmak için kapat.",
  s_auto:"Bilgisayarla başlat",s_auto_d:"Eklenti KLIPS'i hep bulsun.",s_setup:"Kurulum ve sorun giderme",s_setup_d:"Kurulum penceresini açar.",open_btn:"Aç",
  g_list:"Klip listesi",s_hist:"Kliplerimi hatırla",s_hist_d:"Liste sadece bu bilgisayarda tutulur.",s_clear:"Listeyi temizle",s_clear_d:"Listedeki tüm klipleri ve resimleri siler.",clear_btn:"Temizle",sure:"Emin misin?",
  s_temp:"Geçici dosyaları sil",s_temp_d:"Kopyalanan videolar zaten 10 dakika sonra silinir.",del_btn:"Sil",done:"Tamam",
  g_look:"Görünüm",s_theme:"Tema",light:"Açık",dark:"Koyu",system:"Sistem",s_ext:"Kalite, hız ve kopyaları saklama",s_ext_d:"Bunlar eklentide: Klip düğmesine sağ tıkla.",
  about_title:"Videoları kopyala.\nLinkleri değil.",about_sub:"Klip'e bas, sohbette yapıştır. Videonun kendisi gider.",n_week:"bu hafta",n_total:"listede",n_ver:"sürüm",
  a_site:"Site ve yardım",a_code:"Açık kaynak, MIT",a_bug:"Sorun bildir",a_bug_d:"GitHub'da bildirim açar"},
 es:{tag:"Vídeos, no enlaces",nav_clips:"Clips",nav_settings:"Ajustes",nav_about:"Acerca de",quick:"Rápido",folder:"Carpeta de clips",phone:"Instálalo en el móvil",
  st_on:"Listo",st_off:"En pausa",ext_ok:"Extensión conectada",ext_no:"La extensión aún no está conectada",week:"{n} clips esta semana",
  clips_title:"Clips",clips_sub:"Cada vídeo que copias aparece aquí. Vuelve a copiarlo con un clic.",chip_week:"{n} esta semana",chip_last:"último {ago}",
  paste_ph:"Pega un enlace de vídeo y se copia el vídeo en sí",copy:"Copiar",video:"Vídeo",audio:"Audio",all:"Todos",search:"Buscar clips",
  copied:"Copiado. Pega con {key}",working:"Copiando…",failed:"No se pudo copiar este vídeo.",empty_t:"Aún no hay clips",empty_s:"Pulsa Klip debajo de un vídeo o pega un enlace arriba.",
  nores:"Ningún clip coincide.",paused_b:"KLIPS está en pausa, así que no se copian vídeos.",turn_on:"Activar",open_src:"Abrir el original",remove:"Quitar de la lista",copy_again:"Copiar otra vez",upd_b:"Ya está KLIPS {v}. Se instala en menos de un minuto.",upd_btn:"Actualizar",upd_busy:"Actualizando… {pct} %",upd_fail:"La actualización no funcionó. Inténtalo de nuevo en unos minutos.",save:"Guardar en Descargas",saved:"Guardado en Descargas: {name}",
  set_title:"Ajustes",set_sub:"Los cambios se guardan al momento.",g_service:"Servicio",s_active:"KLIPS está activado",s_active_d:"Desactívalo para pausar la copia.",
  s_auto:"Iniciar con el ordenador",s_auto_d:"Para que la extensión siempre encuentre KLIPS.",s_setup:"Instalación y problemas",s_setup_d:"Abre la ventana de instalación.",open_btn:"Abrir",
  g_list:"Lista de clips",s_hist:"Recordar mis clips",s_hist_d:"La lista se queda en este ordenador.",s_clear:"Vaciar la lista",s_clear_d:"Quita todos los clips e imágenes de la lista.",clear_btn:"Vaciar",sure:"¿Seguro?",
  s_temp:"Borrar archivos temporales",s_temp_d:"Los vídeos copiados se borran a los 10 minutos de todos modos.",del_btn:"Borrar",done:"Hecho",
  g_look:"Aspecto",s_theme:"Tema",light:"Claro",dark:"Oscuro",system:"Sistema",s_ext:"Calidad, velocidad y guardar copias",s_ext_d:"Están en la extensión: clic derecho en el botón Klip.",
  about_title:"Copia vídeos.\nNo enlaces.",about_sub:"Pulsa Klip y pega en cualquier chat. Se envía el vídeo en sí.",n_week:"esta semana",n_total:"en la lista",n_ver:"versión",
  a_site:"Web y ayuda",a_code:"Código abierto, MIT",a_bug:"Informar de un problema",a_bug_d:"Abre GitHub issues"},
 it:{tag:"Video, non link",nav_clips:"Clip",nav_settings:"Impostazioni",nav_about:"Info",quick:"Rapido",folder:"Cartella clip",phone:"Installalo sul telefono",
  st_on:"Pronto",st_off:"In pausa",ext_ok:"Estensione collegata",ext_no:"Estensione non ancora collegata",week:"{n} clip questa settimana",
  clips_title:"Clip",clips_sub:"Ogni video che copi compare qui. Ricopialo con un clic.",chip_week:"{n} questa settimana",chip_last:"ultima {ago}",
  paste_ph:"Incolla un link e viene copiato il video stesso",copy:"Copia",video:"Video",audio:"Audio",all:"Tutte",search:"Cerca clip",
  copied:"Copiato. Incolla con {key}",working:"Copia in corso…",failed:"Impossibile copiare questo video.",empty_t:"Ancora nessuna clip",empty_s:"Premi Klip sotto un video o incolla un link qui sopra.",
  nores:"Nessuna clip corrisponde.",paused_b:"KLIPS è in pausa, quindi i video non vengono copiati.",turn_on:"Attiva",open_src:"Apri l'originale",remove:"Togli dalla lista",copy_again:"Copia di nuovo",upd_b:"È uscito KLIPS {v}. Si installa in meno di un minuto.",upd_btn:"Aggiorna",upd_busy:"Aggiornamento… {pct}%",upd_fail:"L'aggiornamento non è riuscito. Riprova tra qualche minuto.",save:"Salva in Download",saved:"Salvato in Download: {name}",
  set_title:"Impostazioni",set_sub:"Le modifiche vengono salvate subito.",g_service:"Servizio",s_active:"KLIPS è attivo",s_active_d:"Disattivalo per mettere in pausa.",
  s_auto:"Avvia con il computer",s_auto_d:"Così l'estensione trova sempre KLIPS.",s_setup:"Installazione e problemi",s_setup_d:"Apre la finestra di installazione.",open_btn:"Apri",
  g_list:"Lista clip",s_hist:"Ricorda le mie clip",s_hist_d:"La lista resta su questo computer.",s_clear:"Svuota la lista",s_clear_d:"Toglie tutte le clip e le immagini dalla lista.",clear_btn:"Svuota",sure:"Sicuro?",
  s_temp:"Elimina i file temporanei",s_temp_d:"I video copiati vengono comunque eliminati dopo 10 minuti.",del_btn:"Elimina",done:"Fatto",
  g_look:"Aspetto",s_theme:"Tema",light:"Chiaro",dark:"Scuro",system:"Sistema",s_ext:"Qualità, velocità e copie salvate",s_ext_d:"Sono nell'estensione: clic destro sul pulsante Klip.",
  about_title:"Copia i video.\nNon i link.",about_sub:"Premi Klip e incolla in qualsiasi chat. Parte il video stesso.",n_week:"questa settimana",n_total:"nella lista",n_ver:"versione",
  a_site:"Sito e aiuto",a_code:"Open source, MIT",a_bug:"Segnala un problema",a_bug_d:"Apre GitHub issues"},
 fr:{tag:"Les vidéos, pas les liens",nav_clips:"Clips",nav_settings:"Paramètres",nav_about:"À propos",quick:"Raccourcis",folder:"Dossier des clips",phone:"L'installer sur le téléphone",
  st_on:"Prêt",st_off:"En pause",ext_ok:"Extension connectée",ext_no:"Extension pas encore connectée",week:"{n} clips cette semaine",
  clips_title:"Clips",clips_sub:"Chaque vidéo copiée apparaît ici. Recopiez-la en un clic.",chip_week:"{n} cette semaine",chip_last:"dernier {ago}",
  paste_ph:"Collez un lien et la vidéo elle-même est copiée",copy:"Copier",video:"Vidéo",audio:"Audio",all:"Tous",search:"Chercher un clip",
  copied:"Copié. Collez avec {key}",working:"Copie…",failed:"Impossible de copier cette vidéo.",empty_t:"Pas encore de clips",empty_s:"Appuyez sur Klip sous une vidéo ou collez un lien ci-dessus.",
  nores:"Aucun clip ne correspond.",paused_b:"KLIPS est en pause : les vidéos ne sont pas copiées.",turn_on:"Activer",open_src:"Ouvrir l'original",remove:"Retirer de la liste",copy_again:"Copier à nouveau",upd_b:"KLIPS {v} est sorti. Il s'installe en moins d'une minute.",upd_btn:"Mettre à jour",upd_busy:"Mise à jour… {pct} %",upd_fail:"La mise à jour n'a pas marché. Réessayez dans quelques minutes.",save:"Enregistrer dans Téléchargements",saved:"Enregistré dans Téléchargements : {name}",
  set_title:"Paramètres",set_sub:"Les changements sont enregistrés tout de suite.",g_service:"Service",s_active:"KLIPS est activé",s_active_d:"Désactivez pour mettre la copie en pause.",
  s_auto:"Lancer au démarrage",s_auto_d:"Pour que l'extension trouve toujours KLIPS.",s_setup:"Installation et dépannage",s_setup_d:"Ouvre la fenêtre d'installation.",open_btn:"Ouvrir",
  g_list:"Liste des clips",s_hist:"Se souvenir de mes clips",s_hist_d:"La liste reste sur cet ordinateur.",s_clear:"Vider la liste",s_clear_d:"Retire tous les clips et images de la liste.",clear_btn:"Vider",sure:"Sûr ?",
  s_temp:"Supprimer les fichiers temporaires",s_temp_d:"Les vidéos copiées sont de toute façon supprimées après 10 minutes.",del_btn:"Supprimer",done:"Fait",
  g_look:"Apparence",s_theme:"Thème",light:"Clair",dark:"Sombre",system:"Système",s_ext:"Qualité, vitesse et copies gardées",s_ext_d:"C'est dans l'extension : clic droit sur le bouton Klip.",
  about_title:"Copiez les vidéos.\nPas les liens.",about_sub:"Appuyez sur Klip, collez dans n'importe quel chat. La vidéo elle-même part.",n_week:"cette semaine",n_total:"dans la liste",n_ver:"version",
  a_site:"Site et aide",a_code:"Open source, MIT",a_bug:"Signaler un problème",a_bug_d:"Ouvre GitHub issues"},
 de:{tag:"Videos statt Links",nav_clips:"Clips",nav_settings:"Einstellungen",nav_about:"Info",quick:"Schnell",folder:"Clip-Ordner",phone:"Aufs Handy holen",
  st_on:"Bereit",st_off:"Pausiert",ext_ok:"Erweiterung verbunden",ext_no:"Erweiterung noch nicht verbunden",week:"{n} Clips diese Woche",
  clips_title:"Clips",clips_sub:"Jedes kopierte Video erscheint hier. Mit einem Klick erneut kopieren.",chip_week:"{n} diese Woche",chip_last:"letzter {ago}",
  paste_ph:"Videolink einfügen, dann wird das Video selbst kopiert",copy:"Kopieren",video:"Video",audio:"Ton",all:"Alle",search:"Clips suchen",
  copied:"Kopiert. Mit {key} einfügen",working:"Wird kopiert…",failed:"Dieses Video konnte nicht kopiert werden.",empty_t:"Noch keine Clips",empty_s:"Drück unter einem Video auf Klip oder füge oben einen Link ein.",
  nores:"Keine passenden Clips.",paused_b:"KLIPS ist pausiert, Videos werden nicht kopiert.",turn_on:"Einschalten",open_src:"Original öffnen",remove:"Aus der Liste entfernen",copy_again:"Erneut kopieren",upd_b:"KLIPS {v} ist da. Die Installation dauert unter einer Minute.",upd_btn:"Aktualisieren",upd_busy:"Wird aktualisiert… {pct} %",upd_fail:"Das Update hat nicht geklappt. Versuch es in ein paar Minuten noch einmal.",save:"In Downloads speichern",saved:"In Downloads gespeichert: {name}",
  set_title:"Einstellungen",set_sub:"Änderungen werden sofort gespeichert.",g_service:"Dienst",s_active:"KLIPS ist an",s_active_d:"Ausschalten, um das Kopieren zu pausieren.",
  s_auto:"Mit dem Computer starten",s_auto_d:"Damit die Erweiterung KLIPS immer findet.",s_setup:"Einrichtung und Hilfe",s_setup_d:"Öffnet das Einrichtungsfenster.",open_btn:"Öffnen",
  g_list:"Clip-Liste",s_hist:"Meine Clips merken",s_hist_d:"Die Liste bleibt auf diesem Computer.",s_clear:"Liste leeren",s_clear_d:"Entfernt alle Clips und Bilder aus der Liste.",clear_btn:"Leeren",sure:"Sicher?",
  s_temp:"Temporäre Dateien löschen",s_temp_d:"Kopierte Videos werden ohnehin nach 10 Minuten gelöscht.",del_btn:"Löschen",done:"Fertig",
  g_look:"Aussehen",s_theme:"Design",light:"Hell",dark:"Dunkel",system:"System",s_ext:"Qualität, Tempo und Kopien behalten",s_ext_d:"Das steht in der Erweiterung: Rechtsklick auf die Klip-Taste.",
  about_title:"Videos kopieren.\nKeine Links.",about_sub:"Drück Klip und füge in jeden Chat ein. Das Video selbst geht raus.",n_week:"diese Woche",n_total:"in der Liste",n_ver:"Version",
  a_site:"Website und Hilfe",a_code:"Open Source, MIT",a_bug:"Problem melden",a_bug_d:"Öffnet GitHub Issues"}
};
const H = {"X-KLIPS-UI": "1"};
const $ = (id) => document.getElementById(id);
let lang = "en", S = {}, CLIPS = [], filter = "all", busy = false;

const t = (k, v) => { let s = (L[lang] && L[lang][k]) || L.en[k] || k; for (const a in (v || {})) s = s.replace("{" + a + "}", v[a]); return s; };
async function api(path) {
  const r = await fetch(path, { headers: H, cache: "no-store" });
  if (!r.ok) throw new Error("HTTP " + r.status);
  return r.json();
}
function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
function svg(markup) { const d = document.createElement("div"); d.innerHTML = markup; return d.firstChild; }
const ICON_COPY = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"><rect x="8" y="8" width="12" height="12" rx="3"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/></svg>';
const ICON_OK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"><path d="m5 12 5 5 9-10"/></svg>';
const ICON_X = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg>';
const ICON_SAVE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v11M7 10l5 5 5-5M5 20h14"/></svg>';
const ICON_OPEN = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M14 4h6v6M20 4l-8 8M10 6H6a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-4"/></svg>';
const ICON_DEL = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14"/></svg>';
const SITE_COLORS = { TikTok: ["#fb923c", "#db2777"], Instagram: ["#a855f7", "#f97316"], X: ["#94a3b8", "#334155"], YouTube: ["#f87171", "#b91c1c"], Reddit: ["#fb923c", "#ea580c"], LinkedIn: ["#60a5fa", "#1d4ed8"], Twitch: ["#a78bfa", "#6d28d9"] };

/* ---------- theme ---------- */
function applyTheme() {
  const pref = localStorage.getItem("klips-theme") || "system";
  const dark = pref === "dark" || (pref === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  document.getElementById("themeColor").content = dark ? "#141318" : "#ffffff";   // browser window title bar
  document.querySelectorAll("#themeBtns button").forEach(b => b.classList.toggle("on", b.dataset.t === (dark ? "dark" : "light")));
  document.querySelectorAll("#themeSeg button").forEach(b => b.classList.toggle("on", b.dataset.t === pref));
}
document.querySelectorAll("[data-t]").forEach(b => b.onclick = () => { localStorage.setItem("klips-theme", b.dataset.t); applyTheme(); });
matchMedia("(prefers-color-scheme: dark)").addEventListener("change", applyTheme);
applyTheme();

/* ---------- own title bar (frameless KLIPS window) ---------- */
function setupFrame() {
  if (!window.pywebview || !window.pywebview.api || typeof window.pywebview.api.close !== "function"
      || document.body.classList.contains("framed")) return;
  document.body.classList.add("framed");
  const api = window.pywebview.api;
  const icons = {
    min: '<svg viewBox="0 0 12 12"><path d="M1 6h10" stroke="currentColor" stroke-width="1.2"/></svg>',
    max: '<svg viewBox="0 0 12 12" fill="none"><rect x="1.5" y="1.5" width="9" height="9" rx="1.5" stroke="currentColor" stroke-width="1.2"/></svg>',
    x: '<svg viewBox="0 0 12 12"><path d="M2 2l8 8M10 2l-8 8" stroke="currentColor" stroke-width="1.2"/></svg>',
  };
  const wc = el("div", "wc");
  [["min", () => api.minimize()], ["max", () => api.toggle_max()], ["x", () => api.close()]].forEach(([k, fn]) => {
    const b = el("button", k === "x" ? "x" : "");
    b.appendChild(svg(icons[k]));
    b.onclick = fn;
    wc.appendChild(b);
  });
  const bar = document.getElementById("topBar");
  bar.appendChild(wc);
  if (/Mac/.test(navigator.platform || navigator.userAgent)) {
    document.body.classList.add("mac");
    const tl = el("div", "tl pywebview-drag-region");
    const glyph = {
      c: '<svg viewBox="0 0 8 8"><path d="M1.5 1.5l5 5M6.5 1.5l-5 5" stroke="currentColor" stroke-width="1.2"/></svg>',
      m: '<svg viewBox="0 0 8 8"><path d="M1 4h6" stroke="currentColor" stroke-width="1.2"/></svg>',
      z: '<svg viewBox="0 0 8 8"><path d="M2 2h4v4z M6 6H2V2z" fill="currentColor"/></svg>',
    };
    [["c", () => api.close()], ["m", () => api.minimize()], ["z", () => api.toggle_max()]].forEach(([k, fn]) => {
      const b = el("button", k);
      b.appendChild(svg(glyph[k]));
      b.onclick = fn;
      tl.appendChild(b);
    });
    document.querySelector(".side").prepend(tl);
  }
  bar.addEventListener("dblclick", (e) => { if (e.target.classList.contains("pywebview-drag-region")) api.toggle_max(); });
}
window.addEventListener("pywebviewready", setupFrame);
setupFrame();
// macOS (WebKit) can announce pywebview before this script listens, or before its api is filled in
(function retryFrame(n) {
  if (document.body.classList.contains("framed") || n <= 0) return;
  setTimeout(() => { setupFrame(); retryFrame(n - 1); }, 250);
})(40);

/* ---------- text ---------- */
function applyText() {
  document.documentElement.lang = lang;
  document.querySelectorAll("[data-i]").forEach(e => e.textContent = t(e.dataset.i));
  document.querySelectorAll("[data-ip]").forEach(e => e.placeholder = t(e.dataset.ip));
  document.querySelectorAll("[data-it]").forEach(e => e.title = t(e.dataset.it));
}

/* ---------- navigation ---------- */
const pill = $("pill"), navs = [...document.querySelectorAll("#navs .nav")];
function show(v) {
  navs.forEach(n => n.classList.toggle("on", n.dataset.v === v));
  const on = navs.find(n => n.dataset.v === v); pill.style.transform = "translateY(" + on.offsetTop + "px)";
  document.querySelectorAll(".view").forEach(s => s.classList.toggle("on", s.id === v));
  $("searchBox").style.visibility = v === "clips" ? "visible" : "hidden";
}
navs.forEach(n => n.onclick = () => show(n.dataset.v));

/* ---------- helpers ---------- */
function ago(ts) {
  const s = Math.round(Date.now() / 1000 - ts), rtf = new Intl.RelativeTimeFormat(lang, { numeric: "auto" });
  if (s < 60) return rtf.format(0, "second");
  if (s < 3600) return rtf.format(-Math.floor(s / 60), "minute");
  if (s < 86400) return rtf.format(-Math.floor(s / 3600), "hour");
  return rtf.format(-Math.floor(s / 86400), "day");
}
const mb = (b) => (b / 1048576).toLocaleString(lang, { maximumFractionDigits: 1 }) + " MB";
const dur = (d) => Math.floor(d / 60) + ":" + String(Math.round(d % 60)).padStart(2, "0");
const pasteKey = () => S.platform === "darwin" ? "⌘V" : "Ctrl+V";
let toastTimer;
function toast(msg, bad) {
  $("toastT").textContent = msg; $("toast").classList.toggle("bad", !!bad); $("toast").classList.add("on");
  clearTimeout(toastTimer); toastTimer = setTimeout(() => $("toast").classList.remove("on"), bad ? 4200 : 2200);
}
const errText = (r) => (lang === "tr" && r && r.error) ? r.error : t("failed");

/* ---------- copying ---------- */
async function runClip(url, fmt, speed, onPct) {
  const job = (Math.random().toString(36).slice(2) + "000000").slice(0, 12);
  const qs = new URLSearchParams({ url, job });
  if (fmt === "mp3") qs.set("format", "mp3");
  if (speed) qs.set("speed", speed);
  const timer = setInterval(() => api("/progress?job=" + job).then(p => onPct(p.pct)).catch(() => {}), 400);
  try { return await (await fetch("/clip?" + qs, { headers: H, cache: "no-store" })).json(); }   // errors come with 500 too
  catch (e) { return { success: false }; }
  finally { clearInterval(timer); }
}
function ring(btn, pct) {
  let r = btn.querySelector(".ring");
  if (!r) { r = svg('<svg class="ring" viewBox="0 0 40 40"><circle cx="20" cy="20" r="17" fill="none" stroke="currentColor" stroke-opacity=".2" stroke-width="3"/><circle class="arc" cx="20" cy="20" r="17" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-dasharray="107" stroke-dashoffset="107"/></svg>'); btn.appendChild(r); }
  r.querySelector(".arc").style.strokeDashoffset = 107 - 107 * Math.max(4, pct) / 100;
}
function flash(btn, ok, icon = ICON_COPY) {
  btn.querySelector(".ring")?.remove();
  btn.classList.add(ok ? "done" : "bad"); btn.innerHTML = ok ? ICON_OK : ICON_X;
  setTimeout(() => { btn.classList.remove("done", "bad"); btn.innerHTML = icon; }, 1800);
}
async function copyClip(c, btn) {
  if (btn.dataset.busy) return; btn.dataset.busy = "1";
  try {
    const r = await api("/ui/copy?id=" + encodeURIComponent(c.id));
    let res = r;
    if (!r.ok && r.reclip) {
      ring(btn, 4);
      const x = await runClip(c.url, c.fmt, c.speed, p => ring(btn, p));
      res = { ok: !!x.success, error: x.error };
    }
    flash(btn, res.ok);
    if (res.ok) toast(t("copied", { key: pasteKey() })); else toast(errText(res), true);
  } catch (e) { flash(btn, false); toast(t("failed"), true); }
  delete btn.dataset.busy; refresh();
}
async function saveClip(c, btn) {
  if (btn.dataset.busy) return; btn.dataset.busy = "1";
  try {
    let r = await api("/ui/save?id=" + encodeURIComponent(c.id));
    if (!r.ok && r.reclip) {             // the file was cleaned up: make it again from the link, then save
      ring(btn, 4);
      const x = await runClip(c.url, c.fmt, c.speed, p => ring(btn, p));
      const fresh = x.success ? ((await api("/ui/clips")).clips || []).find(e => e.url === c.url) : null;
      r = fresh ? await api("/ui/save?id=" + encodeURIComponent(fresh.id)) : { ok: false, error: x.error };
    }
    flash(btn, r.ok, ICON_SAVE);
    if (r.ok) toast(t("saved", { name: r.name })); else toast(errText(r), true);
  } catch (e) { flash(btn, false, ICON_SAVE); toast(t("failed"), true); }
  delete btn.dataset.busy; refresh();
}
$("spot").onsubmit = async (e) => {
  e.preventDefault();
  const url = $("link").value.trim(); if (!url || busy) return;
  busy = true; $("go").disabled = true; $("go").textContent = t("working"); $("bar").style.width = "4%";
  const fmt = document.querySelector("#fmt .on").dataset.f;
  const r = await runClip(url, fmt, "", p => $("bar").style.width = Math.max(4, p) + "%");
  busy = false; $("go").disabled = false; $("go").textContent = t("copy"); $("bar").style.width = "0";
  if (r.success) { $("link").value = ""; toast(t("copied", { key: pasteKey() })); } else toast(errText(r), true);
  refresh();
};
document.querySelectorAll("#fmt button").forEach(b => b.onclick = () => { document.querySelectorAll("#fmt button").forEach(x => x.classList.remove("on")); b.classList.add("on"); });

/* ---------- clips view ---------- */
function card(c, i) {
  const d = el("div", "clip"); d.style.animationDelay = Math.min(i, 12) * 50 + "ms";
  const th = el("div", "th");
  const [c1, c2] = SITE_COLORS[c.site] || ["#a78bfa", "#ec4899"];
  const art = el("div", "art"); art.style.background = "radial-gradient(80% 80% at 30% 25%," + c1 + ",transparent 70%),radial-gradient(90% 90% at 75% 100%," + c2 + "," + c2 + ")";
  th.appendChild(art);
  if (c.thumb) { const img = el("img"); img.alt = ""; img.loading = "lazy"; img.src = "/ui/thumb/" + c.id + ".jpg?" + c.t; img.onerror = () => img.remove(); th.appendChild(img); }
  if (c.exists && c.fmt !== "mp3") {
    let v = null;
    d.addEventListener("mouseenter", () => { v = el("video"); v.muted = true; v.loop = true; v.playsInline = true; v.src = "/video/" + encodeURIComponent(c.file); v.play().catch(() => {}); th.insertBefore(v, th.querySelector(".badge")); });
    d.addEventListener("mouseleave", () => { if (v) { v.pause(); v.remove(); v = null; } });
  }
  th.appendChild(el("span", "badge", c.site));
  if (c.speed) th.appendChild(el("span", "spd", c.speed + "x"));
  if (c.fmt === "mp3") th.appendChild(el("span", "spd", "MP3"));
  if (c.dur) th.appendChild(el("span", "dur", dur(c.dur)));
  const tools = el("div", "tools");
  const o = el("button"); o.title = t("open_src"); o.appendChild(svg(ICON_OPEN)); o.onclick = () => window.open(c.url, "_blank", "noopener");
  const x = el("button"); x.title = t("remove"); x.appendChild(svg(ICON_DEL)); x.onclick = async () => { d.style.transition = ".3s"; d.style.opacity = "0"; d.style.transform = "scale(.9)"; await api("/ui/remove?id=" + encodeURIComponent(c.id)).catch(() => {}); refresh(); };
  tools.append(o, x); th.appendChild(tools);
  const meta = el("div", "meta"), txt = el("div");
  txt.append(el("b", "", c.label || c.site), el("small", "", [c.size ? mb(c.size) : "", ago(c.t)].filter(Boolean).join(" · ")));
  const sv = el("button", "cp sv"); sv.title = t("save"); sv.setAttribute("aria-label", t("save")); sv.innerHTML = ICON_SAVE; sv.onclick = () => saveClip(c, sv);
  const b = el("button", "cp"); b.title = t("copy_again"); b.setAttribute("aria-label", t("copy_again")); b.innerHTML = ICON_COPY; b.onclick = () => copyClip(c, b);
  meta.append(txt, sv, b); d.append(th, meta);
  return d;
}
function renderClips(animate) {
  const q = $("search").value.trim().toLowerCase();
  const sites = [...new Set(CLIPS.map(c => c.site))];
  if (filter !== "all" && !sites.includes(filter)) filter = "all";
  const fl = $("filters"); fl.replaceChildren();
  if (sites.length > 1) ["all", ...sites].forEach(s => { const b = el("button", "f" + (s === filter ? " on" : ""), s === "all" ? t("all") : s); b.onclick = () => { filter = s; renderClips(true); }; fl.appendChild(b); });
  const shown = CLIPS.filter(c => (filter === "all" || c.site === filter) && (!q || (c.label + " " + c.site + " " + c.url).toLowerCase().includes(q)));
  const g = $("grid"), key = shown.map(c => c.id + c.t + c.thumb + c.exists).join("|") + lang;
  if (animate || g.dataset.key !== key) { g.replaceChildren(...shown.map(card)); g.dataset.key = key; }
  $("empty").hidden = shown.length > 0;
  $("emptyT").textContent = CLIPS.length ? t("nores") : t("empty_t");
  $("emptyS").textContent = CLIPS.length ? "" : t("empty_s");
}
$("search").oninput = () => renderClips(false);

/* ---------- state ---------- */
function renderState() {
  const week = CLIPS.filter(c => Date.now() / 1000 - c.t < 7 * 86400).length;
  $("dot").classList.toggle("off", !S.active);
  $("stState").textContent = S.active ? t("st_on") : t("st_off");
  $("stExt").textContent = (S.extension_connected ? t("ext_ok") : t("ext_no")) + " · " + (S.version || "");
  $("stWeek").textContent = t("week", { n: week });
  $("navCount").textContent = CLIPS.length || "";
  const chips = $("chips"); chips.replaceChildren();
  if (CLIPS.length) { chips.append(el("span", "", t("chip_week", { n: week })), el("span", "", t("chip_last", { ago: ago(CLIPS[0].t) }))); }
  $("paused").classList.toggle("on", !S.active);
  if (!updating) { $("upd").classList.toggle("on", !!S.update); if (S.update) $("updText").textContent = t("upd_b", { v: S.update }); }
  document.querySelectorAll(".tg").forEach(b => b.classList.toggle("on", !!S[b.dataset.k]));
  $("rowAuto").hidden = !S.can_autostart;
  $("nWeek").textContent = week; $("nTotal").textContent = CLIPS.length; $("nVer").textContent = S.version || "";
}
async function refresh(animate) {
  try {
    const [s, c] = await Promise.all([api("/ui/state"), api("/ui/clips")]);
    const newLang = L[s.lang] ? s.lang : "en";
    S = s; CLIPS = c.clips || [];
    if (newLang !== lang) { lang = newLang; applyText(); animate = true; }
    renderState(); renderClips(animate);
  } catch (e) { /* the helper restarts during an update: try again on the next tick */ }
}
document.querySelectorAll(".tg").forEach(b => b.onclick = async () => {
  const v = b.classList.contains("on") ? "0" : "1"; b.classList.toggle("on");
  await api("/ui/set?k=" + b.dataset.k + "&v=" + v).catch(() => {}); refresh();
});
let updating = false;
$("updGo").onclick = async () => {
  if (updating) return;
  updating = true; $("updGo").disabled = true; $("updText").textContent = t("upd_busy", { pct: 0 });
  const fail = () => { updating = false; $("updGo").disabled = false; $("updText").textContent = t("upd_fail"); };
  try { if (!(await api("/ui/update")).ok) return fail(); } catch (e) { return fail(); }
  // The helper restarts at the end and this window closes; the new KLIPS opens it again.
  const timer = setInterval(async () => {
    try {
      const u = await api("/ui/update_status");
      if (u.stage === "error") { clearInterval(timer); fail(); }
      else if (u.stage === "done" || u.stage === "idle") { clearInterval(timer); updating = false; $("updGo").disabled = false; refresh(); }
      else $("updText").textContent = t("upd_busy", { pct: u.pct || 0 });
    } catch (e) { /* restarting */ }
  }, 700);
};
$("turnOn").onclick = async () => { await api("/ui/set?k=active&v=1").catch(() => {}); refresh(); };
$("openFolder").onclick = () => api("/open_folder").catch(() => {});
$("wizard").onclick = () => api("/open_wizard").catch(() => {});
function confirmBtn(btn, path) {
  btn.onclick = async () => {
    if (btn.dataset.armed) { delete btn.dataset.armed; btn.classList.remove("danger"); await api(path).catch(() => {}); btn.textContent = t("done"); setTimeout(() => btn.textContent = t(btn.dataset.i), 1500); refresh(true); return; }
    btn.dataset.armed = "1"; btn.classList.add("danger"); btn.textContent = t("sure");
    setTimeout(() => { if (btn.dataset.armed) { delete btn.dataset.armed; btn.classList.remove("danger"); btn.textContent = t(btn.dataset.i); } }, 3500);
  };
}
confirmBtn($("clearHist"), "/ui/clear");
confirmBtn($("cleanTemp"), "/clean");

applyText(); show("clips");
refresh(true).finally(() => document.body.classList.remove("loading"));
setTimeout(() => document.body.classList.remove("loading"), 1500);
setInterval(() => { if (!document.hidden) refresh(false); }, 4000);
addEventListener("focus", () => refresh(false));
</script>
</body>
</html>
"""
