(() => {
  "use strict";

  const find = (id) => document.getElementById(id);
  const board = find("garden");
  const ctx = board.getContext("2d");
  const playButton = find("play");
  const pauseButton = find("pause");
  const overlay = find("overlay");
  const arrows = [...document.querySelectorAll("[data-dir]")];
  const n = 18;
  const berryCount = 6;
  const cell = board.width / n;
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  const style = getComputedStyle(document.documentElement);
  const palette = Object.fromEntries(
    ["mint", "mint-alt", "green", "leaf", "snake", "berry", "cream", "white", "pink", "ink", "sprout"]
      .map((name) => [name, style.getPropertyValue(`--${name}`).trim()])
  );
  const directions = { up: [0, -1], right: [1, 0], down: [0, 1], left: [-1, 0] };
  const keys = new Map([
    ["arrowup", "up"], ["arrowright", "right"], ["arrowdown", "down"], ["arrowleft", "left"],
    ["w", "up"], ["d", "right"], ["s", "down"], ["a", "left"]
  ]);
  const storageKey = "berry-snake.best";
  let best = 0;
  try {
    const saved = Number(localStorage.getItem(storageKey));
    if (Number.isInteger(saved) && saved >= 0 && saved <= n * n - 3) best = saved;
  } catch { /* 游戏仍可在浏览器禁用存储时运行。 */ }

  let snake, previous, berries, direction, turns, score, burst;
  let state = "ready";
  let frame = 0;
  let lastTime = null;
  let elapsed = 0;
  let swipe = null;
  const same = (a, b) => Boolean(b && a.x === b.x && a.y === b.y);
  const cellIndex = ({ x, y }) => y * n + x;
  const center = (position) => (position + 0.5) * cell;
  const stepTime = () => Math.max(78, 176 - score * 4);

  function updateScore() {
    find("score").textContent = score;
    find("best").textContent = best;
  }

  function reset() {
    snake = [{ x: 6, y: 9 }, { x: 5, y: 9 }, { x: 4, y: 9 }];
    previous = snake;
    // 在开局的行进方向上留一颗，方便上手。
    berries = [{ x: 11, y: 9, spawnedAt: -Infinity }];
    refillBerries();
    direction = directions.right;
    turns = [];
    score = elapsed = 0;
    burst = null;
    updateScore();
  }

  function refillBerries(now = -Infinity) {
    const occupied = new Set([...snake, ...berries].map(cellIndex));
    const free = [];
    for (let i = 0; i < n * n; i++) if (!occupied.has(i)) free.push(i);
    while (berries.length < berryCount && free.length) {
      const [index] = free.splice(Math.floor(Math.random() * free.length), 1);
      berries.push({ x: index % n, y: Math.floor(index / n), spawnedAt: now });
    }
  }

  function setState(next) {
    const active = document.activeElement;
    const playing = next === "playing";
    const paused = next === "paused";
    state = next;
    swipe = null;
    overlay.hidden = playing;
    pauseButton.disabled = !playing && !paused;
    pauseButton.textContent = paused ? "继续" : "暂停";
    arrows.forEach((button) => { button.disabled = !playing; });
    const messages = {
      playing: ["摘莓进行中"],
      paused: ["已暂停", "休息一下", "草莓就在这里等你。", "继续游戏"],
      lost: ["本局结束", "小蛇撞到啦！", `这次摘到了 ${score} 颗草莓。`, "再玩一局"],
      won: ["花园摘满啦", "花园大丰收！", `你摘到了 ${score} 颗草莓。`, "再玩一局"]
    };
    const [status, title, copy, button] = messages[next];
    find("status").textContent = status;
    if (!playing) {
      find("message-title").textContent = title;
      find("message-copy").textContent = copy;
      playButton.textContent = button;
      if (active === board || active === pauseButton || arrows.includes(active)) {
        playButton.focus({ preventScroll: true });
      }
    }
    cancelAnimationFrame(frame);
    lastTime = null;
    if (playing) {
      board.focus({ preventScroll: true });
      frame = requestAnimationFrame(loop);
    }
  }

  function play() {
    if (state === "playing") return;
    if (state !== "paused") reset();
    setState("playing");
  }

  function turn(name) {
    if (state !== "playing" || turns.length >= 2) return;
    const next = directions[name];
    const facing = turns[turns.length - 1] || direction;
    if (next[0] * facing[0] + next[1] * facing[1] === 0) turns.push(next);
  }

  function tick(now) {
    const next = turns.shift() || direction;
    const head = { x: snake[0].x + next[0], y: snake[0].y + next[1] };
    const berryIndex = berries.findIndex((berry) => same(head, berry));
    const eats = berryIndex !== -1;
    // 没有进食时，原尾格会在这一步腾出来。
    const hitsBody = snake.some((part, index) => (eats || index < snake.length - 1) && same(part, head));
    if (head.x < 0 || head.y < 0 || head.x >= n || head.y >= n || hitsBody) {
      setState("lost");
      return;
    }
    direction = next;
    previous = snake;
    snake = [head, ...snake];
    if (!eats) {
      snake.pop();
      return;
    }
    score++;
    burst = { x: center(head.x), y: center(head.y), time: now };
    if (score > best) {
      best = score;
      try { localStorage.setItem(storageKey, String(best)); } catch {}
    }
    updateScore();
    berries.splice(berryIndex, 1);
    refillBerries(now);
    if (snake.length === n * n) setState("won");
  }

  const backdrop = document.createElement("canvas");
  backdrop.width = backdrop.height = board.width;
  const background = backdrop.getContext("2d");
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      background.fillStyle = (x + y) % 2 ? palette["mint-alt"] : palette.mint;
      background.fillRect(x * cell, y * cell, cell, cell);
      if ((x * 7 + y * 11) % 23 !== 0) continue;
      background.strokeStyle = palette.sprout;
      background.lineWidth = 2;
      background.lineCap = "round";
      const cx = center(x), cy = center(y);
      background.beginPath();
      background.moveTo(cx - 6, cy + 4);
      background.quadraticCurveTo(cx - 6, cy - 1, cx - 9, cy - 3);
      background.moveTo(cx - 2, cy + 4);
      background.quadraticCurveTo(cx - 1, cy - 1, cx + 3, cy - 5);
      background.stroke();
    }
  }

  function dot(x, y, radius, color) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawBerry(berry, now) {
    const bounce = !reducedMotion.matches
      ? Math.sin(Math.PI * Math.max(0, 1 - (now - berry.spawnedAt) / 320)) : 0;
    ctx.save();
    ctx.translate(center(berry.x), center(berry.y));
    ctx.scale(1 + bounce * 0.2, 1 + bounce * 0.2);
    ctx.fillStyle = palette.berry;
    ctx.beginPath();
    ctx.moveTo(0, 14);
    ctx.bezierCurveTo(-6, 14, -18, 0, -13, -8);
    ctx.quadraticCurveTo(-10, -14, 0, -9);
    ctx.quadraticCurveTo(10, -14, 13, -8);
    ctx.bezierCurveTo(18, 0, 6, 14, 0, 14);
    ctx.fill();
    ctx.fillStyle = palette.green;
    ctx.beginPath();
    ctx.moveTo(0, -7);
    ctx.quadraticCurveTo(-10, -7, -9, -14);
    ctx.quadraticCurveTo(-3, -15, 0, -10);
    ctx.quadraticCurveTo(2, -17, 10, -16);
    ctx.quadraticCurveTo(9, -8, 0, -7);
    ctx.fill();
    dot(-6, -3, 1.5, palette.cream);
    dot(6, -3, 1.5, palette.cream);
    dot(0, 5, 1.5, palette.cream);
    ctx.restore();
  }

  function draw(progress, now) {
    ctx.drawImage(backdrop, 0, 0);
    for (const berry of berries) drawBerry(berry, now);
    const points = snake.map((part, index) => {
      const old = previous[Math.min(index, previous.length - 1)];
      return [center(old.x + (part.x - old.x) * progress), center(old.y + (part.y - old.y) * progress)];
    });
    ctx.lineWidth = cell * 0.62;
    ctx.lineJoin = ctx.lineCap = "round";
    ctx.strokeStyle = palette.snake;
    ctx.beginPath();
    ctx.moveTo(...points[0]);
    for (let i = 1; i < points.length; i++) ctx.lineTo(...points[i]);
    ctx.stroke();

    ctx.save();
    ctx.translate(...points[0]);
    ctx.rotate(Math.atan2(direction[1], direction[0]));
    dot(0, 0, cell * 0.43, palette.leaf);
    const blink = !reducedMotion.matches && state === "playing" && now % 3100 < 100;
    for (const side of [-1, 1]) {
      dot(4, side * 11, 2.6, palette.pink);
      if (blink) {
        ctx.fillStyle = palette.ink;
        ctx.fillRect(5, side * 6 - 1, 5, 2);
      } else {
        dot(7, side * 6, 3, palette.ink);
        dot(8, side * 6 - 1, 1, palette.white);
      }
    }
    ctx.restore();

    if (burst && !reducedMotion.matches) {
      const age = (now - burst.time) / 320;
      if (age < 1) {
        ctx.save();
        ctx.globalAlpha = 1 - age;
        for (let i = 0; i < 6; i++) {
          const angle = i * Math.PI / 3;
          const distance = 12 + age * 26;
          dot(burst.x + Math.cos(angle) * distance, burst.y + Math.sin(angle) * distance, 3, i % 2 ? palette.berry : palette.cream);
        }
        ctx.restore();
      }
    }
  }

  function loop(now) {
    if (state !== "playing") return;
    if (lastTime !== null) elapsed += Math.min(now - lastTime, 100);
    lastTime = now;
    while (state === "playing" && elapsed >= stepTime()) {
      elapsed -= stepTime();
      tick(now);
    }
    draw(state === "playing" && !reducedMotion.matches ? elapsed / stepTime() : 1, now);
    if (state === "playing") frame = requestAnimationFrame(loop);
  }

  playButton.addEventListener("click", play);
  pauseButton.addEventListener("click", () => state === "playing" ? setState("paused") : play());
  arrows.forEach((button) => {
    button.disabled = true;
    button.addEventListener("click", (event) => {
      turn(button.dataset.dir);
      if (event.detail > 0) board.focus({ preventScroll: true });
    });
  });
  window.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.altKey || event.metaKey) return;
    const key = event.key.toLowerCase();
    if (key === " " && !(event.target instanceof HTMLButtonElement)) {
      event.preventDefault();
      if (!event.repeat) {
        if (state === "playing") setState("paused");
        else play();
      }
    } else if (keys.has(key) && state === "playing") {
      event.preventDefault();
      if (!event.repeat) turn(keys.get(key));
    }
  });
  board.addEventListener("pointerdown", (event) => {
    if (!event.isPrimary || event.button !== 0 || state !== "playing") return;
    swipe = { id: event.pointerId, x: event.clientX, y: event.clientY };
    board.setPointerCapture(event.pointerId);
  });
  board.addEventListener("pointermove", (event) => {
    if (!swipe || swipe.id !== event.pointerId || state !== "playing") return;
    const dx = event.clientX - swipe.x, dy = event.clientY - swipe.y;
    if (Math.max(Math.abs(dx), Math.abs(dy)) < 18) return;
    turn(Math.abs(dx) >= Math.abs(dy) ? (dx > 0 ? "right" : "left") : (dy > 0 ? "down" : "up"));
    swipe.x = event.clientX;
    swipe.y = event.clientY;
  });
  board.addEventListener("lostpointercapture", (event) => {
    if (swipe?.id === event.pointerId) swipe = null;
  });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden && state === "playing") setState("paused");
  });

  reset();
  draw(1, 0);
})();
