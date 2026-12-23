// A clock that keeps going when the tab is out of sight: browsers slow a hidden page's own timers.
setInterval(() => postMessage(0), 50);
