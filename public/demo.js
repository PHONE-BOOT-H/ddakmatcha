/** 자동 시연.
 *
 *  가만히 있는 화면은 "뭘 눌러야 하는지" 못 알려 준다. 그래서 화면이 스스로 한 바퀴 돈다 —
 *  역을 고르고, 시트가 올라오고, 항공편을 고르고, 답이 바뀌고, 열차를 바꾸면 빗금이 줄어든다.
 *  사람이 어디든 건드리면 그 즉시 멈추고 자리를 내준다.
 */
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** 손끝 하나. 자동 시연도, 채팅이 대신 눌러 주는 것도 이걸 쓴다.
 *  진짜 클릭은 부르는 쪽이 한다 — 여기서는 누르는 시늉만 낸다. */
export function tapper() {
  const dot = Object.assign(document.createElement("div"), { className: "tapdot" });
  document.body.appendChild(dot);
  let live = true;

  async function tap(node, hold = 340) {
    if (!live || !node) return false;
    const r = node.getBoundingClientRect();
    if (!r.width) return false;
    // left/top 을 옮기면 fixed 요소라도 매 프레임 레이아웃이 다시 잡힌다. transform 으로만 움직인다.
    dot.style.setProperty("--x", `${r.left + r.width / 2}px`);
    dot.style.setProperty("--y", `${r.top + r.height / 2}px`);
    dot.classList.add("on");
    await sleep(420);
    if (!live) return false;
    dot.classList.add("press");
    node.classList.add("lit");
    await sleep(200);
    dot.classList.remove("press");
    await sleep(hold);
    node.classList.remove("lit");
    return live;
  }

  return {
    tap,
    alive: () => live,
    hide: () => dot.classList.remove("on"),
    end: () => {
      live = false;
      dot.remove();
      document.querySelectorAll(".lit").forEach((n) => n.classList.remove("lit"));
    },
  };
}

export function startDemo({ steps, onStop, onReplay }) {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return () => {};
  if (!matchMedia("(min-width: 940px)").matches) return () => {};

  let alive = true;
  const hand = tapper();

  const pill = document.createElement("div");
  pill.className = "demo-pill";
  pill.innerHTML = `<span class="live"></span>이렇게 씁니다<button type="button">건너뛰기</button>`;
  document.querySelector(".device")?.appendChild(pill);

  /** 다 돌았으면 자리를 내준다. 계속 도는 화면은 "미리 만든 영상"으로 읽힌다. */
  const finish = () => {
    if (!alive) return;
    alive = false;
    hand.end();
    pill.classList.add("done");
    pill.innerHTML = `직접 해보세요<button type="button" data-replay>다시</button>`;
    pill.querySelector("[data-replay]").addEventListener("click", () => {
      pill.remove();
      onReplay?.();
    });
    onStop?.();
  };

  /** 사람이 건드리면 그 즉시 흔적 없이 사라진다. */
  const stop = () => {
    if (!alive) { pill.remove(); return; }
    alive = false;
    hand.end();
    pill.remove();
    onStop?.();
  };

  pill.querySelector("button").addEventListener("click", stop);
  for (const ev of ["pointerdown", "wheel", "keydown"]) {
    addEventListener(ev, (e) => { if (!pill.contains(e.target)) stop(); }, { once: true, capture: true });
  }

  const ctx = {
    alive: () => alive && hand.alive(),
    tap: (n, h) => (alive ? hand.tap(n, h) : Promise.resolve(false)),
    sleep,
    hide: hand.hide,
  };

  (async () => {
    await sleep(1400);
    for (const step of steps) {
      if (!alive) return;
      await step(ctx);
    }
    finish();   // 한 바퀴면 충분하다
  })().catch(() => {});

  return stop;
}
