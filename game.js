(() => {
  "use strict";

  const find = (id) => document.getElementById(id);
  const board = find("garden");
  const ctx = board.getContext("2d");
  const playButton = find("play");
  const matchStatus = find("match-status");
  const rows = 18;
  const cell = board.height / rows;
  const columns = board.width / cell;
  const maxLives = 3;
  const respawnDelay = 650;
  const strawberry = { name: "草莓", icon: "🍓", count: 6, points: 1, color: "#d84b68" };
  const foodTypes = [
    strawberry,
    { name: "蓝莓", icon: "🫐", count: 4, points: 2, color: "#5275bf" },
    { name: "橘子", icon: "🍊", count: 2, points: 3, color: "#d67318" },
    { name: "菠萝", icon: "🍍", count: 1, points: 5, color: "#a46d10" }
  ];
  const foodLimit = foodTypes.reduce((sum, type) => sum + type.count, 0);
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  const style = getComputedStyle(document.documentElement);
  const palette = Object.fromEntries(
    ["mint", "mint-alt", "green", "leaf", "snake", "berry", "cream", "white", "pink", "ink",
      "sprout", "right-body", "right-head"].map((name) => [name, style.getPropertyValue(`--${name}`).trim()])
  );
  const directions = { up: [0, -1], right: [1, 0], down: [0, 1], left: [-1, 0] };
  const center = (position) => (position + 0.5) * cell;
  const cellIndex = ({ x, y }) => y * columns + x;
  const inBounds = ({ x, y }) => x >= 0 && y >= 0 && x < columns && y < rows;
  const offset = ({ x, y }, [dx, dy], distance = 1) => ({ x: x + dx * distance, y: y + dy * distance });
  let state = "ready";
  let frame = 0;
  let lastTime = null;
  let gameTime = 0;
  let elapsed = 0;
  let eaten = 0;
  let foods, bursts;
  const swipes = new Map();

  const backdrop = document.createElement("canvas");
  backdrop.width = board.width;
  backdrop.height = board.height;
  const background = backdrop.getContext("2d");
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < columns; x++) {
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

  function createPlayer(side, name, startX, storageKey, body, headColor) {
    const panel = find(side + "-player");
    const player = {
      name, startX, storageKey, body, headColor, best: 0,
      scoreText: panel.querySelector("[data-score]"),
      bestText: panel.querySelector("[data-best]"),
      livesText: panel.querySelector("[data-lives]"),
      hearts: panel.querySelector("[data-hearts]"),
      status: panel.querySelector("[data-player-status]"),
      buttons: [...find(side + "-pad").querySelectorAll("[data-dir]")]
    };
    try {
      const saved = Number(localStorage.getItem(storageKey));
      if (Number.isSafeInteger(saved) && saved >= 0) player.best = saved;
    } catch { /* 浏览器禁用存储时仍可游玩。 */ }
    player.buttons.forEach((button) => button.addEventListener("click", () => turn(player, button.dataset.dir)));
    return player;
  }

  const left = createPlayer("left", "绿莓队", 5, "berry-snake.best", palette.snake, palette.leaf);
  const right = createPlayer("right", "粉莓队", columns - 1 - left.startX, "berry-snake.best.right", palette["right-body"], palette["right-head"]);
  const players = [left, right];
  const keys = new Map([
    ["w", [left, "up"]], ["a", [left, "left"]], ["s", [left, "down"]], ["d", [left, "right"]],
    ["arrowup", [right, "up"]], ["arrowleft", [right, "left"]],
    ["arrowdown", [right, "down"]], ["arrowright", [right, "right"]]
  ]);
  const stepTime = () => Math.max(78, 176 - eaten * 4);

  function updateScore(player) {
    player.scoreText.textContent = player.score;
    player.bestText.textContent = player.best;
  }

  function updateLives(player) {
    player.livesText.textContent = `${player.lives}/${maxLives}`;
    player.hearts.textContent = "♥".repeat(player.lives) + "♡".repeat(maxLives - player.lives);
  }

  function spawn(player, head, direction) {
    player.snake = [0, -1, -2].map((distance) => offset(head, direction, distance));
    player.previous = player.snake;
    player.direction = direction;
    player.turns = [];
    player.alive = true;
  }

  function resetMatch() {
    gameTime = elapsed = eaten = 0;
    bursts = [];
    // 开局对称，两条蛇前方各有一颗可以直接吃到的草莓。
    const opening = [[left.startX, 9], [left.startX - 1, 5], [left.startX + 3, 11]];
    foods = [...opening, ...opening.map(([x, y]) => [columns - 1 - x, y])]
      .map(([x, y]) => ({ x, y, type: strawberry, spawnedAt: -Infinity }));
    for (const player of players) {
      spawn(player, { x: player.startX, y: 13 }, directions.up);
      player.score = 0;
      player.lives = maxLives;
      updateScore(player);
      updateLives(player);
    }
    refillFood(-Infinity);
    draw(1);
  }

  function refillFood(spawnedAt = gameTime) {
    if (foods.length >= foodLimit) return;
    const occupied = new Set(foods.map(cellIndex));
    for (const player of players) {
      if (player.alive) player.snake.forEach((part) => occupied.add(cellIndex(part)));
    }
    const free = [];
    for (let i = 0; i < columns * rows; i++) if (!occupied.has(i)) free.push(i);
    const counts = new Map();
    for (const { type } of foods) counts.set(type, (counts.get(type) ?? 0) + 1);
    for (const type of foodTypes) {
      for (let count = counts.get(type) ?? 0; count < type.count && free.length; count++) {
        const [index] = free.splice(Math.floor(Math.random() * free.length), 1);
        foods.push({ x: index % columns, y: Math.floor(index / columns), type, spawnedAt });
      }
    }
  }

  function tryRespawn(player) {
    const occupied = new Set();
    const danger = new Set();
    for (const other of players) {
      if (!other.alive) continue;
      other.snake.forEach((part) => occupied.add(cellIndex(part)));
      for (const direction of Object.values(directions)) {
        const next = offset(other.snake[0], direction);
        if (inBounds(next)) danger.add(cellIndex(next));
      }
    }
    const food = new Set(foods.map(cellIndex));
    const clear = (part) => inBounds(part) && !occupied.has(cellIndex(part)) && !danger.has(cellIndex(part));
    let nearest;
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < columns; x++) {
        const distance = Math.abs(x - player.startX) + Math.abs(y - 13);
        if (nearest && nearest.distance <= distance) continue;
        const head = { x, y };
        const direction = Object.values(directions).find((candidate) =>
          clear(offset(head, candidate)) && [0, -1, -2].every((step) => {
            const part = offset(head, candidate, step);
            return clear(part) && !food.has(cellIndex(part));
          })
        );
        if (direction) nearest = { head, direction, distance };
      }
    }
    if (!nearest) return false;
    spawn(player, nearest.head, nearest.direction);
    return true;
  }

  function turn(player, name) {
    if (state !== "playing" || !player.alive || player.turns.length >= 2) return;
    const next = directions[name];
    const facing = player.turns.at(-1) || player.direction;
    if (next[0] * facing[0] + next[1] * facing[1] === 0) player.turns.push(next);
  }

  function tick() {
    // 先算出两条蛇的下一步，再一起处理碰撞和得分。
    const moves = players.filter((player) => player.alive).map((player) => {
      const direction = player.turns.shift() || player.direction;
      const head = offset(player.snake[0], direction);
      const food = foods.find((fruit) => fruit.x === head.x && fruit.y === head.y);
      return { player, direction, head, food };
    });

    // 这一步不进食的蛇会腾出尾格；蛇头当前所在格依然算蛇身。
    const occupied = new Set();
    for (const { player, food } of moves) {
      const length = player.snake.length - (food ? 0 : 1);
      for (let i = 0; i < length; i++) occupied.add(cellIndex(player.snake[i]));
    }
    const sameTarget = moves.length === 2
      && moves[0].head.x === moves[1].head.x && moves[0].head.y === moves[1].head.y;
    let changed = false;
    for (const { player, direction, head, food } of moves) {
      if (!inBounds(head) || sameTarget || occupied.has(cellIndex(head))) {
        player.alive = false;
        player.lives--;
        player.respawnAt = gameTime + respawnDelay;
        updateLives(player);
        changed = true;
        continue;
      }
      player.direction = direction;
      player.previous = player.snake;
      player.snake = [head, ...player.snake];
      if (!food) {
        player.snake.pop();
        continue;
      }
      foods.splice(foods.indexOf(food), 1);
      bursts.push({ x: center(head.x), y: center(head.y), time: gameTime, color: food.type.color });
      player.score += food.type.points;
      eaten++;
      if (player.score > player.best) {
        player.best = player.score;
        try { localStorage.setItem(player.storageKey, String(player.best)); } catch {}
      }
      updateScore(player);
    }
    if (players.every((player) => player.lives === 0)) {
      setState("finished");
      return;
    }
    for (const player of players) {
      if (!player.alive && player.lives > 0 && gameTime >= player.respawnAt && tryRespawn(player)) {
        changed = true;
      }
    }
    refillFood();
    if (changed) refreshStatus();
  }

  function dot(x, y, radius, color) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawFood(food, now) {
    const bounce = !reducedMotion.matches
      ? Math.sin(Math.PI * Math.max(0, 1 - (now - food.spawnedAt) / 320)) : 0;
    ctx.save();
    ctx.translate(center(food.x), center(food.y));
    ctx.scale(1 + bounce * 0.2, 1 + bounce * 0.2);
    if (food.type !== strawberry) {
      ctx.font = '27px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif';
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(food.type.icon, 0, 1);
      ctx.restore();
      return;
    }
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

  function drawSnake(player, progress) {
    const { snake, previous, direction, body, headColor } = player;
    const points = snake.map((part, index) => {
      const old = previous[Math.min(index, previous.length - 1)];
      return [center(old.x + (part.x - old.x) * progress), center(old.y + (part.y - old.y) * progress)];
    });
    ctx.lineWidth = cell * 0.62;
    ctx.lineJoin = ctx.lineCap = "round";
    ctx.strokeStyle = body;
    ctx.beginPath();
    ctx.moveTo(...points[0]);
    for (let i = 1; i < points.length; i++) ctx.lineTo(...points[i]);
    ctx.stroke();

    ctx.save();
    ctx.translate(...points[0]);
    ctx.rotate(Math.atan2(direction[1], direction[0]));
    dot(0, 0, cell * 0.43, headColor);
    const blink = !reducedMotion.matches && state === "playing" && gameTime % 3100 < 100;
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
  }

  function draw(progress) {
    ctx.drawImage(backdrop, 0, 0);
    for (const food of foods) drawFood(food, gameTime);
    for (const player of players) {
      if (player.alive) drawSnake(player, progress);
    }
    bursts = bursts.filter((burst) => gameTime - burst.time < 320);
    if (reducedMotion.matches) return;
    for (const burst of bursts) {
      const age = (gameTime - burst.time) / 320;
      ctx.save();
      ctx.globalAlpha = 1 - age;
      for (let i = 0; i < 6; i++) {
        const angle = i * Math.PI / 3;
        const distance = 12 + age * 26;
        dot(burst.x + Math.cos(angle) * distance, burst.y + Math.sin(angle) * distance, 3, i % 2 ? burst.color : palette.cream);
      }
      ctx.restore();
    }
  }

  function refreshStatus() {
    let message = "双人同屏 · 等待开始";
    if (state === "playing") {
      const alive = players.filter((player) => player.alive);
      message = alive.length === 2 ? "比赛进行中"
        : alive.length === 1 ? alive[0].name + "继续摘莓" : "等待小蛇重生";
    } else if (state === "paused") {
      message = "比赛已暂停";
    } else if (state === "finished") {
      message = left.score === right.score ? "平局！" : (left.score > right.score ? left : right).name + "获胜！";
    }
    matchStatus.textContent = message;
    for (const player of players) {
      player.status.textContent = player.lives === 0 ? "生命耗尽" : !player.alive ? "等待重生" : {
        ready: "准备就绪", playing: "摘莓中", paused: "已暂停", finished: "比赛结束"
      }[state];
      player.buttons.forEach((button) => { button.disabled = state !== "playing" || !player.alive; });
    }
  }

  function setState(next) {
    state = next;
    cancelAnimationFrame(frame);
    lastTime = null;
    swipes.clear();
    refreshStatus();
    playButton.textContent = { ready: "开始比赛", playing: "暂停", paused: "继续比赛", finished: "再比一局" }[next];
    find("overlay").hidden = next === "playing";
    if (next === "playing") {
      frame = requestAnimationFrame(loop);
    } else {
      find("message-title").textContent = next === "paused" ? "休息一下"
        : next === "finished" ? matchStatus.textContent : "准备摘莓";
      find("message-copy").textContent = next === "finished" ? `绿莓队 ${left.score} 分 · 粉莓队 ${right.score} 分`
        : next === "paused" ? "水果就在这里等你。" : "避开围栏和两条蛇的身体。";
    }
  }

  function toggleMatch() {
    if (state === "playing") {
      setState("paused");
      return;
    }
    if (state !== "paused") resetMatch();
    setState("playing");
  }

  function loop(now) {
    const delta = lastTime === null ? 0 : Math.min(now - lastTime, 100);
    lastTime = now;
    gameTime += delta;
    elapsed += delta;
    while (state === "playing" && elapsed >= stepTime()) {
      elapsed -= stepTime();
      tick();
    }
    draw(state === "playing" && !reducedMotion.matches ? elapsed / stepTime() : 1);
    if (state === "playing") frame = requestAnimationFrame(loop);
  }

  playButton.addEventListener("click", toggleMatch);
  window.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.altKey || event.metaKey) return;
    const key = event.key.toLowerCase();
    if (key === " " && !(event.target instanceof HTMLButtonElement)) {
      event.preventDefault();
      if (!event.repeat) toggleMatch();
      return;
    }
    if (state === "playing" && keys.has(key)) {
      event.preventDefault();
      if (!event.repeat) turn(...keys.get(key));
    }
  });
  board.addEventListener("pointerdown", (event) => {
    if (event.button !== 0 || state !== "playing") return;
    const { left: edge, width } = board.getBoundingClientRect();
    const player = event.clientX < edge + width / 2 ? left : right;
    if (!player.alive) return;
    swipes.set(event.pointerId, { player, x: event.clientX, y: event.clientY });
    board.setPointerCapture(event.pointerId);
  });
  board.addEventListener("pointermove", (event) => {
    const swipe = swipes.get(event.pointerId);
    if (!swipe) return;
    const dx = event.clientX - swipe.x, dy = event.clientY - swipe.y;
    if (Math.max(Math.abs(dx), Math.abs(dy)) < 18) return;
    turn(swipe.player, Math.abs(dx) >= Math.abs(dy) ? (dx > 0 ? "right" : "left") : (dy > 0 ? "down" : "up"));
    swipe.x = event.clientX;
    swipe.y = event.clientY;
  });
  board.addEventListener("lostpointercapture", (event) => swipes.delete(event.pointerId));
  document.addEventListener("visibilitychange", () => {
    if (document.hidden && state === "playing") setState("paused");
  });

  const legend = find("food-legend");
  for (const { icon, name, count, points } of foodTypes) {
    const item = document.createElement("li");
    const label = document.createElement("span");
    label.textContent = `${icon} ${name}`;
    const amount = document.createElement("span");
    amount.textContent = `最多 ${count} 个`;
    const value = document.createElement("strong");
    value.textContent = `+${points} 分`;
    item.append(label, amount, value);
    legend.append(item);
  }
  resetMatch();
  setState("ready");
})();
