/**
 * The shared page runtime — a tiny dependency-free vanilla-JS script (the Preline
 * model) that powers interactive OUTPUT primitives via `data-*` hooks. The renderer
 * sets `usesRuntime` when a page contains a runtime-driven module; the host (tenant
 * SSR) injects this once. It is idempotent and safe to include on any page.
 *
 * Design rules this file holds to:
 *
 * 1. PROGRESSIVE ENHANCEMENT. Markup must be usable before this script runs (and if
 *    it never does). Accordions are authored as native `<details>`/`<summary>`, which
 *    already open and close with zero JS; the runtime only *upgrades* them — height
 *    animation, an exclusive "one open at a time" mode, and a rotating chevron.
 * 2. THEMED, NOT HARDCODED. Everything it draws is styled from the document's own
 *    daisyUI theme variables (`--b3`, `--bc`, `--p`) with literal fallbacks, so a
 *    tenant's palette flows through instead of a baked-in slate. Styles live in one
 *    injected stylesheet of real classes, not scattered inline styles.
 * 3. ACCESSIBLE BY DEFAULT. Generated controls carry the right roles and state
 *    (`role=tab`/`tabpanel`, `aria-expanded`, `aria-controls`), full keyboard support
 *    (arrows/Home/End on tabs, Escape on dropdowns, focus returned to the trigger),
 *    and honour `prefers-reduced-motion`.
 *
 * Hooks it activates:
 *   [data-bapp-tabs]      > [data-bapp-tab-panel][data-title]   — builds the tab bar
 *   [data-bapp-accordion]                                       — enhances <details>,
 *       or explicit [data-bapp-accordion-item] > [-trigger] + [-panel] for imported
 *       markup that isn't <details> (both forms supported)
 *   [data-bapp-dropdown]  > [-trigger] + [-menu]
 *   [data-bapp-navbar]    > [-nav-toggle] + [-nav-menu]         — mobile collapse
 *   .bapp-reveal                                                — scroll reveal
 */
export const BUILDER_RUNTIME = `(function(){
  var DOC=document, uid=0;
  function nextId(){ uid++; return 'bapp-'+uid }
  function reduced(){ try{ return window.matchMedia('(prefers-reduced-motion: reduce)').matches }catch(e){ return false } }
  /* '/shop' and '/shop/' are the same page. Written as a loop, not a regex: a
     backslash in this file is a template-literal escape and would be eaten
     before the browser ever saw it. */
  function normPath(p){ if(!p)return '/'; while(p.length>1&&p.charAt(p.length-1)==='/')p=p.slice(0,-1); return p||'/' }

  /* One stylesheet, themed from the document's own daisyUI vars (with fallbacks). */
  function injectCss(){
    if(DOC.getElementById('bapp-runtime-css'))return;
    var line='hsl(var(--b3, 180 2% 90%))', ink='hsl(var(--bc, 215 28% 17%))', accent='hsl(var(--p, 215 28% 17%))';
    var css=''
      +'.bapp-tabbar{display:flex;gap:2px;flex-wrap:wrap;border-bottom:1px solid '+line+';margin-bottom:16px}'
      +'.bapp-tab{padding:8px 14px;border:0;background:transparent;cursor:pointer;font:inherit;font-size:14px;font-weight:500;color:'+ink+';opacity:.62;border-bottom:2px solid transparent;margin-bottom:-1px;transition:opacity .15s ease,border-color .15s ease}'
      +'.bapp-tab:hover{opacity:.9}'
      +'.bapp-tab[aria-selected="true"]{opacity:1;border-bottom-color:'+accent+'}'
      +'.bapp-tab:focus-visible,.bapp-acc-trigger:focus-visible{outline:2px solid '+accent+';outline-offset:2px;border-radius:6px}'
      +'.bapp-acc-panel{overflow:hidden}'
      +'.bapp-chev{display:inline-block;margin-left:auto;flex:none;width:.6em;height:.6em;border-right:2px solid currentColor;border-bottom:2px solid currentColor;transform:rotate(45deg);transition:transform .2s ease;opacity:.55}'
      +'[open] > summary .bapp-chev,.bapp-acc-trigger[aria-expanded="true"] .bapp-chev{transform:rotate(-135deg)}'
      +'summary.bapp-sum{display:flex;align-items:center;gap:.5em;cursor:pointer;list-style:none}'
      +'summary.bapp-sum::-webkit-details-marker{display:none}'
      +'.bapp-acc-trigger{display:flex;align-items:center;gap:.5em;width:100%;text-align:left;font:inherit;font-weight:600;background:transparent;border:0;cursor:pointer;padding:12px 0;color:inherit}'
      +'.bapp-bgv-btn{position:absolute;right:12px;bottom:12px;z-index:2;width:36px;height:36px;border:0;border-radius:999px;cursor:pointer;font-size:13px;line-height:1;background:hsl(var(--b1, 0 0% 100%)/.85);color:'+ink+';box-shadow:0 2px 10px rgba(0,0,0,.18)}'
      +'.bapp-bgv-btn:focus-visible{outline:2px solid '+accent+';outline-offset:2px}'
      /* NO display declaration here, on purpose (and NO backticks in this file --
         they terminate the template literal). This stylesheet is appended to the
         head at runtime, so it lands AFTER the utility CSS: a display rule would
         outrank the toggle's own md:hidden and leave a hamburger sitting on the
         desktop bar. Layout and visibility belong to the authored utility classes,
         which the editor canvas also generates; this only covers imported markup
         that arrived without them. */
      +'.bapp-navtoggle{flex-direction:column;justify-content:center;gap:5px;width:40px;height:40px;padding:0 9px;border:0;background:transparent;cursor:pointer;color:inherit}'
      +'.bapp-navtoggle span{display:block;width:100%;height:2px;border-radius:2px;background:currentColor;transition:transform .2s ease,opacity .2s ease}'
      +'.bapp-navtoggle[aria-expanded="true"] span:nth-child(1){transform:translateY(7px) rotate(45deg)}'
      +'.bapp-navtoggle[aria-expanded="true"] span:nth-child(2){opacity:0}'
      +'.bapp-navtoggle[aria-expanded="true"] span:nth-child(3){transform:translateY(-7px) rotate(-45deg)}'
      +'.bapp-navtoggle:focus-visible{outline:2px solid '+accent+';outline-offset:2px;border-radius:6px}'
      /* ── carousel chrome ──────────────────────────────────────────────────
         The TRACK's layout is authored utility classes (see carousel.tsx), not
         here: this sheet is injected only when the runtime loads, and the
         editor canvas never loads it -- a track styled from here would be a
         column of stacked slides while somebody was building the page. What
         lives here is only what CSS utilities cannot express: a hidden
         scrollbar, and the controls the runtime itself creates. */
      +'[data-bapp-carousel-track],[data-bapp-scroller]{scrollbar-width:none;-ms-overflow-style:none}'
      +'[data-bapp-carousel-track]::-webkit-scrollbar,[data-bapp-scroller]::-webkit-scrollbar{display:none}'
      +'.bapp-scroll-btn{display:inline-flex;align-items:center;justify-content:center;width:36px;height:36px;border:1px solid '+line+';border-radius:999px;background:transparent;color:'+ink+';cursor:pointer;font-size:15px;line-height:1;transition:opacity .15s ease,border-color .15s ease}'
      +'.bapp-scroll-btn[disabled]{opacity:.3;cursor:default}'
      +'.bapp-scroll-btn:not([disabled]):hover{border-color:'+accent+';color:'+accent+'}'
      +'.bapp-scroll-btn:focus-visible{outline:2px solid '+accent+';outline-offset:2px}'
      +'.bapp-car-dots{display:flex;gap:8px;justify-content:center;align-items:center;padding:14px 0}'
      +'.bapp-car-dot{width:9px;height:9px;padding:0;border:0;border-radius:999px;cursor:pointer;background:'+ink+';opacity:.22;transition:opacity .2s ease,transform .2s ease}'
      +'.bapp-car-dot[aria-current="true"]{opacity:1;background:'+accent+';transform:scale(1.15)}'
      +'.bapp-car-dot:focus-visible,.bapp-car-arrow:focus-visible,.bapp-car-pause:focus-visible{outline:2px solid '+accent+';outline-offset:3px}'
      +'.bapp-car-arrow{position:absolute;top:50%;transform:translateY(-50%);z-index:2;display:flex;align-items:center;justify-content:center;width:40px;height:40px;border:1px solid '+line+';border-radius:999px;cursor:pointer;background:hsl(var(--b1, 0 0% 100%)/.9);color:'+ink+';font-size:18px;line-height:1}'
      +'.bapp-car-arrow[data-prev]{left:12px}'
      +'.bapp-car-arrow[data-next]{right:12px}'
      +'.bapp-car-arrow[disabled]{opacity:.35;cursor:default}'
      +'.bapp-car-pause{position:absolute;top:12px;right:12px;z-index:2;width:36px;height:36px;border:0;border-radius:999px;cursor:pointer;background:hsl(var(--b1, 0 0% 100%)/.75);color:'+ink+';font-size:12px;line-height:1}'
      /* The heart, filled. The class the runtime toggles is an authored utility
         (text-primary) so the colour follows the brand; this only animates it. */
      +'[data-bapp-wishlist]{transition:color .15s ease,border-color .15s ease}'
      +'[data-bapp-wishlist][aria-busy="true"]{opacity:.55}'
      +'[data-bapp-wishlist][aria-pressed="true"] svg{fill:currentColor}'
      /* ── navbar behaviours ────────────────────────────────────────────────
         Driven by data attributes the navbar module emits, not classes: in the
         editor the utility CSS is a style tag in the BODY and outranks this
         sheet in the head, so a class-driven version would look right
         published and wrong on the canvas.
         Each MOBILE MODE describes the CLOSED state only; one shared open rule
         undoes it. Adding a sixth mode is then one block and no JS. The
         'data-open' the rules key off is set by initNavbar below. */
      +'[data-bapp-navbar][data-nav-sticky]{position:sticky;top:0;z-index:40}'
      +'[data-bapp-navbar][data-nav-blur]{backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px)}'
      /* Shrink and hide both animate the bar itself, so they share a transition. */
      +'[data-bapp-navbar][data-nav-shrink],[data-bapp-navbar][data-nav-hide]{transition:transform .25s ease,padding .2s ease,box-shadow .2s ease}'
      +'[data-bapp-navbar][data-nav-shrink][data-scrolled]{padding-top:.4rem;padding-bottom:.4rem;box-shadow:0 1px 0 rgba(0,0,0,.08)}'
      +'[data-bapp-navbar][data-nav-hide][data-hidden]{transform:translateY(-100%)}'
      /* The panel slides, so it needs its own transition and an off-canvas size. */
      +'[data-bapp-navbar]:not([data-nav-mobile=\"sheet\"]) [data-bapp-nav-menu]{transition:transform .25s ease,opacity .2s ease}'
      +'[data-bapp-navbar][data-nav-mobile=\"drawer-right\"] [data-bapp-nav-menu],[data-bapp-navbar][data-nav-mobile=\"drawer-left\"] [data-bapp-nav-menu]{position:fixed;top:0;bottom:0;width:min(20rem,82vw);left:auto;right:0;overflow-y:auto}'
      +'[data-bapp-navbar][data-nav-mobile=\"drawer-left\"] [data-bapp-nav-menu]{right:auto;left:0}'
      +'[data-bapp-navbar][data-nav-mobile=\"drawer-right\"]:not([data-open]) [data-bapp-nav-menu]{transform:translateX(100%)}'
      +'[data-bapp-navbar][data-nav-mobile=\"drawer-left\"]:not([data-open]) [data-bapp-nav-menu]{transform:translateX(-100%)}'
      +'[data-bapp-navbar][data-nav-mobile=\"fullscreen\"] [data-bapp-nav-menu]{position:fixed;inset:0;overflow-y:auto}'
      +'[data-bapp-navbar][data-nav-mobile=\"fullscreen\"]:not([data-open]) [data-bapp-nav-menu]{opacity:0}'
      +'[data-bapp-navbar][data-nav-mobile=\"dropdown\"] [data-bapp-nav-menu]{left:auto;right:0;width:max-content;min-width:12rem}'
      +'[data-bapp-navbar][data-nav-mobile=\"dropdown\"]:not([data-open]) [data-bapp-nav-menu]{opacity:0;transform:translateY(-.4rem)}'
      // The sheet and dropdown menus hang below the bar, inside a sticky
      // header: a menu taller than the screen could not be scrolled at all
      // (owner, 23 Nov 2026). Capped to the screen below the bar, they scroll
      // on their own without moving the page. (Drawer/fullscreen already do.)
      +'[data-bapp-navbar][data-nav-mobile=\"sheet\"] [data-bapp-nav-menu],[data-bapp-navbar][data-nav-mobile=\"dropdown\"] [data-bapp-nav-menu]{max-height:calc(100dvh - 5rem);overflow-y:auto;overscroll-behavior:contain}'
      /* Where you are. ONE rule for both the current page and a link to the
         section containing it, so they read alike; which of the two it is lives
         in the attribute's value for anyone who wants to tell them apart.
         Weight only -- no colour, which would fight an inverse or brand-colour
         bar. The author outranks this: in the editor and on a published page
         the utility sheet comes after this one, so a link classed font-normal
         keeps its weight. */
      +'[data-bapp-navbar] a[data-nav-current]{font-weight:600}'
      /* SCROLL LOCK, in CSS, for the modes that cover the page. A fixed panel
         over a page that still scrolls is the usual mobile-menu bug: the menu
         stays put while the page slides away behind it.

         Deliberately NOT JavaScript holding the old overflow and restoring it.
         The editor runs this very runtime and REMOUNTS the canvas whenever
         interact mode is toggled, so a navbar can be destroyed while its menu
         is open -- and a JS lock then has nothing left to restore it, leaving
         the editor itself unscrollable until reload. A selector cannot leak:
         the moment the navbar or its data-open goes away, so does the lock.

         Scoped by :not([data-desktop]) because a desktop row never covers
         anything. Where :has() is unsupported the page simply scrolls behind
         the menu, which is exactly what it did before. */
      +'html:has([data-bapp-navbar][data-nav-mobile=\"drawer-right\"][data-open]:not([data-desktop])),'
      +'html:has([data-bapp-navbar][data-nav-mobile=\"drawer-left\"][data-open]:not([data-desktop])),'
      +'html:has([data-bapp-navbar][data-nav-mobile=\"fullscreen\"][data-open]:not([data-desktop]))'
      +'{overflow:hidden}'
      /* The one rule that opens every mode. */
      +'[data-bapp-navbar][data-open] [data-bapp-nav-menu]{transform:none;opacity:1}'
      /* Past the breakpoint the bar is a row again and NO mode applies: a
         desktop menu must never be a fixed drawer. Mirrors the resize reset in
         initNavbar, which clears the inline display for the same reason. */
      /* 11 Dec 2026: the selector repeats [data-desktop] and [data-nav-mobile]
         so it outweighs the closed-drawer rules above
         ([data-nav-mobile="drawer-left"]:not([data-open]) is four attributes;
         the old three-attribute rule lost, and a drawer-mode menu stayed
         translated off-screen on desktop -- found on Yisha's header). */
      +'@media (min-width:1px){[data-bapp-navbar][data-desktop][data-desktop][data-nav-mobile] [data-bapp-nav-menu]{position:static;inset:auto;width:auto;min-width:0;transform:none;opacity:1;overflow:visible}}'
      /* (No backticks anywhere in this file -- they end the template literal.) */
      +'@media (prefers-reduced-motion: reduce){.bapp-acc-panel,.bapp-chev,.bapp-navtoggle span,[data-bapp-navbar],[data-bapp-navbar] [data-bapp-nav-menu]{transition:none!important}}';
    var s=DOC.createElement('style'); s.id='bapp-runtime-css'; s.textContent=css;
    (DOC.head||DOC.documentElement).appendChild(s);
  }

  /* ── height animation shared by both accordion forms ─────────────────────── */
  function animateOpen(panel,done){
    if(reduced()){ panel.style.height=''; if(done)done(); return }
    panel.style.height='0px';
    /* force layout so the transition has a start value */
    void panel.offsetHeight;
    panel.style.transition='height .24s ease';
    panel.style.height=panel.scrollHeight+'px';
    var end=function(){ panel.removeEventListener('transitionend',end); panel.style.transition=''; panel.style.height=''; if(done)done() };
    panel.addEventListener('transitionend',end);
  }
  function animateClose(panel,done){
    if(reduced()){ if(done)done(); return }
    panel.style.height=panel.scrollHeight+'px';
    void panel.offsetHeight;
    panel.style.transition='height .2s ease';
    panel.style.height='0px';
    var end=function(){ panel.removeEventListener('transitionend',end); panel.style.transition=''; panel.style.height=''; if(done)done() };
    panel.addEventListener('transitionend',end);
  }

  /* ── Accordion ────────────────────────────────────────────────────────────
     Form A: native <details> (authored primitive) — already works without JS.
     Form B: [data-bapp-accordion-trigger] + [-panel] (imported markup).
     A "data-multi" attribute on the container allows several open at once.    */
  function initAccordion(root){
    var multi=root.hasAttribute('data-multi');
    var items=[].slice.call(root.querySelectorAll(':scope > details'));

    /* Form A — enhance native details */
    items.forEach(function(d){
      var sum=d.querySelector(':scope > summary'); if(!sum)return;
      var panel=sum.nextElementSibling; if(!panel)return;
      sum.classList.add('bapp-sum');
      panel.classList.add('bapp-acc-panel');
      if(!sum.querySelector('.bapp-chev')){ var c=DOC.createElement('span'); c.className='bapp-chev'; c.setAttribute('aria-hidden','true'); sum.appendChild(c) }
      sum.addEventListener('click',function(e){
        e.preventDefault();
        if(d.open){
          animateClose(panel,function(){ d.open=false });
        } else {
          if(!multi) items.forEach(function(o){
            if(o!==d&&o.open){ var op=o.querySelector(':scope > summary'); op=op&&op.nextElementSibling; if(op)animateClose(op,function(){o.open=false}); else o.open=false }
          });
          d.open=true; animateOpen(panel);
        }
      });
    });

    /* Form B — explicit trigger/panel pairs */
    var pairs=[].slice.call(root.querySelectorAll('[data-bapp-accordion-trigger]'));
    pairs.forEach(function(trigger){
      var item=trigger.closest('[data-bapp-accordion-item]')||trigger.parentElement;
      var panel=item&&item.querySelector('[data-bapp-accordion-panel]');
      if(!panel)return;
      var pid=panel.id||nextId(); panel.id=pid;
      var tid=trigger.id||nextId(); trigger.id=tid;
      trigger.classList.add('bapp-acc-trigger');
      panel.classList.add('bapp-acc-panel');
      panel.setAttribute('role','region');
      panel.setAttribute('aria-labelledby',tid);
      trigger.setAttribute('aria-controls',pid);
      if(trigger.tagName!=='BUTTON')trigger.setAttribute('role','button');
      if(!trigger.hasAttribute('tabindex')&&trigger.tagName!=='BUTTON')trigger.setAttribute('tabindex','0');
      if(!trigger.querySelector('.bapp-chev')){ var c2=DOC.createElement('span'); c2.className='bapp-chev'; c2.setAttribute('aria-hidden','true'); trigger.appendChild(c2) }
      var open=trigger.getAttribute('aria-expanded')==='true';
      function set(o,animate){
        open=o; trigger.setAttribute('aria-expanded',o?'true':'false');
        if(o){ panel.hidden=false; if(animate)animateOpen(panel) }
        else if(animate){ animateClose(panel,function(){ panel.hidden=true }) }
        else panel.hidden=true;
      }
      set(open,false);
      function toggle(){
        if(!open&&!multi) pairs.forEach(function(t){ if(t!==trigger&&t.__bappSet)t.__bappSet(false,true) });
        set(!open,true);
      }
      trigger.__bappSet=set;
      trigger.addEventListener('click',function(e){ e.preventDefault(); toggle() });
      trigger.addEventListener('keydown',function(e){ if(e.key===' '||e.key==='Enter'){ e.preventDefault(); toggle() } });
    });
  }

  /* ── Tabs ─────────────────────────────────────────────────────────────────
     Builds a real tablist from the panels' data-title, with roving tabindex
     and arrow/Home/End keys.                                                */
  function initTabs(root){
    var panels=[].slice.call(root.querySelectorAll(':scope > [data-bapp-tab-panel]'));
    if(!panels.length)return;
    var bar=DOC.createElement('div');
    bar.className='bapp-tabbar'; bar.setAttribute('role','tablist'); bar.setAttribute('data-bapp-tab-bar','');
    var tabs=[];
    function select(idx,focus){
      panels.forEach(function(p,i){
        var on=i===idx, t=tabs[i];
        p.hidden=!on;
        t.setAttribute('aria-selected',on?'true':'false');
        t.tabIndex=on?0:-1;
        if(on&&!reduced()){ p.style.opacity='0'; p.style.transition='opacity .2s ease'; requestAnimationFrame(function(){ p.style.opacity='1' }) }
      });
      if(focus&&tabs[idx])tabs[idx].focus();
    }
    panels.forEach(function(panel,i){
      var pid=panel.id||nextId(); panel.id=pid;
      var btn=DOC.createElement('button');
      var tid=nextId(); btn.id=tid;
      btn.type='button'; btn.className='bapp-tab'; btn.setAttribute('role','tab');
      btn.setAttribute('aria-controls',pid);
      btn.textContent=panel.getAttribute('data-title')||('Tab '+(i+1));
      btn.addEventListener('click',function(){ select(i) });
      btn.addEventListener('keydown',function(e){
        var k=e.key, n=null;
        if(k==='ArrowRight')n=(i+1)%panels.length;
        else if(k==='ArrowLeft')n=(i-1+panels.length)%panels.length;
        else if(k==='Home')n=0;
        else if(k==='End')n=panels.length-1;
        if(n!==null){ e.preventDefault(); select(n,true) }
      });
      panel.setAttribute('role','tabpanel');
      panel.setAttribute('aria-labelledby',tid);
      tabs.push(btn); bar.appendChild(btn);
    });
    root.insertBefore(bar,panels[0]);
    select(0);
  }

  /* ── Dropdown ─────────────────────────────────────────────────────────── */
  function initDropdown(root){
    var trigger=root.querySelector(':scope > [data-bapp-dropdown-trigger]');
    var menu=root.querySelector(':scope > [data-bapp-dropdown-menu]');
    if(!trigger||!menu)return;
    var mid=menu.id||nextId(); menu.id=mid;
    trigger.setAttribute('aria-haspopup','menu');
    trigger.setAttribute('aria-controls',mid);
    trigger.setAttribute('aria-expanded','false');
    menu.style.display='none'; menu.style.opacity='0'; menu.style.transform='translateY(-6px)';
    if(!reduced())menu.style.transition='opacity .15s ease,transform .15s ease';
    var open=false,t;
    function set(o){
      open=o; clearTimeout(t);
      trigger.setAttribute('aria-expanded',o?'true':'false');
      if(o){ menu.style.display='block'; requestAnimationFrame(function(){ menu.style.opacity='1'; menu.style.transform='none' }) }
      else { menu.style.opacity='0'; menu.style.transform='translateY(-6px)'; t=setTimeout(function(){ menu.style.display='none' }, reduced()?0:160) }
    }
    trigger.addEventListener('click',function(e){ e.stopPropagation(); set(!open) });
    DOC.addEventListener('click',function(e){ if(open&&!root.contains(e.target))set(false) });

    /* Hover opening is opt-in and POINTER-only: on a touch screen there is no
       hover, and binding it there would make the first tap open-then-close. */
    if(root.hasAttribute('data-hover')&&window.matchMedia('(hover: hover)').matches){
      var delay=parseInt(root.getAttribute('data-close-delay')||'0',10)||0, leaveT;
      root.addEventListener('mouseenter',function(){ clearTimeout(leaveT); set(true) });
      root.addEventListener('mouseleave',function(){
        clearTimeout(leaveT);
        /* The delay exists so a diagonal mouse path from trigger to menu does
           not close it mid-travel. */
        leaveT=setTimeout(function(){ set(false) }, delay);
      });
    }
    root.addEventListener('keydown',function(e){
      if(e.key==='Escape'&&open){ e.stopPropagation(); set(false); trigger.focus() }
    });
  }

  /* ── Form submit ──────────────────────────────────────────────────────────
     Posts the fields as JSON and swaps in a confirmation, instead of navigating
     away to a bare JSON response. Without JS the form still posts natively (the
     endpoint accepts urlencoded too), so this is enhancement, not a dependency. */
  function initForm(form){
    /* 11 Dec 2026: our own check below names every missing field at once, in
       the page's style, instead of the browser's one-at-a-time bubbles. */
    form.noValidate=true;
    form.addEventListener('submit',function(e){
      e.preventDefault();
      if(form.__busy)return;
      var action=form.getAttribute('action')||'/api/public/contact';
      var btn=form.querySelector('[type=submit]');
      var label=btn?btn.textContent:'';
      var waiting=(btn&&btn.getAttribute('data-wait'))||'Please wait\u2026';
      var data={};
      new FormData(form).forEach(function(v,k){ data[k]=typeof v==='string'?v:''; });

      /* The author can design real success/error blocks; if they haven't, fall
         back to a plain note so feedback is never silently missing. */
      var okBox=form.querySelector('[data-bapp-form-success]');
      var errBox=form.querySelector('[data-bapp-form-error]');
      var note=form.querySelector('[data-bapp-form-note]');
      if(!okBox&&!errBox&&!note){
        note=DOC.createElement('p');
        note.setAttribute('data-bapp-form-note','');
        note.style.cssText='margin:0;font-size:14px';
        form.appendChild(note);
      }
      function hide(el){ if(el)el.style.display='none' }
      /* 11 Dec 2026: a designed message box is usually hidden by a class
         (hidden), which clearing the inline style never undid, so neither the
         success nor the error box ever appeared. Force it visible if needed. */
      function show(el,text){ if(!el)return; if(text)el.textContent=text; el.hidden=false; el.style.display=''; if(getComputedStyle(el).display==='none')el.style.display='block'; el.setAttribute('role',el===okBox?'status':'alert') }
      hide(okBox); hide(errBox); if(note)note.textContent='';

      /* 11 Dec 2026: check before sending, and say exactly what is missing.
         Fields marked required, plus name and message (the endpoint refuses
         either empty), are named in the message and outlined until fixed.
         A human check on the form must be done first, too. */
      function fail(msg){
        show(errBox,errBox&&errBox.getAttribute('data-keep-text')?null:msg);
        if(note){ note.style.color='#dc2626'; note.textContent=msg }
        var live=note||errBox; if(live){ live.setAttribute('role','alert') }
      }
      function labelOf(el){
        var t='';
        if(el.id){ var l=form.querySelector('label[for="'+el.id+'"]'); if(l)t=l.textContent }
        if(!t){ var pl=el.closest('label'); if(pl)t=pl.textContent }
        t=(t||el.getAttribute('aria-label')||el.getAttribute('placeholder')||el.name||'').replace(/[*:]/g,'').trim();
        return t;
      }
      /* A tick is not a value: el.value reads 'on' (or the option's own
         value) whether or not the control is checked, so the text test below
         passes an untouched box. noValidate above means nothing else is
         watching it, and the forms module ships 'required' on checkbox and
         radio with "I agree" as the checkbox's default label — the ordinary
         consent box, which must not be submittable unticked. */
      function groupChecked(el){
        var set=form.querySelectorAll('input[type=radio]');
        for(var i=0;i<set.length;i++) if(set[i].name===el.name&&set[i].checked) return true;
        return false;
      }
      var missing=[], firstBad=null, seenGroup={};
      [].slice.call(form.querySelectorAll('input,textarea,select')).forEach(function(el){
        if(el.type==='hidden'||el.type==='submit'||el.type==='button'||el.type==='reset'||el.disabled)return;
        var must=el.required||el.name==='name'||el.name==='message';
        var ticky=el.type==='checkbox'||el.type==='radio', bad;
        if(ticky){
          if(!must)return;
          if(el.type==='radio'&&el.name){
            if(seenGroup[el.name])return;  /* one message per group, not one per option */
            seenGroup[el.name]=1;
            bad=!groupChecked(el);
          } else bad=!el.checked;
        } else {
          bad=(must&&!String(el.value||'').trim())||(el.type==='email'&&el.value&&el.validity&&!el.validity.valid);
        }
        if(bad){
          missing.push(labelOf(el)||'a required field');
          el.setAttribute('aria-invalid','true');
          el.style.outline='1px solid #dc2626'; el.style.outlineOffset='1px';
          if(!firstBad)firstBad=el;
          /* A radio clears when ANY option in the form is picked — the change
             fires on the sibling, not on the one marked. */
          if(!el.__bappClear){ el.__bappClear=1;
            (el.type==='radio'?form:el).addEventListener(ticky?'change':'input',function(){ el.removeAttribute('aria-invalid'); el.style.outline=''; el.style.outlineOffset='' }) }
        }
      });
      if(missing.length){
        fail('Please fill in: '+missing.join(', ')+'.');
        if(firstBad)try{ firstBad.focus() }catch(_){}
        return;
      }
      /* Only when the check is really on the page (it is added only when the
         platform has a key, and its script loaded). */
      if(form.querySelector('.cf-turnstile')&&window.turnstile){
        var tok=form.querySelector('[name="cf-turnstile-response"]');
        if(!tok||!tok.value){ fail('Please complete the human check before sending.'); return }
      }

      form.__busy=1; if(btn){ btn.disabled=true; btn.textContent=waiting }
      fetch(action,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(data)})
        .then(function(r){ return r.json().catch(function(){ return {} }).then(function(j){ return {ok:r.ok,j:j} }) })
        .then(function(res){
          if(res.ok){
            show(okBox);
            if(note){ note.style.color='#15803d'; note.setAttribute('role','status'); note.textContent=form.getAttribute('data-success')||'Thanks \u2014 your message has been sent. We will be in touch.' }
            form.reset();
            /* Redirect AFTER the success state is on screen, so a fast network
               doesn't make the confirmation flash past unread. */
            var to=form.getAttribute('data-redirect');
            if(to){ setTimeout(function(){ window.location.assign(to) }, 600) }
          } else {
            var msg=(res.j&&res.j.error)||form.getAttribute('data-error')||'Something went wrong. Please try again.';
            show(errBox,errBox&&errBox.getAttribute('data-keep-text')?null:msg);
            if(note){ note.style.color='#dc2626'; note.textContent=msg }
          }
        })
        .catch(function(){
          var msg=form.getAttribute('data-error')||'Network error. Please try again.';
          show(errBox); if(note){ note.style.color='#dc2626'; note.textContent=msg }
        })
        .then(function(){ form.__busy=0; if(btn){ btn.disabled=false; btn.textContent=label } });
    });
  }

  /* ── Background video ─────────────────────────────────────────────────────
     Autoplaying video is a comfort AND a data question: it is muted+playsinline
     in the markup (browsers block anything else), we do not autoplay at all when
     the visitor asks for reduced motion, and the optional button lets anyone
     stop it. */
  function initBgVideo(root){
    var v=root.querySelector('video'); if(!v)return;
    var wantsAuto=root.getAttribute('data-autoplay')!=='false';
    if(reduced()){ wantsAuto=false; try{ v.pause() }catch(e){} }
    if(root.getAttribute('data-controls')==='false')return;

    var btn=DOC.createElement('button');
    btn.type='button';
    btn.className='bapp-bgv-btn';
    function sync(){
      var playing=!v.paused;
      btn.setAttribute('aria-label', playing?'Pause background video':'Play background video');
      btn.textContent = playing ? '\u2016' : '\u25B6';
    }
    btn.addEventListener('click',function(){
      if(v.paused){ v.play().catch(function(){}) } else { v.pause() }
      sync();
    });
    v.addEventListener('play',sync); v.addEventListener('pause',sync);
    if(!wantsAuto){ try{ v.pause() }catch(e){} }
    sync();
    root.appendChild(btn);
  }

  /* ── Navbar collapse ──────────────────────────────────────────────────────
     The mobile menu. The menu is authored with utility classes (hidden md:flex),
     so OPEN has to be an inline display that outranks them — and the runtime must
     CLEAR that inline value once the viewport passes the breakpoint. Skipping the
     clear is the classic bug: a menu opened on a phone keeps display:block, which
     beats md:flex, and the desktop bar renders as a vertical stack.             */
  /* ── where you are ────────────────────────────────────────────────────────
     The one thing every navigation has and this one did not: a visitor on
     /shop/blue-shoes saw nothing marked anywhere in the bar.

     EXACT match gets aria-current='page', which is what a screen reader
     announces, and only one link may claim it. A link to an ANCESTOR section
     gets data-nav-current='section' and NO aria-current, so /shop looks active
     while you are on /shop/blue-shoes without two links both announcing
     themselves as the page.

     Runs on every navbar, collapsible or not. In the editor and in preview the
     address bar is the builder's own, so nothing matches and nothing is marked
     -- which is the right answer on a canvas.                                */
  function markCurrent(root){
    var here;
    try{ here=normPath(location.pathname) }catch(e){ return }
    var links=root.querySelectorAll('a[href]');
    for(var i=0;i<links.length;i++){
      var a=links[i], raw=a.getAttribute('href')||'';
      /* Not a page: an in-page anchor, mailto:, tel:, a javascript: handler.
         Resolving the href gives us those as a non-http protocol, and an
         off-site link as a different origin. */
      if(!raw||raw.charAt(0)==='#')continue;
      var u; try{ u=new URL(a.href,location.href) }catch(e){ continue }
      if(u.origin!==location.origin)continue;
      var path=normPath(u.pathname);
      if(path===here){ a.setAttribute('aria-current','page'); a.setAttribute('data-nav-current','page') }
      /* '/' is an ancestor of every path, so home would be active everywhere.
         A section match is a prefix on a SEGMENT boundary: /shop matches
         /shop/blue-shoes and never /shopping-guide. */
      else if(path!=='/'&&here.indexOf(path+'/')===0)a.setAttribute('data-nav-current','section');
    }
  }

  /* Visible focusables, in document order. offsetWidth/Height and getClientRects
     together are what rules out a link inside a closed panel -- it is still in
     the DOM and still matches the selector. */
  var FOCUSABLE='a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';
  function visibleFocusables(el){
    var out=[], all=el.querySelectorAll(FOCUSABLE);
    for(var i=0;i<all.length;i++){ var n=all[i]; if(n.offsetWidth||n.offsetHeight||n.getClientRects().length)out.push(n) }
    return out;
  }

  function initNavbar(root){
    /* Before the early return below: a bar with no collapsible menu still has
       to say where you are. */
    markCurrent(root);
    var menu=root.querySelector('[data-bapp-nav-menu]');
    var toggle=root.querySelector('[data-bapp-nav-toggle]');
    if(!menu||!toggle)return;
    /* A navbar nested in another must not steal its parent's controls. */
    if(menu.closest('[data-bapp-navbar]')!==root||toggle.closest('[data-bapp-navbar]')!==root)return;
    var bp=parseInt(root.getAttribute('data-collapse')||'768',10)||768;
    if(!menu.id)menu.id=nextId();
    toggle.setAttribute('aria-controls',menu.id);
    toggle.setAttribute('aria-expanded','false');
    toggle.classList.add('bapp-navtoggle');
    if(!toggle.getAttribute('aria-label'))toggle.setAttribute('aria-label','Toggle navigation menu');
    /* Give an empty toggle its three bars; authored markup is left alone. */
    if(!toggle.children.length){ for(var i=0;i<3;i++)toggle.appendChild(DOC.createElement('span')) }

    var open=false;
    function desktop(){ return window.innerWidth>=bp }

    /* THE OPEN PANEL MUST BE ON TOP OF THE PAGE. An entrance or scroll reveal
       leaves a transform on the header's band once it has played, and a
       transformed element is its own stacking context -- so the band AFTER it
       (the hero, revealed the same way) painted over the whole open menu: the
       toggle turned into an X and nothing appeared (found 23 Nov 2026 on a
       live design page). While open, the band holding the navbar is raised
       above its siblings; on close it gets its own styles back. A band that is
       already positioned (an absolute header over a hero) keeps its position. */
    var band=root;
    while(band.parentElement&&band.parentElement.parentElement&&
      !(band.parentElement.parentElement.classList&&band.parentElement.parentElement.classList.contains('bapp-root'))&&
      band.parentElement!==DOC.body)band=band.parentElement;
    var bandZ='',bandPos='';
    function liftBand(v){
      if(!band||band===DOC.body)return;
      if(v){
        bandZ=band.style.zIndex; bandPos=band.style.position;
        if(getComputedStyle(band).position==='static')band.style.position='relative';
        band.style.zIndex='60';
      } else { band.style.zIndex=bandZ; band.style.position=bandPos }
    }

    /* Which modes COVER the page. The scroll lock for these is pure CSS (see
       injectCss); this flag is what the Tab trap below keys off, because a
       sheet or a compact dropdown leaves the page visible and reachable on
       purpose and must stay escapable. */
    var mode=root.getAttribute('data-nav-mobile')||'sheet';
    var covers=mode==='drawer-right'||mode==='drawer-left'||mode==='fullscreen';
    function setOpen(v){
      if(v===open)return;
      open=v;
      toggle.setAttribute('aria-expanded',v?'true':'false');
      /* The panel declares the display its own classes expect (flex, for the
         authored flex-col sheet). Hardcoding display:block here ran the links
         together on one line; a CLASS cannot be used either, because in the editor
         the utility CSS is a style tag in the BODY and would outrank this
         stylesheet in the head -- the opposite of a published page. An inline
         style is the only thing that wins in both. */
      /* On the ROOT, because every mobile-mode rule above is a descendant
         selector off the navbar -- CSS cannot reach an ancestor from the
         toggle's own aria-expanded. */
      if(v)root.setAttribute('data-open','');else root.removeAttribute('data-open');
      liftBand(v);
      if(v){ menu.style.display=menu.getAttribute('data-open-display')||'flex'; animateOpen(menu) }
      else animateClose(menu,function(){ menu.style.display='' });
      /* FOCUS MOVES IN. The menu comes BEFORE the toggle in the authored
         markup, so tabbing on from the toggle walks straight past the open
         panel into the page behind it. The panel itself is the fallback when an
         author has put nothing focusable inside it.
         On the way out, focus returns to the toggle -- but only if it is still
         inside the panel, so a click elsewhere on the page is not yanked back. */
      if(v){
        var f=visibleFocusables(menu);
        if(f.length)f[0].focus();
        else { menu.setAttribute('tabindex','-1'); menu.focus() }
      } else if(menu.contains(DOC.activeElement))toggle.focus();
    }

    /* Tab must not walk out of a panel that covers the page: the content behind
       it is still in the tab order, so a keyboard user ends up on links they
       cannot see, in a page they cannot scroll. The toggle is part of the ring
       because it is also the CLOSE button -- trapping without it would shut the
       keyboard out of the one control that dismisses the menu.
       The listener sits on the navbar, so it is live exactly while focus is
       inside it, and adds no document-level handler. */
    root.addEventListener('keydown',function(e){
      if(e.key!=='Tab'||!open||desktop()||!covers)return;
      var ring=visibleFocusables(menu);
      if(!ring.length)return;
      ring.push(toggle);
      var i=ring.indexOf(DOC.activeElement);
      if(i<0)return;
      var next=e.shiftKey?(i===0?ring.length-1:i-1):(i===ring.length-1?0:i+1);
      e.preventDefault();
      ring[next].focus();
    });
    toggle.addEventListener('click',function(e){ e.preventDefault(); e.stopPropagation(); setOpen(!open) });
    /* Following a link should dismiss the panel — an in-page anchor otherwise
       scrolls behind a menu that is still covering the page. */
    menu.addEventListener('click',function(e){
      var a=e.target&&e.target.closest&&e.target.closest('a[href]');
      if(a&&!desktop())setOpen(false);
    });
    DOC.addEventListener('click',function(e){ if(open&&!desktop()&&!root.contains(e.target))setOpen(false) });
    DOC.addEventListener('keydown',function(e){ if(e.key==='Escape'&&open){ setOpen(false); toggle.focus() } });
    /* Tells the stylesheet the bar is a desktop row, so no mobile mode applies.
       An attribute rather than a media query because the breakpoint is the
       author's choice (data-collapse), and CSS cannot read it. */
    function syncDesktop(){
      if(desktop())root.setAttribute('data-desktop','');
      else root.removeAttribute('data-desktop');
    }
    syncDesktop();
    window.addEventListener('resize',function(){
      syncDesktop();
      if(!desktop())return;
      open=false;
      root.removeAttribute('data-open');
      toggle.setAttribute('aria-expanded','false');
      menu.style.display=''; menu.style.height=''; menu.style.transition='';
    });

    /* ── scroll state ───────────────────────────────────────────────────────
       'shrink' and 'hide' are both just an attribute the CSS above reacts to,
       set from ONE rAF-throttled listener -- and only when the author asked for
       one of them, so a plain navbar adds no scroll listener at all.
       'hide' never hides an OPEN menu: sliding the bar away with the panel
       attached would take the navigation off screen mid-use. */
    var wantsShrink=root.hasAttribute('data-nav-shrink');
    var wantsHide=root.hasAttribute('data-nav-hide');
    if(wantsShrink||wantsHide){
      var lastY=window.pageYOffset||0, navTicking=false;
      function navFrame(){
        navTicking=false;
        var y=window.pageYOffset||0;
        if(wantsShrink){
          if(y>8)root.setAttribute('data-scrolled','');
          else root.removeAttribute('data-scrolled');
        }
        if(wantsHide){
          /* Past the bar's own height, so a short page cannot hide it, and
             never while the panel is open. */
          var past=y>(root.offsetHeight||56);
          if(!open&&past&&y>lastY)root.setAttribute('data-hidden','');
          else if(y<lastY||!past||open)root.removeAttribute('data-hidden');
        }
        lastY=y;
      }
      window.addEventListener('scroll',function(){
        if(navTicking)return; navTicking=true; requestAnimationFrame(navFrame);
      },{passive:true});
      navFrame();
    }
  }

  /* ── Scroll-linked motion ──────────────────────────────────────────────────
     Writes ONE custom property per element -- bapp-p, 0 to 1 across its pass
     through the viewport -- and lets CSS compute every transform from it (see
     anim.ts scrollCss). Setting transform from JS per frame is what makes these
     effects janky; one number, read by the compositor, is not.
     Reads are batched before any write, so measuring an element cannot be forced
     to flush a style change made to the previous one.                          */
  function initScrollMotion(d){
    var els=[].slice.call(d.querySelectorAll('.bapp-scroll'));
    if(!els.length)return;
    if(reduced()){ els.forEach(function(e){ e.style.setProperty('--bapp-p','0') }); return }
    var ticking=false;
    function frame(){
      ticking=false;
      var vh=window.innerHeight||1, measured=[];
      for(var i=0;i<els.length;i++){
        var r=els[i].getBoundingClientRect();
        /* 0 as the element's top reaches the fold, 1 once it has fully left. */
        var span=vh+r.height;
        var p=span>0?(vh-r.top)/span:0;
        measured.push(p<0?0:p>1?1:p);
      }
      for(var j=0;j<els.length;j++) els[j].style.setProperty('--bapp-p',String(Math.round(measured[j]*1000)/1000));
    }
    function onScroll(){ if(ticking)return; ticking=true; requestAnimationFrame(frame) }
    window.addEventListener('scroll',onScroll,{passive:true});
    window.addEventListener('resize',onScroll);
    frame();
  }

  /* ── Pin and scrub ─────────────────────────────────────────────────────────
     A section that holds still while its contents advance. The element sticks
     for a multiple of the viewport height, and its INNER progress is published
     as bapp-q (0 to 1 across the held span) so children can be driven by it the
     same way parallax is driven by bapp-p.
     Sticky is done in CSS, not by toggling position from JS: swapping to fixed
     mid-scroll reflows the page under the reader and is the classic cause of
     pinned sections jumping.                                                   */
  function initPin(d){
    /* A horizontal section IS a pin — it just declares itself structurally. */
    var pins=[].slice.call(d.querySelectorAll('.bapp-pin,[data-bapp-horizontal]'));
    if(!pins.length)return;
    pins.forEach(function(el){
      if(el.__bappPin)return; el.__bappPin=1;
      /* A pin is position:sticky, and sticky is DEAD under any ancestor whose
         overflow is not visible. The section then scrolls away while its spacer
         still consumes three viewports, which reads as a page that has fallen
         apart: a screen of nothing, and the contents gone before they revealed.
         It is also the easiest mistake to make, because every atmosphere layer
         on the page wants "relative overflow-hidden" on its parent — so the
         wrapper that makes a scene render is the wrapper that kills the pin
         inside it. Repaired here rather than forbidden upstream, because a
         hand-written page, an imported one and a generated one all reach it.
         overflow:clip keeps the author's clipping and does NOT create a scroll
         container, which is exactly the difference sticky cares about. Values
         of auto and scroll are left alone: those are real scrollers, meant. */
      for(var a=el.parentNode;a&&a.nodeType===1&&a!==DOC.body;a=a.parentNode){
        var oc=getComputedStyle(a);
        if(oc.overflowX==='hidden'||oc.overflowY==='hidden'){
          if(oc.overflowX==='hidden')a.style.overflowX='clip';
          if(oc.overflowY==='hidden')a.style.overflowY='clip';
        }
      }
      var hold=parseFloat(getComputedStyle(el).getPropertyValue('--bapp-hold'))||1;
      /* The spacer is what actually consumes scroll; the sticky child rides it. */
      var spacer=DOC.createElement('div');
      spacer.setAttribute('data-bapp-pin-spacer','');
      spacer.style.height='calc('+(100*(hold+1))+'vh)';
      spacer.style.position='relative';
      var parent=el.parentNode; if(!parent)return;
      parent.insertBefore(spacer,el);
      spacer.appendChild(el);
      el.style.position='sticky';
      el.style.top='0';
      if(!el.style.height)el.style.height='100vh';
      el.style.overflow='hidden';
    });
    var ticking=false;
    function frame(){
      ticking=false;
      var vh=window.innerHeight||1, out=[];
      for(var i=0;i<pins.length;i++){
        var sp=pins[i].parentNode;
        var r=sp.getBoundingClientRect();
        var span=r.height-vh;
        var q=span>0?(-r.top)/span:0;
        out.push(q<0?0:q>1?1:q);
      }
      for(var j=0;j<pins.length;j++) pins[j].style.setProperty('--bapp-q',String(Math.round(out[j]*1000)/1000));
    }
    function onScroll(){ if(ticking)return; ticking=true; requestAnimationFrame(frame) }
    window.addEventListener('scroll',onScroll,{passive:true});
    window.addEventListener('resize',onScroll);
    frame();
  }

  /* ── Stagger ───────────────────────────────────────────────────────────────
     A container property: each child's entrance is delayed by its index, so a
     grid arrives as a sequence rather than all at once. Applied to the CHILD's
     animation-delay, which composes with whatever entrance it already had.     */
  function initStagger(d){
    [].slice.call(d.querySelectorAll('.bapp-stagger')).forEach(function(root){
      if(root.__bappStagger)return; root.__bappStagger=1;
      var step=parseFloat(getComputedStyle(root).getPropertyValue('--bapp-stagger'))||80;
      if(reduced())return;
      [].slice.call(root.children).forEach(function(child,i){
        child.style.animationDelay=(i*step)+'ms';
        child.style.transitionDelay=(i*step)+'ms';
      });
    });
  }

  /* ── Scroll reveal ─────────────────────────────────────────────────────────
     A twelve-percent threshold gives a reveal that fires when the element is
     properly on screen rather than as its first pixel appears. But a threshold
     is a RATIO, and an element with no height can never reach one: a card whose
     image 404s collapses to zero, never satisfies 0.12, and stays at opacity 0
     forever — so a page that loses its pictures loses its words as well. The
     zero-size escape below is the difference between a degraded page and a
     blank one.                                                                 */
  function initReveal(d){
    var els=[].slice.call(d.querySelectorAll('.bapp-reveal'));
    if(!els.length)return;
    if(reduced()||!('IntersectionObserver' in window)){ els.forEach(function(e){ e.classList.add('bapp-in') }); return }
    var io=new IntersectionObserver(function(entries){
      entries.forEach(function(en){
        if(!en.isIntersecting)return;
        var r=en.boundingClientRect;
        if(en.intersectionRatio<0.12 && r.height>=8 && r.width>=8)return;
        en.target.classList.add('bapp-in');
        io.unobserve(en.target);
      });
    },{threshold:[0,0.12],rootMargin:'0px 0px -8% 0px'});
    els.forEach(function(e){ if(e.__bappRev)return; e.__bappRev=1; io.observe(e) });
  }


  /* ── Device tier ───────────────────────────────────────────────────────────
     Everything expensive asks this first. The audience for these pages is on
     mid-range Android over patchy data as often as not, and a shader or a
     hijacked scroll on a phone that cannot afford it is worse than no effect at
     all — so capability is measured once and published as an attribute that CSS
     and every other routine can read.                                          */
  function tier(){
    if(window.__bappTier)return window.__bappTier;
    var t='high';
    try{
      var nav=navigator||{}, mem=nav.deviceMemory||4, cores=nav.hardwareConcurrency||4;
      var save=nav.connection&&(nav.connection.saveData||/2g/.test(nav.connection.effectiveType||''));
      var coarse=window.matchMedia('(pointer: coarse)').matches;
      if(reduced()||save||mem<4||cores<4)t='low';
      else if(coarse&&mem<6)t='mid';
    }catch(e){}
    window.__bappTier=t;
    try{ DOC.documentElement.setAttribute('data-bapp-tier',t) }catch(e){}
    return t;
  }

  /* ── Split text ────────────────────────────────────────────────────────────
     A heading revealed word by word from behind a mask. The split happens here
     rather than in the renderer on purpose: the published HTML stays a plain
     sentence for anything that reads the page without running scripts, and every
     module that prints a string gets the effect without knowing it exists.
     Words are wrapped, whitespace is preserved as real text so the line still
     wraps and copies correctly, and nested markup is walked rather than flattened. */
  function splitWords(el){
    if(el.__bappSplit)return; el.__bappSplit=1;
    var n=0;
    function walk(parent){
      var kids=[].slice.call(parent.childNodes);
      for(var i=0;i<kids.length;i++){
        var node=kids[i];
        if(node.nodeType===3){
          var parts=(node.nodeValue||'').split(/(\\s+)/);
          if(parts.length===1&&!parts[0].trim())continue;
          var frag=DOC.createDocumentFragment();
          for(var j=0;j<parts.length;j++){
            var part=parts[j];
            if(!part)continue;
            if(!part.trim()){ frag.appendChild(DOC.createTextNode(part)); continue }
            var outer=DOC.createElement('span');
            outer.className='bapp-w';
            outer.style.setProperty('--bapp-i',String(n++));
            var inner=DOC.createElement('span');
            inner.textContent=part;
            outer.appendChild(inner);
            frag.appendChild(outer);
          }
          parent.replaceChild(frag,node);
        } else if(node.nodeType===1&&!node.classList.contains('bapp-w')){
          walk(node);
        }
      }
    }
    walk(el);
  }
  function initSplit(d){
    var els=[].slice.call(d.querySelectorAll('.bapp-split'));
    if(!els.length)return;
    /* Reduced motion keeps the sentence exactly as authored — no spans at all. */
    if(reduced()){ els.forEach(function(e){ e.classList.add('bapp-in') }); return }
    els.forEach(splitWords);
  }

  /* ── Pointer ───────────────────────────────────────────────────────────────
     Two numbers, -1 to 1, published on the document element: how far the pointer
     is from the centre of the viewport. Layers read them in CSS, so following
     the cursor costs one variable write per frame no matter how many elements
     are doing it. Skipped entirely on touch, where there is no cursor to follow. */
  function initPointer(){
    if(window.__bappPointer)return;
    if(reduced()||tier()==='low')return;
    try{ if(window.matchMedia('(pointer: coarse)').matches)return }catch(e){}
    if(!DOC.querySelector('.bapp-pointer'))return;
    window.__bappPointer=1;
    var tx=0,ty=0,cx=0,cy=0,run=false;
    function frame(){
      cx+=(tx-cx)*0.08; cy+=(ty-cy)*0.08;
      var root=DOC.documentElement;
      root.style.setProperty('--bapp-mx',String(Math.round(cx*1000)/1000));
      root.style.setProperty('--bapp-my',String(Math.round(cy*1000)/1000));
      if(Math.abs(tx-cx)>0.001||Math.abs(ty-cy)>0.001)requestAnimationFrame(frame);
      else run=false;
    }
    window.addEventListener('pointermove',function(e){
      tx=(e.clientX/(window.innerWidth||1))*2-1;
      ty=(e.clientY/(window.innerHeight||1))*2-1;
      if(!run){ run=true; requestAnimationFrame(frame) }
    },{passive:true});
  }

  /* ── Smooth scroll ─────────────────────────────────────────────────────────
     Wheel input is coarse and steppy, which a pinned scrub exposes immediately:
     the held image jumps in 100px increments instead of scrubbing. This eases the
     wheel toward a target position.
     It is deliberately narrow. Touch is left alone — it already has inertia, and
     hijacking it is the single most complained-about pattern on sites that do
     this. Keyboard, anchor links and the scrollbar are untouched because only
     wheel events are intercepted, and any of them simply resets the target.     */
  function initSmooth(){
    if(window.__bappSmooth)return;
    if(!DOC.querySelector('[data-bapp-smooth]'))return;
    if(reduced()||tier()==='low')return;
    try{ if(window.matchMedia('(pointer: coarse)').matches)return }catch(e){}
    window.__bappSmooth=1;
    var target=window.scrollY||0, running=false, own=false;
    function max(){ return Math.max(0,(DOC.documentElement.scrollHeight||0)-(window.innerHeight||0)) }
    function frame(){
      var cur=window.scrollY;
      var next=cur+(target-cur)*0.14;
      if(Math.abs(target-next)<0.5){ next=target; running=false } else { requestAnimationFrame(frame) }
      own=true; window.scrollTo(0,next); own=false;
    }
    window.addEventListener('wheel',function(e){
      if(e.ctrlKey)return;
      /* Anything scrollable under the cursor keeps its own scrolling. */
      var el=e.target;
      while(el&&el!==DOC.body&&el!==DOC.documentElement){
        if(el.scrollHeight-el.clientHeight>4){
          var st=getComputedStyle(el).overflowY;
          if(st==='auto'||st==='scroll')return;
        }
        el=el.parentElement;
      }
      e.preventDefault();
      target=Math.max(0,Math.min(max(),target+e.deltaY*(e.deltaMode===1?32:1)));
      if(!running){ running=true; requestAnimationFrame(frame) }
    },{passive:false});
    window.addEventListener('scroll',function(){ if(!running&&!own)target=window.scrollY },{passive:true});
    window.addEventListener('resize',function(){ target=window.scrollY },{passive:true});
  }

  /* ── Scrubbed video ────────────────────────────────────────────────────────
     A video whose playhead is the scroll position. One file instead of the
     several hundred stills an image sequence needs, which on a metered
     connection is the difference between shipping this and not.                */
  function initVideoScrub(d){
    var els=[].slice.call(d.querySelectorAll('[data-bapp-scrub]'));
    if(!els.length)return;
    els.forEach(function(el){
      if(el.__bappScrub)return; el.__bappScrub=1;
      var v=el.tagName==='VIDEO'?el:el.querySelector('video');
      if(!v)return;
      v.pause(); v.muted=true; v.playsInline=true;
      var want=0, ticking=false;
      function apply(){
        ticking=false;
        var dur=v.duration;
        if(!dur||!isFinite(dur))return;
        var t=Math.max(0,Math.min(dur-0.05,want*dur));
        if(Math.abs(v.currentTime-t)>0.02)try{ v.currentTime=t }catch(e){}
      }
      function read(){
        /* Whichever driver the author used: a pinned hold, or its own pass. */
        var cs=getComputedStyle(el);
        var q=parseFloat(cs.getPropertyValue('--bapp-q'));
        if(isNaN(q))q=parseFloat(cs.getPropertyValue('--bapp-p'));
        if(isNaN(q)){
          var r=el.getBoundingClientRect(), vh=window.innerHeight||1;
          q=(vh-r.top)/(vh+r.height);
        }
        want=q<0?0:q>1?1:q;
        if(!ticking){ ticking=true; requestAnimationFrame(apply) }
      }
      window.addEventListener('scroll',read,{passive:true});
      window.addEventListener('resize',read);
      v.addEventListener('loadedmetadata',read);
      read();
    });
  }

  /* ── carousel ───────────────────────────────────────────────────────────
     The track is a native scroll-snap scroller, so swipe, trackpad and
     keyboard already work with none of this. Everything below is the part CSS
     cannot do, and every bit of it reads position from scrollLeft rather than
     keeping an index of its own -- two sources of truth is how a carousel ends
     up with the dots pointing at a slide nobody is looking at. */
  function initCarousel(root){
    var track=root.querySelector('[data-bapp-carousel-track]');
    if(!track)return;
    var slides=[].slice.call(track.children);
    if(slides.length<2)return;

    var wrap=root.hasAttribute('data-loop');
    var delay=parseInt(root.getAttribute('data-autoplay')||'0',10);
    var dots=null, prev=null, next=null, timer=null, stopped=false;

    function current(){
      var w=track.clientWidth||1;
      return Math.round(track.scrollLeft/w);
    }
    function go(i,smooth){
      var n=slides.length;
      var target=wrap?((i%n)+n)%n:Math.max(0,Math.min(n-1,i));
      try{ track.scrollTo({left:target*track.clientWidth,behavior:(smooth===false||reduced())?'auto':'smooth'}) }
      catch(e){ track.scrollLeft=target*track.clientWidth }
    }
    function sync(){
      var i=current();
      if(dots)[].slice.call(dots.children).forEach(function(d,di){
        d.setAttribute('aria-current',di===i?'true':'false');
      });
      if(prev&&!wrap)prev.disabled=i<=0;
      if(next&&!wrap)next.disabled=i>=slides.length-1;
    }

    if(root.hasAttribute('data-arrows')){
      prev=DOC.createElement('button');
      prev.type='button'; prev.className='bapp-car-arrow'; prev.setAttribute('data-prev','');
      prev.setAttribute('aria-label','Previous'); prev.innerHTML='&#8249;';
      next=DOC.createElement('button');
      next.type='button'; next.className='bapp-car-arrow'; next.setAttribute('data-next','');
      next.setAttribute('aria-label','Next'); next.innerHTML='&#8250;';
      prev.addEventListener('click',function(){ stop(); go(current()-1) });
      next.addEventListener('click',function(){ stop(); go(current()+1) });
      root.appendChild(prev); root.appendChild(next);
    }

    if(root.hasAttribute('data-dots')){
      dots=DOC.createElement('div');
      dots.className='bapp-car-dots'; dots.setAttribute('role','tablist');
      slides.forEach(function(s,i){
        var b=DOC.createElement('button');
        b.type='button'; b.className='bapp-car-dot';
        b.setAttribute('aria-label','Slide '+(i+1));
        b.addEventListener('click',function(){ stop(); go(i) });
        dots.appendChild(b);
      });
      root.appendChild(dots);
    }

    /* Autoplay never starts under reduced motion: a thing that moves by itself
       is not a decoration for everybody. */
    function tick(){ if(!stopped)go(current()+1) }
    function start(){
      if(!delay||reduced()||stopped||timer)return;
      timer=setInterval(tick,Math.max(2000,delay));
    }
    function pause(){ if(timer){ clearInterval(timer); timer=null } }
    function stop(){ stopped=true; pause(); if(btn)btn.remove() }

    var btn=null;
    if(delay&&root.hasAttribute('data-pause')&&!reduced()){
      btn=DOC.createElement('button');
      btn.type='button'; btn.className='bapp-car-pause';
      btn.setAttribute('aria-label','Pause'); btn.innerHTML='&#10073;&#10073;';
      btn.addEventListener('click',function(){
        if(timer){ pause(); btn.setAttribute('aria-label','Play'); btn.innerHTML='&#9654;' }
        else { start(); btn.setAttribute('aria-label','Pause'); btn.innerHTML='&#10073;&#10073;' }
      });
      root.appendChild(btn);
    }

    var raf=0;
    track.addEventListener('scroll',function(){
      if(raf)return; raf=requestAnimationFrame(function(){ raf=0; sync() });
    },{passive:true});
    /* A visitor who has taken hold of the carousel owns it from then on. */
    track.addEventListener('pointerdown',stop);
    track.addEventListener('wheel',stop,{passive:true});
    root.addEventListener('mouseenter',pause);
    root.addEventListener('mouseleave',start);
    root.addEventListener('focusin',pause);
    root.addEventListener('focusout',start);
    DOC.addEventListener('visibilitychange',function(){ DOC.hidden?pause():start() });
    window.addEventListener('resize',sync);

    sync(); start();
  }

  /* ── wishlist ───────────────────────────────────────────────────────────
     Hearts are rendered UNFILLED by the server, always: a published page is
     cached and shared, so a state baked into the HTML would show one shopper
     another's saved list. One request on load says which are this visitor's. */
  function initWishlist(scope){
    var buttons=[].slice.call(scope.querySelectorAll('[data-bapp-wishlist][data-product-id]'));
    if(!buttons.length)return;

    function token(){ try{ return localStorage.getItem('bapp_wish')||'' }catch(e){ return '' } }
    function keep(t){ if(t)try{ localStorage.setItem('bapp_wish',t) }catch(e){} }
    function paint(btn,on){
      btn.setAttribute('aria-pressed',on?'true':'false');
      btn.classList[on?'add':'remove']('text-primary');
    }

    var t=token();
    fetch('/api/public/wishlist'+(t?'?token='+encodeURIComponent(t):''),{headers:{accept:'application/json'}})
      .then(function(r){ return r.ok?r.json():null })
      .then(function(d){
        if(!d||!d.ids)return;
        var saved={}; d.ids.forEach(function(id){ saved[id]=1 });
        buttons.forEach(function(b){ if(saved[b.getAttribute('data-product-id')])paint(b,true) });
      })
      .catch(function(){});

    buttons.forEach(function(btn){
      if(btn.__bappWish)return; btn.__bappWish=1;
      btn.addEventListener('click',function(e){
        e.preventDefault(); e.stopPropagation();
        if(btn.getAttribute('aria-busy')==='true')return;
        var id=btn.getAttribute('data-product-id');
        if(!id)return;
        var was=btn.getAttribute('aria-pressed')==='true';
        /* Optimistic, then corrected by the server's answer: on a slow
           connection a heart that waits feels broken, and the only cost of
           being wrong is one flick back. */
        paint(btn,!was);
        btn.setAttribute('aria-busy','true');
        var payload={productId:id};
        var tk=token(); if(tk)payload.token=tk;
        fetch('/api/public/wishlist/toggle',{
          method:'POST',
          headers:{'content-type':'application/json'},
          body:JSON.stringify(payload)
        })
          .then(function(r){ return r.ok?r.json():null })
          .then(function(d){
            btn.removeAttribute('aria-busy');
            if(!d){ paint(btn,was); return }
            keep(d.sessionToken);
            paint(btn,!!d.wishlisted);
          })
          .catch(function(){ btn.removeAttribute('aria-busy'); paint(btn,was) });
      });
    });
  }

  /* ── who is reading this page ──────────────────────────────────────────
     The account pill, the cart and saved counters and the currency chips all
     need the same answer -- who this visitor is, what is in their basket, and
     which currencies this brand prices in -- so they share ONE request.

     None of it may be server-rendered. A published page is cached and served
     from the edge to everybody, so a count or a name baked into the HTML is
     another visitor's. Everything here is drawn unfilled and hidden, and this
     fills it in. */
  function initVisitor(scope){
    var accounts=[].slice.call(scope.querySelectorAll('[data-bapp-account]'));
    var counters=[].slice.call(scope.querySelectorAll('[data-bapp-cart],[data-bapp-saved]'));
    var monies=[].slice.call(scope.querySelectorAll('[data-bapp-currency]'));
    if(!accounts.length&&!counters.length&&!monies.length)return;
    /* 16 Dec 2026: ONE request per page, shared by every part that asks. This
       used to be a once-per-document flag, so a header the app drew later
       (the brand's frame around its shop and pages, site-band.tsx) found the
       flag set and its cart badge never filled. Each call now fills its own
       scope from the same answer; already-filled parts are left alone. */
    accounts=accounts.filter(function(el){ if(el.__bappVis)return false; el.__bappVis=1; return true });
    counters=counters.filter(function(el){ if(el.__bappVis)return false; el.__bappVis=1; return true });
    monies=monies.filter(function(el){ if(el.__bappVis)return false; el.__bappVis=1; return true });
    if(!accounts.length&&!counters.length&&!monies.length)return;

    function store(k){ try{ return localStorage.getItem(k)||'' }catch(e){ return '' } }
    function ask(){
      var q=[];
      var cartTok=store('cartSessionToken'); if(cartTok)q.push('cart='+encodeURIComponent(cartTok));
      var wishTok=store('bapp_wish'); if(wishTok)q.push('saved='+encodeURIComponent(wishTok));
      return fetch('/api/public/visitor'+(q.length?'?'+q.join('&'):''),{headers:{accept:'application/json'}})
        .then(function(r){ return r.ok?r.json():null })
        .catch(function(){ return null });
    }
    if(!DOC.__bappVisitorAsk)DOC.__bappVisitorAsk=ask();
    /* The shop says when the basket changed ('cart-updated', the same event the
       app's own dock listens for): every cart and saved badge on the page is
       counted again, so the designed header keeps step with the cart. */
    if(!DOC.__bappVisitorLive){
      DOC.__bappVisitorLive=1;
      window.addEventListener('cart-updated',function(){
        DOC.__bappVisitorAsk=ask();
        DOC.__bappVisitorAsk.then(function(d){
          if(!d)return;
          [].slice.call(DOC.querySelectorAll('[data-bapp-cart],[data-bapp-saved]')).forEach(function(el){
            count(el,el.hasAttribute('data-bapp-cart')?d.cart:d.saved);
          });
        });
      });
    }

    /* The currency chips do not wait for the network: the choice is already in
       this browser, and a chip that lights up a second late looks broken. */
    paintMoney(store('brandsapp:visitorCurrency'),null);
    monies.forEach(function(el){
      if(el.__bappCur)return; el.__bappCur=1;
      el.addEventListener('click',function(e){
        e.preventDefault();
        var code=(el.getAttribute('data-bapp-currency')||'').toUpperCase();
        if(!code)return;
        try{ localStorage.setItem('brandsapp:visitorCurrency',code) }catch(err){}
        /* Prices are rendered server-side, so the page has to be asked again
           rather than re-labelled in place. */
        window.location.reload();
      });
    });

    function paintMoney(chosen,offered){
      monies.forEach(function(el){
        var code=(el.getAttribute('data-bapp-currency')||'').toUpperCase();
        /* A currency this brand does not price in has nothing behind it, so it
           is not offered -- the same rule the storefront's own picker follows,
           which hides itself when there is nothing to choose between. */
        if(offered&&offered.indexOf(code)<0){ el.hidden=true; return }
        el.hidden=false;
        var on=chosen?chosen.toUpperCase()===code:el===monies[0];
        el.setAttribute('aria-current',on?'true':'false');
        /* The design's own two looks, which travel on the chip -- without the
           swap the preference changes and the row looks as if it had not. */
        var look=el.getAttribute(on?'data-on-class':'data-off-class');
        if(look)el.className=look;
      });
    }

    function count(el,n){
      var badge=el.querySelector('[data-bapp-count]');
      if(!badge)return;
      if(!n||n<1){ badge.hidden=true; badge.textContent=''; return }
      badge.textContent=n>99?'99+':String(n);
      badge.hidden=false;
    }

    function row(menu,text,href){
      var cls=menu.getAttribute('data-item-class')||'';
      var a=DOC.createElement('a');
      a.setAttribute('href',href);
      if(cls)a.className=cls;
      a.setAttribute('role','menuitem');
      a.textContent=text;
      menu.appendChild(a);
      return a;
    }

    function fillAccount(root,d){
      var signin=root.querySelector('[data-bapp-account-signin]');
      var trigger=root.querySelector('[data-bapp-account-trigger]');
      var menu=root.querySelector('[data-bapp-account-menu]');
      if(!d.user){ if(signin)signin.hidden=false; return }
      if(signin)signin.hidden=true;
      if(!trigger||!menu)return;
      trigger.hidden=false;
      /* The dropdown initialiser already keeps the panel closed with its own
         display:none, so the hidden attribute here would only lie to a screen
         reader once the panel is open. */
      menu.hidden=false;
      var initials=trigger.querySelector('[data-bapp-account-initials]');
      if(initials)initials.textContent=d.user.initials||'U';
      trigger.setAttribute('aria-label',d.user.name||d.user.email||'Account');
      if(menu.__bappFilled)return; menu.__bappFilled=1;
      menu.setAttribute('role','menu');

      var head=DOC.createElement('div');
      var hcls=menu.getAttribute('data-head-class')||'';
      if(hcls)head.className=hcls;
      head.textContent=d.user.name||d.user.email||'';
      menu.appendChild(head);

      var apps=d.apps||[];
      function has(a){ return apps.indexOf(a)>=0 }
      /* The same destinations the app's own account menu offers, in the same
         order -- a visitor who signs in on a builder-built page and on the shop
         must not find two different menus. */
      if(d.user.staff&&has('admin'))row(menu,'Dashboard','/admin/dashboard');
      row(menu,'My Account','/account');
      if(has('commerce'))row(menu,'My Orders','/account/orders');
      if(has('commerce'))row(menu,'Saved items','/account/wishlist');
      if(has('messaging')&&!d.user.staff)row(menu,'Support chat','/account/messages');
      if(has('school'))row(menu,'School Portal','/portal');

      var out=DOC.createElement('button');
      out.setAttribute('type','button');
      var icls=menu.getAttribute('data-item-class')||'';
      if(icls)out.className=icls;
      out.setAttribute('role','menuitem');
      out.textContent='Sign out';
      out.addEventListener('click',function(){
        out.disabled=true;
        fetch('/api/auth/sign-out',{method:'POST',headers:{'content-type':'application/json'},body:'{}'})
          .catch(function(){})
          .then(function(){ window.location.assign('/') });
      });
      menu.appendChild(out);
    }

    DOC.__bappVisitorAsk
      .then(function(d){
        if(!d)return;
        accounts.forEach(function(el){ fillAccount(el,d) });
        counters.forEach(function(el){
          count(el,el.hasAttribute('data-bapp-cart')?d.cart:d.saved);
        });
        paintMoney(d.currency,d.currencies||null);
      })
      /* A failed read leaves the page exactly as it was served: the sign-in
         link, no counts, every currency offered. Nothing here is load-bearing. */
      .catch(function(){});
  }

  /* ── a row that pages sideways ─────────────────────────────────────────
     The row already scrolls and snaps with no script at all; this adds the
     two arrows and keeps them disabled at the ends. They are placed in the
     element the author marked [data-bapp-scroller-controls] -- normally beside
     the heading -- so the design decides where they sit. */
  function initScroller(root){
    var controls=null, id=root.getAttribute('data-controls');
    if(id)controls=DOC.getElementById(id);
    if(!controls){
      var near=root.previousElementSibling;
      while(near&&!controls){
        controls=near.querySelector?near.querySelector('[data-bapp-scroller-controls]'):null;
        near=near.previousElementSibling;
      }
    }
    if(!controls)return;

    function make(dir,label,glyph){
      var b=DOC.createElement('button');
      b.type='button'; b.className='bapp-scroll-btn';
      b.setAttribute('aria-label',label); b.innerHTML=glyph;
      b.addEventListener('click',function(){
        var by=Math.max(160,Math.round(root.clientWidth*0.8))*dir;
        try{ root.scrollBy({left:by,behavior:reduced()?'auto':'smooth'}) }
        catch(e){ root.scrollLeft+=by }
      });
      return b;
    }
    var prev=make(-1,'Previous','&#8249;'), next=make(1,'Next','&#8250;');
    controls.appendChild(prev); controls.appendChild(next);

    function sync(){
      var max=root.scrollWidth-root.clientWidth-1;
      prev.disabled=root.scrollLeft<=0;
      next.disabled=root.scrollLeft>=max;
      /* Nothing to page: a pair of dead arrows is worse than none. */
      var fits=root.scrollWidth<=root.clientWidth+1;
      controls.hidden=fits;
    }
    var raf=0;
    root.addEventListener('scroll',function(){
      if(raf)return; raf=requestAnimationFrame(function(){ raf=0; sync() });
    },{passive:true});
    window.addEventListener('resize',sync);
    sync();
  }

  function init(scope){
    var d=scope||DOC;
    /* ── Content is visible unless THIS says otherwise ───────────────────────
       Every entrance effect starts at opacity 0. Hiding is therefore gated on
       this class, and this is the line that turns it on -- so a page whose
       script is slow, blocked or threw shows its text instead of a blank
       screen. It has to run before injectCss, because the moment the rules
       exist the hiding is live.

       The watchdog below is the second half: the gate being on means something
       must eventually add .bapp-in, and the observer is not guaranteed to --
       an element inside an ancestor that never becomes visible, a browser that
       throttles a background tab, a layout that settles late. After three
       seconds nothing is worth waiting for, so everything is revealed. A late
       reveal is a missed animation; no reveal is a missing page.            */
    try{
      DOC.documentElement.classList.add('bapp-anim-on');
      if(!window.__bappGateTimer){
        window.__bappGateTimer=setTimeout(function(){
          try{
            DOC.documentElement.classList.remove('bapp-anim-on');
            [].slice.call(DOC.querySelectorAll('.bapp-reveal')).forEach(function(e){ e.classList.add('bapp-in') });
          }catch(e){}
        },3000);
      }
    }catch(e){}
    injectCss();
    /* ONE FLAG PER INITIALISER, and never a shared one.
       These all used to guard on the same el.__bapp, which made them mutually
       exclusive by accident: whichever ran first claimed the element and every
       later pass skipped it. Since initReveal runs last, ANY element that was
       both a runtime module and animated -- an accordion of questions, a navbar,
       a set of tabs -- was never observed, and sat at opacity 0 for the life of
       the page. It is invisible in the worst way, because the markup is present
       and correct and the content is simply never shown. Found on a generated
       restaurant page whose entire FAQ had vanished. */
    d.querySelectorAll('[data-bapp-tabs]').forEach(function(el){ if(el.__bappTabs)return; el.__bappTabs=1; initTabs(el) });
    d.querySelectorAll('[data-bapp-accordion]').forEach(function(el){ if(el.__bappAcc)return; el.__bappAcc=1; initAccordion(el) });
    d.querySelectorAll('[data-bapp-dropdown]').forEach(function(el){ if(el.__bappDrop)return; el.__bappDrop=1; initDropdown(el) });
    d.querySelectorAll('[data-bapp-form]').forEach(function(el){ if(el.__bappForm)return; el.__bappForm=1; initForm(el) });
    d.querySelectorAll('[data-bapp-bgvideo]').forEach(function(el){ if(el.__bappBg)return; el.__bappBg=1; initBgVideo(el) });
    d.querySelectorAll('[data-bapp-navbar]').forEach(function(el){ if(el.__bappNav)return; el.__bappNav=1; initNavbar(el) });
    d.querySelectorAll('[data-bapp-carousel]').forEach(function(el){ if(el.__bappCar)return; el.__bappCar=1; initCarousel(el) });
    d.querySelectorAll('[data-bapp-scroller]').forEach(function(el){ if(el.__bappScr)return; el.__bappScr=1; initScroller(el) });
    initWishlist(d);
    initVisitor(d);
    tier();
    initSplit(d);
    initReveal(d);
    initScrollMotion(d);
    initPin(d);
    initStagger(d);
    initPointer();
    initSmooth();
    initVideoScrub(d);
  }
  if(DOC.readyState!=='loading')init();
  else DOC.addEventListener('DOMContentLoaded',function(){ init() });
  window.__bappRuntime=init;
})();`
