// The start screen with the mission briefing, and the debrief when the mission ends. Plain
// HTML over the game; the block stands behind the start screen with the men in place.
import type { Debrief } from './mission';

function panel(id: string, html: string): HTMLDivElement {
  document.getElementById(id)?.remove();
  const el = document.createElement('div');
  el.id = id;
  el.className = 'screen';
  el.innerHTML = html;
  document.body.appendChild(el);
  return el;
}

function button(el: HTMLElement, label: string, primary: boolean, go: () => void): void {
  const b = document.createElement('button');
  b.textContent = label;
  if (primary) b.className = 'primary';
  b.onclick = go;
  el.querySelector('.actions')!.appendChild(b);
}

const KEYS_PLATOON = `<ul>
      <li><b>1</b>, <b>2</b>, <b>3</b> pick a squad; press it again for its fireteam A, then B;
      <b>4</b> the whole platoon. Or click a card, click a man, drag a box</li>
      <li><b>W A S D</b> or the arrows move the camera, <b>Q E</b> turn it, the wheel zooms</li>
      <li><b>Z</b> looks a floor lower into the buildings, <b>shift Z</b> back up</li>
      <li><b>Right click</b> moves your men (double click: fast, alt: sneak)</li>
      <li><b>F</b> suppress, <b>T</b> assault, <b>C</b> clear a room, <b>B</b> breach a wall,
      <b>R</b> roof, <b>G</b> fall back, <b>X</b> smoke, <b>H</b> hold</li>
      <li><b>M</b> turns the sound off and on</li>
    </ul>`;

/** Shows the briefing; resolves when the player starts. `mission`: the full mission with a
 * platoon, else the one-squad battle. */
export function showStart(mission = false): Promise<void> {
  const el = mission
    ? panel(
        'start',
        `<h1>Revolution II</h1>
    <h2>Mission: Hold the crossroads</h2>
    <p>The enemy holds the city block. One rifle squad is in <b>A</b>, the four-storey
    corner block on the two streets; another in <b>C</b>, the tall five-storey block at the
    far end of the north street; a third waits in <b>E</b>, the shops on the east side of
    the courtyard, as their reserve. Your platoon, three squads of ten, is out of sight in
    the south-west corner.</p>
    <p><b>Take A and C.</b> A building is yours once your men are in it and no enemy who can
    still fight is, for ten seconds. Expect the reserve to come for the first one you take.
    When both are yours the enemy will counter-attack from the south and the east:
    <b>hold both for six minutes.</b> You have 22 minutes for the assault.</p>
    ${KEYS_PLATOON}
    <p class="tip">Fire and manoeuvre: one squad suppresses the windows while another
    moves; keep the third back. Breach a wall rather than walk through the door they are
    watching, and clear a building floor by floor.</p>
    <div class="actions"></div>`,
      )
    : panel(
        'start',
        `<h1>Revolution II</h1>
    <h2>Mission: Take the block</h2>
    <p>An enemy rifle squad holds the courtyard block, ten men behind the windows of the
    tall pale five-storey building on its south-east corner. Your squad, two fireteams with a
    medic, is in the street at the south-west corner.</p>
    <p>Clear the block. The mission ends when no enemy can fight on (dead, down or broken),
    or when none of your men can.</p>
    <ul>
      <li><b>1</b>, <b>2</b>, <b>3</b> pick fireteam A, B or the squad, or click a card</li>
      <li><b>W A S D</b> or the arrows move the camera, <b>Q E</b> turn it, the wheel zooms</li>
      <li><b>Z</b> looks a floor lower into the buildings, <b>shift Z</b> back up</li>
      <li><b>Right click</b> moves your men (double click: fast, alt: sneak)</li>
      <li><b>F</b> suppress, <b>T</b> assault, <b>C</b> clear a room, <b>B</b> breach a wall,
      <b>R</b> roof, <b>G</b> fall back, <b>X</b> smoke, <b>H</b> hold</li>
      <li><b>M</b> turns the sound off and on</li>
    </ul>
    <p class="tip">Fire and manoeuvre: one team suppresses the windows while the other
    moves. Breach a wall rather than walk through the door they are watching.</p>
    <div class="actions"></div>`,
      );
  return new Promise((resolve) => {
    button(el, 'Start mission', true, () => {
      el.remove();
      resolve();
    });
    button(el, 'Watch the AI fight', false, () => {
      location.search = '?watch';
    });
    button(el, 'Co-op (host)', false, () => {
      location.search = '?host';
    });
  });
}

const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

export function showDebrief(d: Debrief): void {
  if (d.score) {
    const rows = d.score.lines
      .map(([what, v]) => `<tr><td>${what}</td><td class="num">${v > 0 ? '+' : ''}${v}</td></tr>`)
      .join('');
    const el = panel(
      'debrief',
      `<h1>${d.outcome === 'won' ? 'Mission accomplished' : 'Mission failed'}</h1>
      <h2>${d.why ?? ''}</h2>
      <p class="grade">Score <b>${d.score.total}</b> · grade <b>${d.score.grade}</b> · ${clock(d.seconds)}</p>
      <table>${rows}
        <tr><td>Your men</td><td>${d.dead} killed, ${d.down} down, ${d.treated} treated</td></tr>
        <tr><td>Enemy</td><td>${d.enemyDead} killed, ${d.enemyDown} down, ${d.enemyBroken} broken</td></tr>
      </table>
      <div class="actions"></div>`,
    );
    button(el, 'Play again', true, () => location.reload());
    button(el, 'Keep looking', false, () => el.remove());
    return;
  }
  const el = panel(
    'debrief',
    `<h1>${d.outcome === 'won' ? 'Block taken' : 'Squad lost'}</h1>
    <table>
      <tr><td>Time</td><td>${clock(d.seconds)}</td></tr>
      <tr><td>Your men</td><td>${d.dead} killed, ${d.down} down, ${d.treated} treated</td></tr>
      <tr><td>Enemy</td><td>${d.enemyDead} killed, ${d.enemyDown} down, ${d.enemyBroken} broken</td></tr>
      <tr><td>Rooms cleared</td><td>${d.roomsCleared} (the enemy building has ${d.roomsHeld})</td></tr>
    </table>
    <div class="actions"></div>`,
  );
  button(el, 'Play again', true, () => location.reload());
  button(el, 'Keep looking', false, () => el.remove());
}
