// The field battle's interface: the top bar (clock, go-codes, Go, morale states, the farm),
// element cards, the standing orders panel, the verb menu, alerts, the briefing and the
// debrief. Plain DOM over the canvas, restrained: dark panels, one sand accent, states as
// words, no countdowns.
import {
  E_BROKEN,
  E_CONTACT,
  E_FIRING,
  E_FROZEN,
  E_GONE,
  E_IDLE,
  E_MOVING,
  E_PINNED,
  E_SHAKEN,
  E_WAITING,
  K_DRONE,
  K_IFV,
  K_MORTAR,
  K_SQUAD,
  K_WEAPONS,
  MORALE_BROKEN,
  MORALE_WAVERING,
  OBJECTIVE_HOLD,
  PHASE_PLAN,
  PRESETS,
  RULES,
  ST_DEAD,
  ST_DOWN,
  ST_LIGHT,
  V_ASSAULT,
  V_FIRE,
  V_HOLD,
  V_MOVE,
  V_RUSH,
  V_SMOKE,
  V_SNEAK,
} from '../sim/field/battle';
import type { ElementInit, FieldInit, FieldSnapshot } from './protocol';

const CSS = `
#fui { position: fixed; inset: 0; pointer-events: none; font: 12.5px/1.4 system-ui, -apple-system, sans-serif; color: #e8e6e1; user-select: none; }
#fui .panel { background: rgba(20, 22, 23, 0.8); border-radius: 3px; pointer-events: auto; }
#ftop { position: fixed; top: 8px; left: 50%; transform: translateX(-50%); display: flex; gap: 10px; align-items: center; padding: 5px 10px; white-space: nowrap; }
#ftop .clock { font-variant-numeric: tabular-nums; font-weight: 600; min-width: 64px; }
#ftop .clock.plan { color: #d8d2b8; }
#ftop button, #frules button, .fbtn { font: inherit; color: #e8e6e1; background: #2a2c2d; border: 1px solid #55524b; border-radius: 3px; padding: 3px 9px; cursor: pointer; }
#ftop button:hover, #frules button:hover, .fbtn:hover { border-color: #a9a38f; }
#ftop button:disabled { opacity: 0.45; cursor: default; }
#ftop button.go { background: #d8d2b8; color: #1b1d1e; border-color: #d8d2b8; font-weight: 700; padding: 3px 16px; }
#ftop button.fired { background: #3b3a33; color: #d8d2b8; border-color: #3b3a33; }
#ftop .code b { font-weight: 700; }
#ftop .code small { opacity: 0.7; margin-left: 4px; }
#ftop .morale { display: flex; gap: 10px; }
#ftop .tag { padding: 1px 7px; border-left: 3px solid #6b6660; }
#ftop .tag.good { border-left-color: #8fae6a; }
#ftop .tag.warn { border-left-color: #d9a441; color: #f0d08a; }
#ftop .tag.bad { border-left-color: #c0604a; color: #f0b49a; }
#fcards { position: fixed; left: 8px; top: 8px; width: 236px; display: flex; flex-direction: column; gap: 5px; }
#fcards .card { padding: 5px 7px 6px; border-left: 3px solid transparent; cursor: pointer; }
#fcards .card.sel { border-left-color: #d8d2b8; background: rgba(42, 42, 38, 0.9); }
#fcards .card .h { display: flex; gap: 6px; align-items: baseline; }
#fcards .card .h kbd { font: inherit; opacity: 0.55; width: 10px; }
#fcards .card .h .n { font-weight: 600; }
#fcards .card .h .s { margin-left: auto; font-size: 11.5px; }
#fcards .card .o { font-size: 11px; opacity: 0.75; margin-top: 2px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
#fcards .pips { display: flex; gap: 3px; margin-top: 4px; align-items: center; }
#fcards .pip { width: 8px; height: 8px; border-radius: 50%; background: #b9b39c; }
#fcards .pip.light { background: #d9a441; }
#fcards .pip.down { background: #c0604a; }
#fcards .pip.dead { background: #4a4843; }
#fcards .supp { margin-left: auto; width: 54px; height: 4px; background: rgba(255,255,255,0.12); }
#fcards .supp i { display: block; height: 100%; background: #d9a441; }
.s-warn { color: #f0d08a; } .s-bad { color: #f0b49a; } .s-good { color: #bcd59a; } .s-dim { opacity: 0.7; }
#frules { position: fixed; right: 8px; top: 56px; width: 268px; padding: 8px 10px 10px; display: none; }
#frules h3 { margin: 0 0 6px; font-size: 13px; font-weight: 600; }
#frules .presets { display: flex; gap: 5px; margin-bottom: 8px; }
#frules .presets button.on { background: #d8d2b8; color: #1b1d1e; border-color: #d8d2b8; }
#frules .rule { margin: 5px 0; }
#frules .rule .l { opacity: 0.75; font-size: 11.5px; margin-bottom: 2px; }
#frules .rule .opts { display: flex; gap: 4px; }
#frules .rule button { padding: 2px 6px; font-size: 11.5px; flex: 1; }
#frules .rule button.on { background: #4a4a40; border-color: #d8d2b8; }
#fmenu { position: fixed; min-width: 180px; padding: 6px 0; display: none; z-index: 5; }
#fmenu .t { padding: 2px 12px 5px; font-size: 11.5px; opacity: 0.75; white-space: nowrap; }
#fmenu .codes { display: flex; gap: 4px; padding: 0 10px 6px; }
#fmenu .codes button { flex: 1; font: inherit; color: #e8e6e1; background: #2a2c2d; border: 1px solid #55524b; border-radius: 3px; padding: 2px 0; cursor: pointer; }
#fmenu .codes button.on { background: #d8d2b8; color: #1b1d1e; border-color: #d8d2b8; font-weight: 700; }
#fmenu .item { padding: 4px 12px; cursor: pointer; display: flex; gap: 10px; }
#fmenu .item:hover { background: rgba(216, 210, 184, 0.16); }
#fmenu .item.off { opacity: 0.35; pointer-events: none; }
#fmenu .item kbd { font: inherit; opacity: 0.55; margin-left: auto; }
#fmenu .foot { padding: 5px 12px 0; font-size: 11px; opacity: 0.6; }
#falerts { position: fixed; right: 8px; bottom: 34px; width: 300px; display: flex; flex-direction: column; gap: 3px; align-items: flex-end; }
#falerts .a { padding: 3px 9px; font-size: 12.5px; cursor: pointer; transition: opacity 3s; }
#falerts .a.good { color: #bcd59a; } #falerts .a.bad { color: #f0b49a; } #falerts .a.warn { color: #f0d08a; }
#falerts .a.old { opacity: 0.45; }
#fhint { position: fixed; left: 8px; bottom: 6px; padding: 3px 8px; font-size: 12px; max-width: 60vw; }
#fmarks { position: fixed; inset: 0; overflow: hidden; }
#fmarks .mk { position: absolute; left: 0; top: 0; transform: translate(-50%, -100%); padding: 1px 6px; border-radius: 2px; background: rgba(20,22,23,0.78); font-size: 11.5px; white-space: nowrap; pointer-events: auto; cursor: pointer; border-bottom: 2px solid #b9b39c; }
#fmarks .mk.sel { background: rgba(216, 210, 184, 0.92); color: #1b1d1e; }
#fmarks .mk.foe { border-bottom-color: #c0604a; cursor: default; }
#fmarks .mk.contact { background: rgba(60, 30, 24, 0.7); border-bottom-color: #c0604a; cursor: default; }
#fmarks .mk .st { margin-left: 5px; opacity: 0.85; }
#fmarks .tag { position: absolute; left: 0; top: 0; transform: translate(-50%, -50%); font-size: 11px; font-weight: 700; padding: 0 4px; border-radius: 2px; background: #d8d2b8; color: #1b1d1e; pointer-events: none; }
#fmarks .tag.fire { background: #c0604a; color: #fff; }
#fmarks .tag.inc { background: #d9a441; }
#fmarks .tag.obj { background: rgba(20,22,23,0.7); color: #e8e2c8; font-weight: 600; }
#fbox { position: fixed; display: none; border: 1px solid #d8d2b8; background: rgba(216, 210, 184, 0.1); }
.fscreen { position: fixed; left: 50%; top: 50%; transform: translate(-50%, -50%); width: min(600px, 92vw); max-height: 88vh; overflow: auto; padding: 20px 24px 18px; font-size: 14px; line-height: 1.5; pointer-events: auto; }
.fscreen h1 { margin: 0 0 2px; font-size: 24px; font-weight: 600; }
.fscreen h2 { margin: 0 0 10px; font-size: 14.5px; font-weight: 500; color: #d8d2b8; }
.fscreen ul { padding-left: 18px; margin: 6px 0; }
.fscreen .keys { display: grid; grid-template-columns: 110px 1fr; gap: 2px 10px; font-size: 13px; margin: 8px 0; }
.fscreen .keys b { color: #d8d2b8; font-weight: 600; }
.fscreen .actions { display: flex; gap: 10px; margin-top: 14px; }
.fscreen button { font: inherit; padding: 6px 14px; border: 1px solid #5d5a52; border-radius: 3px; background: #2a2c2d; color: #e8e6e1; cursor: pointer; }
.fscreen button.primary { background: #d8d2b8; border-color: #d8d2b8; color: #1b1d1e; font-weight: 600; }
.fscreen td { padding: 2px 18px 2px 0; } .fscreen td.num { text-align: right; font-variant-numeric: tabular-nums; }
`;

export const RULE_TEXT: { label: string; opts: string[] }[] = [
  { label: 'On contact', opts: ['Halt, return fire', 'Keep moving', 'Break contact'] },
  { label: 'Fire', opts: ['At will', 'Return fire only', 'Hold fire'] },
  { label: 'Enemy drone overhead', opts: ['Freeze', 'Keep going'] },
  { label: 'Man down', opts: ['Treat him', 'Push on'] },
  { label: 'Pinned', opts: ['Stay down', 'Pull back'] },
  { label: 'Open fire at', opts: ['Any range', '400 m', '150 m'] },
];

export const VERB_TEXT = [
  'Move',
  'Rush',
  'Sneak',
  'Fire here',
  'Hold, face here',
  'Assault',
  'Smoke',
];
export const VERB_KEYS = ['M', 'R', 'N', 'F', 'H', 'T', 'X'];

export function verbsFor(kind: number): boolean[] {
  switch (kind) {
    case K_SQUAD:
      return [true, true, true, true, true, true, true];
    case K_WEAPONS:
      return [true, true, true, true, true, false, false];
    case K_IFV:
      return [true, true, true, true, true, true, true];
    case K_MORTAR:
      return [false, false, false, true, false, false, true];
    case K_DRONE:
      return [true, false, false, false, false, false, false];
  }
  return [false, false, false, false, false, false, false];
}

function stateText(kind: number, st: number, waitCode: number): [string, string] {
  if (kind === K_MORTAR) return ['', ''];
  switch (st) {
    case E_MOVING:
      return ['Moving', ''];
    case E_WAITING:
      return [`Waiting for ${'ABC'[waitCode - 1]}`, 's-dim'];
    case E_CONTACT:
      return ['In contact', 's-warn'];
    case E_PINNED:
      return ['Pinned', 's-bad'];
    case E_FROZEN:
      return ['Freezing (drone)', 's-warn'];
    case E_BROKEN:
      return ['Broken', 's-bad'];
    case E_FIRING:
      return ['Firing', ''];
    case E_GONE:
      return ['Out of action', 's-bad'];
    case E_SHAKEN:
      return ['Shaken', 's-warn'];
    case E_IDLE:
      return kind === K_DRONE ? ['Orbiting', ''] : ['Holding', 's-dim'];
  }
  return ['', ''];
}

export interface Ui {
  update(s: FieldSnapshot, selected: Set<number>): void;
  /** show the orders menu at the cursor for the selected elements */
  openMenu(
    px: number,
    py: number,
    els: ElementInit[],
    planning: boolean,
    inDeploy: boolean,
    queue: boolean,
  ): void;
  closeMenu(): void;
  menuOpen(): boolean;
  /** a key while the menu is open: true if it took it */
  menuKey(key: string): boolean;
  alert(text: string, tone: '' | 'good' | 'bad' | 'warn', x: number, y: number): void;
  latestAlert(): [number, number] | null;
  hint(text: string): void;
  briefing(onClose: () => void): void;
  debrief(s: FieldSnapshot): void;
  marks: HTMLElement;
  box: HTMLElement;
}

export interface UiHandlers {
  select(el: number, add: boolean): void;
  focus(el: number): void;
  go(): void;
  code(c: number): void;
  withdraw(): void;
  rules(rules: number[]): void;
  order(verb: number, code: number, queue: boolean): void;
  deploy(): void;
  jump(x: number, y: number): void;
}

export function createUi(init: FieldInit, h: UiHandlers): Ui {
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.appendChild(style);
  const root = document.createElement('div');
  root.id = 'fui';
  document.body.appendChild(root);
  const mk = (tag: string, id: string, cls = '') => {
    const e = document.createElement(tag);
    if (id) e.id = id;
    if (cls) e.className = cls;
    root.appendChild(e);
    return e;
  };
  const marks = mk('div', 'fmarks');
  const box = mk('div', 'fbox');
  const top = mk('div', 'ftop', 'panel');
  const cards = mk('div', 'fcards');
  const rulesPanel = mk('div', 'frules', 'panel');
  const menu = mk('div', 'fmenu', 'panel');
  const alerts = mk('div', 'falerts');
  const hintEl = mk('div', 'fhint', 'panel');
  menu.addEventListener('contextmenu', (e) => e.preventDefault());

  // ---- top bar ----
  top.innerHTML = `
    <span class="clock plan">Planning</span>
    <button class="code" data-c="1"><b>A</b><small>F1</small></button>
    <button class="code" data-c="2"><b>B</b><small>F2</small></button>
    <button class="code" data-c="3"><b>C</b><small>F3</small></button>
    <button class="go">Go</button>
    <span class="morale"><span class="tag us">Platoon: steady</span><span class="tag them">Enemy: steady</span><span class="tag farm">Farm: enemy</span></span>`;
  const clock = top.querySelector('.clock') as HTMLElement;
  const goBtn = top.querySelector('.go') as HTMLButtonElement;
  const codeBtns = [...top.querySelectorAll<HTMLButtonElement>('.code')];
  const usTag = top.querySelector('.us') as HTMLElement;
  const themTag = top.querySelector('.them') as HTMLElement;
  const farmTag = top.querySelector('.farm') as HTMLElement;
  goBtn.onclick = () => (goBtn.textContent === 'Go' ? h.go() : h.withdraw());
  codeBtns.forEach((b) => (b.onclick = () => h.code(Number(b.dataset.c))));

  // ---- cards ----
  const mine = init.elements.filter((e) => e.side === 0);
  const cardEls = mine.map((e, k) => {
    const c = document.createElement('div');
    c.className = 'card panel';
    c.innerHTML = `<div class="h"><kbd>${k + 1}</kbd><span class="n">${e.name}</span><span class="s"></span></div><div class="pips"></div><div class="o"></div>`;
    c.onclick = (ev) => h.select(e.id, ev.shiftKey);
    c.ondblclick = () => h.focus(e.id);
    cards.appendChild(c);
    const pips = c.querySelector('.pips') as HTMLElement;
    for (let i = 0; i < e.men.length; i++)
      pips.appendChild(document.createElement('span')).className = 'pip';
    if (e.men.length) {
      const s = document.createElement('span');
      s.className = 'supp';
      s.title = 'suppression';
      s.appendChild(document.createElement('i'));
      pips.appendChild(s);
    }
    return c;
  });

  // ---- standing orders ----
  let rulesFor: number[] = [];
  let rulesNow: number[] = [];
  const renderRules = () => {
    rulesPanel.innerHTML = '';
    const title = document.createElement('h3');
    const names = rulesFor.map((id) => init.elements[id].name);
    title.textContent = `Standing orders: ${names.join(', ')}`;
    rulesPanel.appendChild(title);
    const pre = document.createElement('div');
    pre.className = 'presets';
    for (const [name, r] of Object.entries(PRESETS)) {
      const b = document.createElement('button');
      b.textContent = name[0].toUpperCase() + name.slice(1);
      if (r.every((v, k) => v === rulesNow[k])) b.className = 'on';
      b.onclick = () => h.rules([...r]);
      pre.appendChild(b);
    }
    rulesPanel.appendChild(pre);
    RULE_TEXT.forEach((rt, k) => {
      const row = document.createElement('div');
      row.className = 'rule';
      row.innerHTML = `<div class="l">${rt.label}</div>`;
      const opts = document.createElement('div');
      opts.className = 'opts';
      rt.opts.forEach((o, v) => {
        const b = document.createElement('button');
        b.textContent = o;
        if (rulesNow[k] === v) b.className = 'on';
        b.onclick = () => {
          const r = rulesNow.slice();
          r[k] = v;
          h.rules(r);
        };
        opts.appendChild(b);
      });
      row.appendChild(opts);
      rulesPanel.appendChild(row);
    });
  };

  // ---- menu ----
  let menuCode = 0;
  let menuQueue = false;
  let menuVerbs: boolean[] = [];
  let menuDeploy = false;
  const doVerb = (v: number) => {
    if (!menuVerbs[v]) return;
    menu.style.display = 'none';
    h.order(v, menuCode, menuQueue);
  };

  // ---- alerts ----
  const alertList: { el: HTMLElement; x: number; y: number; t: number }[] = [];

  let lastPhase = -1;
  return {
    marks,
    box,
    update(s, selected) {
      const planning = s.phase === PHASE_PLAN;
      if (planning) {
        clock.textContent = 'Planning (paused)';
        clock.className = 'clock plan';
      } else {
        const sec = Math.floor(s.tick / 10);
        clock.textContent = `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
        clock.className = 'clock';
      }
      if (s.phase !== lastPhase) {
        goBtn.textContent = planning ? 'Go' : 'Withdraw';
        goBtn.className = planning ? 'go' : '';
        lastPhase = s.phase;
      }
      // go-codes: how many elements wait on each
      const waiting = [0, 0, 0, 0];
      mine.forEach((e) => {
        const ev = s.elements[e.id];
        for (let k = 0; k < ev.steps.length; k += 4)
          if (ev.steps[k + 3] > 0 && !s.codes[ev.steps[k + 3]]) waiting[ev.steps[k + 3]]++;
      });
      codeBtns.forEach((b, k) => {
        const c = k + 1;
        const fired = !!s.codes[c];
        b.disabled = planning || fired;
        b.className = `code${fired ? ' fired' : ''}`;
        b.innerHTML = `<b>${'ABC'[k]}</b><small>${fired ? 'fired' : waiting[c] ? `${waiting[c]} waiting` : 'F' + c}</small>`;
      });
      const ms = (st: number, who: string) =>
        st === MORALE_BROKEN
          ? [`${who}: broken`, 'bad']
          : st === MORALE_WAVERING
            ? [`${who}: wavering`, 'warn']
            : [`${who}: steady`, 'good'];
      const [ut, uc] = ms(s.moraleState[0], 'Platoon');
      usTag.textContent = ut;
      usTag.className = `tag us ${uc}`;
      const [tt, tc] = ms(s.moraleState[1], 'Enemy');
      themTag.textContent = tt;
      themTag.className = `tag them ${tc === 'good' ? '' : tc}`;
      if (s.objectiveTicks > 0) {
        farmTag.textContent =
          s.objectiveTicks >= OBJECTIVE_HOLD - 1 ? 'Farm: yours' : 'Farm: securing';
        farmTag.className = 'tag farm good';
      } else {
        farmTag.textContent = 'Farm: enemy';
        farmTag.className = 'tag farm';
      }
      // cards
      mine.forEach((e, k) => {
        const c = cardEls[k];
        const ev = s.elements[e.id];
        c.classList.toggle('sel', selected.has(e.id));
        const wait = ev.steps.length && ev.steps[3] > 0 && !s.codes[ev.steps[3]] ? ev.steps[3] : 0;
        let [st, cls] = stateText(e.kind, ev.state, wait);
        if (e.kind === K_MORTAR) {
          const on = s.missions.length ? `on the way` : 'ready';
          [st, cls] = [on, s.missions.length ? 's-warn' : 's-dim'];
        }
        const sEl = c.querySelector('.s') as HTMLElement;
        sEl.textContent = st;
        sEl.className = `s ${cls}`;
        const pips = c.querySelectorAll<HTMLElement>('.pip');
        let supp = 0;
        let alive = 0;
        e.men.forEach((i, j) => {
          const stt = s.state[i];
          pips[j].className =
            `pip${stt === ST_DEAD ? ' dead' : stt === ST_DOWN ? ' down' : stt === ST_LIGHT ? ' light' : ''}`;
          if (stt <= ST_LIGHT) {
            supp += s.supp[i];
            alive++;
          }
        });
        const bar = c.querySelector('.supp i') as HTMLElement | null;
        if (bar) bar.style.width = `${Math.min(100, alive ? supp / alive / 8 : 0)}%`;
        // what it is doing and what comes next
        const o = c.querySelector('.o') as HTMLElement;
        const parts: string[] = [];
        for (let k2 = 0; k2 < ev.steps.length && parts.length < 3; k2 += 4) {
          const code = ev.steps[k2 + 3];
          const v = ev.steps[k2];
          const name =
            e.kind === K_MORTAR
              ? v === V_SMOKE
                ? 'smoke mission'
                : 'HE mission'
              : e.kind === K_DRONE
                ? 'fly'
                : VERB_TEXT[v].toLowerCase();
          parts.push(`${code && !s.codes[code] ? `[${'ABC'[code - 1]}] ` : ''}${name}`);
        }
        let extra = '';
        if (e.kind === K_MORTAR) extra = `HE ${ev.he} · smoke ${ev.smokeMissions}`;
        else if (e.kind === K_SQUAD) extra = `smoke ${ev.smoke}`;
        o.textContent = [parts.join(' → ') || (ev.hasFire ? 'firing at a point' : ''), extra]
          .filter(Boolean)
          .join(' · ');
      });
      // standing orders for the selection (squads, weapons, IFV)
      const ruled = [...selected].filter((id) => {
        const k = init.elements[id].kind;
        return init.elements[id].side === 0 && (k === K_SQUAD || k === K_WEAPONS || k === K_IFV);
      });
      if (ruled.length) {
        const r = s.elements[ruled[0]].rules;
        const changed = ruled.join() !== rulesFor.join() || r.join() !== rulesNow.join();
        rulesFor = ruled;
        rulesNow = r.slice(0, RULES);
        if (changed) renderRules();
        rulesPanel.style.display = 'block';
      } else {
        rulesPanel.style.display = 'none';
        rulesFor = [];
      }
      // alerts fade
      const now = performance.now();
      for (const a of alertList) if (now - a.t > 12_000) a.el.classList.add('old');
    },
    openMenu(px, py, els, planning, inDeploy, queue) {
      menuQueue = queue;
      menuDeploy = planning && inDeploy && els.some((e) => e.kind !== K_MORTAR);
      menuVerbs = [false, false, false, false, false, false, false];
      for (const e of els) verbsFor(e.kind).forEach((on, v) => (menuVerbs[v] ||= on));
      const onlyMortar = els.every((e) => e.kind === K_MORTAR);
      const onlyDrone = els.every((e) => e.kind === K_DRONE);
      menu.innerHTML = '';
      const t = document.createElement('div');
      t.className = 't';
      t.textContent = `${els.map((e) => e.name).join(', ')}${queue ? ' (queue)' : ''}`;
      menu.appendChild(t);
      const codes = document.createElement('div');
      codes.className = 'codes';
      ['Now', 'A', 'B', 'C'].forEach((label, c) => {
        const b = document.createElement('button');
        b.textContent = label;
        b.title = c ? `wait for go-code ${label}` : 'as soon as the element gets to it';
        if (c === menuCode) b.className = 'on';
        b.onclick = () => {
          menuCode = c;
          codes.querySelectorAll('button').forEach((x, j) => (x.className = j === c ? 'on' : ''));
        };
        codes.appendChild(b);
      });
      menu.appendChild(codes);
      if (menuDeploy) {
        const d = document.createElement('div');
        d.className = 'item';
        d.innerHTML = `Deploy here<kbd>D</kbd>`;
        d.onclick = () => {
          menu.style.display = 'none';
          h.deploy();
        };
        menu.appendChild(d);
      }
      const order = [V_MOVE, V_RUSH, V_SNEAK, V_FIRE, V_HOLD, V_ASSAULT, V_SMOKE];
      for (const v of order) {
        if (!menuVerbs[v] && (onlyMortar || onlyDrone)) continue;
        const it = document.createElement('div');
        it.className = `item${menuVerbs[v] ? '' : ' off'}`;
        let label = VERB_TEXT[v];
        if (onlyMortar) label = v === V_FIRE ? 'HE mission (60-90 s)' : 'Smoke mission (60-90 s)';
        if (onlyDrone) label = 'Fly here';
        it.innerHTML = `${label}<kbd>${VERB_KEYS[v]}</kbd>`;
        it.onclick = () => doVerb(v);
        menu.appendChild(it);
      }
      const foot = document.createElement('div');
      foot.className = 'foot';
      foot.textContent = 'Shift: add to the queue · Esc: close';
      menu.appendChild(foot);
      menu.style.display = 'block';
      const w = menu.offsetWidth;
      const hh = menu.offsetHeight;
      menu.style.left = `${Math.min(px + 6, window.innerWidth - w - 6)}px`;
      menu.style.top = `${Math.min(py + 6, window.innerHeight - hh - 6)}px`;
    },
    closeMenu() {
      menu.style.display = 'none';
    },
    menuOpen: () => menu.style.display === 'block',
    menuKey(key) {
      const k = key.toUpperCase();
      if (k === 'D' && menuDeploy) {
        menu.style.display = 'none';
        h.deploy();
        return true;
      }
      const v = VERB_KEYS.indexOf(k);
      if (v >= 0) {
        doVerb(v);
        return true;
      }
      return false;
    },
    alert(text, tone, x, y) {
      const el = document.createElement('div');
      el.className = `a panel ${tone}`;
      el.textContent = text;
      el.onclick = () => h.jump(x, y);
      alerts.appendChild(el);
      alertList.push({ el, x, y, t: performance.now() });
      while (alertList.length > 7) alertList.shift()!.el.remove();
    },
    latestAlert() {
      const a = alertList[alertList.length - 1];
      return a ? [a.x, a.y] : null;
    },
    hint(text) {
      hintEl.textContent = text;
    },
    briefing(onClose) {
      const s = document.createElement('div');
      s.className = 'fscreen panel';
      s.innerHTML = `
        <h1>Take the farm</h1>
        <h2>Battle-feel prototype · the battle is paused until you press Go</h2>
        <p>An enemy platoon holds the farm 800 m north of your start line. The drone saw men along the
        hedge in front of it and movement in the hamlet to the west; expect a machine gun, an IFV,
        mortars and their own drone. Take the farm, or break them.</p>
        <p>You have three squads, a weapons team (machine gun and anti-tank missiles), an IFV, a
        mortar section and an ISR drone. Fields are open. Hedges, the wood in the east, the rise in the
        south-west and the brook's hollow give cover. Fire pins men; flanks, high explosive and men
        caught in the open decide it.</p>
        <div class="keys">
          <b>W A S D, Q E</b><span>move and turn the camera; wheel zooms; middle drag pans</span>
          <b>1 to 7, click</b><span>pick an element; drag a box to pick several; shift adds</span>
          <b>Right click</b><span>orders: move, rush, sneak, fire, hold, assault, smoke. Pick A, B or C in the
          menu to make the order wait for that go-code; shift adds it to the queue</span>
          <b>Standing orders</b><span>the panel on the right: what the element does by itself on contact,
          under a drone, when pinned</span>
          <b>Go (Enter)</b><span>starts the battle. It never pauses after that</span>
          <b>F1 F2 F3</b><span>fire go-codes A, B, C</span>
          <b>Space, Tab</b><span>jump to the latest alert, cycle squads in contact</span>
        </div>
        <div class="actions"><button class="primary">Study the ground</button></div>`;
      root.appendChild(s);
      (s.querySelector('button') as HTMLButtonElement).onclick = () => {
        s.remove();
        onClose();
      };
    },
    debrief(s) {
      const d = document.createElement('div');
      d.className = 'fscreen panel';
      const title =
        s.result === 1
          ? 'The farm is yours'
          : s.result === 3
            ? 'You pulled back'
            : 'The attack failed';
      const sec = Math.floor(s.tick / 10);
      d.innerHTML = `
        <h1>${title}</h1>
        <h2>${Math.floor(sec / 60)} min ${sec % 60} s</h2>
        <table>
          <tr><td></td><td class="num">Your platoon</td><td class="num">Enemy</td></tr>
          <tr><td>Killed</td><td class="num">${s.stats.killed[0]}</td><td class="num">${s.stats.killed[1]}</td></tr>
          <tr><td>Wounded, down</td><td class="num">${s.stats.down[0]}</td><td class="num">${s.stats.down[1]}</td></tr>
          <tr><td>Wounded, fought on</td><td class="num">${s.stats.light[0]}</td><td class="num">${s.stats.light[1]}</td></tr>
        </table>
        <p class="s-dim">Tell Claude what felt wrong: pace, how long fights lasted, whether you wished you could pause.</p>
        <div class="actions"><button class="primary">Play again</button></div>`;
      root.appendChild(d);
      (d.querySelector('button') as HTMLButtonElement).onclick = () => location.reload();
    },
  };
}
