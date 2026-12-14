// News lines under the objectives bar: what just happened, in words, fading after a few
// seconds. The mission and the badges both speak here.
let feed: HTMLDivElement | null = null;
const MAX_LINES = 5;

export function say(text: string, tone: '' | 'good' | 'bad' = ''): void {
  if (!feed) {
    feed = document.createElement('div');
    feed.id = 'news';
    document.body.appendChild(feed);
  }
  const line = document.createElement('div');
  line.className = `item ${tone}`;
  line.textContent = text;
  feed.prepend(line);
  while (feed.childElementCount > MAX_LINES) feed.lastElementChild?.remove();
  setTimeout(() => line.classList.add('old'), 7000);
  setTimeout(() => line.remove(), 9000);
}
