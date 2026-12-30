import { firstUnfinished } from './model.js';

// 每个工作区一份播放时间。播放、跳转和拖动共用，只有依赖时间的组件订阅。
export function playbackClock(time) {
  const listeners = new Set();
  return {
    timeline: timelineFollow(),
    getTime: () => time,
    setTime(next) {
      if (time === next) return;
      time = next;
      for (const notify of listeners) notify();
    },
    subscribe(notify) {
      listeners.add(notify);
      return () => listeners.delete(notify);
    },
  };
}

// 视口按半屏分段，向两侧预留滚动空间。拖动中的节点必须保留，避免丢失指针捕获和 dragend。
export function timelineWindow(clips, width, scale, page, pinned) {
  const left = Math.max(0, (page - 1) * width / 2);
  const right = (page + 4) * width / 2;
  const indices = [];
  for (let i = firstUnfinished(clips, left / scale); i < clips.length && clips[i].start * scale < right; i++) {
    indices.push(i);
  }
  if (pinned != null && clips[pinned]) {
    if (!indices.length || pinned < indices[0]) indices.unshift(pinned);
    else if (pinned > indices.at(-1)) indices.push(pinned);
  }
  return { indices, left, right };
}

// scroll 事件可能晚于下一帧播放。记录程序滚动后的实际位置，跟随前也检查一次。
function timelineFollow() {
  let expected = 0;
  let enabled = true;
  function check(view) {
    if (view.scrollLeft !== expected) enabled = false;
    expected = view.scrollLeft;
  }
  return {
    check,
    sync(view) { expected = view.scrollLeft; },
    resume() { enabled = true; },
    follow(view, x) {
      check(view);
      if (!enabled) return;
      followTime(view, x);
      expected = view.scrollLeft;
    },
  };
}

export function followTime(view, x) {
  const { left, width } = view.getBoundingClientRect();
  const position = view.firstElementChild.getBoundingClientRect().left + x - left;
  const margin = Math.min(28, width / 4);
  if (position < margin) view.scrollLeft += position - margin;
  else if (position > width - margin) view.scrollLeft += position - width + margin;
}

export function trackX(view, clientX) {
  const { left, right } = view.getBoundingClientRect();
  return Math.min(right, Math.max(left, clientX)) - view.firstElementChild.getBoundingClientRect().left;
}

// 指针停在边缘时也要逐帧重算轨道坐标。新事件只更新位置，不重启计时。
export function edgeScroller(clock = window) {
  let frame, previous, current;
  function stop() {
    if (frame != null) clock.cancelAnimationFrame(frame);
    frame = current = null;
  }
  function tick(now) {
    const { view, clientX, speed, move, limit } = current;
    const before = view.scrollLeft;
    const elapsed = previous == null ? 16 : Math.min(50, now - previous);
    view.scrollLeft = Math.min(limit, before + speed * elapsed);
    if (view.scrollLeft === before) return stop();
    previous = now;
    move(trackX(view, clientX));
    frame = clock.requestAnimationFrame(tick);
  }
  function drag(view, clientX, move, limit = Infinity) {
    move(trackX(view, clientX));
    const { left, right, width } = view.getBoundingClientRect();
    const edge = Math.min(48, width / 4);
    const distance = Math.min(clientX - left, right - clientX);
    if (distance >= edge || view.scrollWidth <= view.clientWidth) return stop();
    const speed = (clientX < left + edge ? -1 : 1) * Math.max(.15, Math.min(1, 1 - distance / edge));
    current = { view, clientX, speed, move, limit };
    if (frame == null) {
      previous = null;
      frame = clock.requestAnimationFrame(tick);
    }
  }
  return { drag, stop };
}
