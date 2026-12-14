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

/** Shows the briefing; resolves when the player starts. */
export function showStart(): Promise<void> {
  const el = panel(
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
