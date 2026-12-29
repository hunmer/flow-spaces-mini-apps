// 仅在时间变化时跟随，暂停后可以自由滚动和缩放时间线。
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
