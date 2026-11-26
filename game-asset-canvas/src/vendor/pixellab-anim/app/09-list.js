/* ===== app/09-list.js · 动作列表/方向/分类标签构建 · 拼接片段：由 build.cjs 按文件名顺序拼入同一 IIFE，不可独立运行 ===== */
  // ---------- 收藏（localStorage 持久化）----------
  var FAV_KEY = "pixellab-anim-favs";
  var favs = (function () {
    try { return JSON.parse(localStorage.getItem(FAV_KEY)) || {}; } catch (e) { return {}; }
  })();
  function saveFavs() { try { localStorage.setItem(FAV_KEY, JSON.stringify(favs)); } catch (e) {} }
  function toggleFav(id) {
    if (favs[id]) delete favs[id]; else favs[id] = 1;
    saveFavs();
  }
  var STAR_SVG = '<svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="M8 1.6l1.9 3.9 4.2.6-3.1 3 .8 4.2L8 11.3 4.2 13.3l.8-4.2-3.1-3 4.2-.6z"/></svg>';

  function availableDirs() {
    var dirs = DIRECTIONS.filter(function (d) { return !!DATA.anims["walk|" + d[0]]; }).map(function (d) { return d[0]; });
    return dirs.length ? dirs : ["south"];
  }

  function buildList() {
    var root = document.getElementById("motion-list");
    root.innerHTML = "";
    var avail = availableDirs();
    var visible = DATA.meta.filter(function (m) {
      if (activeCat === "Favorites") return !!favs[m.value];
      return activeCat === "All" || m.category === activeCat;
    });
    if (activeCat === "Favorites" && !visible.length) {
      var empty = document.createElement("div");
      empty.className = "fav-empty";
      empty.textContent = T().favEmpty;
      root.appendChild(empty);
      return;
    }

    function makeMotionBtn(m) {
      var has = avail.some(function (d) { return DATA.anims[animKey(m.value, d)]; });
      var b = document.createElement("button");
      b.className = "motion-btn" + (state.animId === m.value ? " active" : "");
      b.dataset.testid = "anim-type-" + m.value;
      b.disabled = !has;
      b.innerHTML = '<span class="motion-name">' + escapeHtml(m.label) + '</span>' +
        '<span class="fav-star' + (favs[m.value] ? " on" : "") + '" role="button" tabindex="0" aria-label="' + escapeHtml(T().favAria) + '">' + STAR_SVG + '</span>';
      if (has) b.addEventListener("click", function () {
        loadAnim(m.value, state.dir);
        document.querySelectorAll(".motion-btn.active").forEach(function (el) { el.classList.remove("active"); });
        b.classList.add("active");
      });
      var star = b.querySelector(".fav-star");
      if (star) {
        star.addEventListener("click", function (e) {
          e.stopPropagation();
          e.preventDefault();
          toggleFav(m.value);
          if (activeCat === "Favorites" && !favs[m.value]) { buildList(); return; } // 在收藏页取消：重渲染移除该项
          star.classList.toggle("on", !!favs[m.value]);
        });
        star.addEventListener("keydown", function (e) {
          if (e.key === "Enter" || e.key === " ") { e.preventDefault(); e.stopPropagation(); star.click(); }
        });
      }
      return b;
    }

    CATEGORIES.forEach(function (cat) {
      var catItems = visible.filter(function (m) { return m.category === cat; });
      if (!catItems.length) return;
      var groups = {};
      var loose = [];
      catItems.forEach(function (m) {
        if (m.group) { (groups[m.group] = groups[m.group] || []).push(m); } else { loose.push(m); }
      });
      Object.keys(groups).sort().forEach(function (g) {
        var items = groups[g];
        var isOpen = expanded[g] !== false;
        var wrap = document.createElement("div");
        wrap.className = "group" + (isOpen ? " open" : "");
        var head = document.createElement("button");
        head.className = "group-head";
        head.innerHTML = "<svg class='chev' viewBox='0 0 16 16'><path d='M6 4l4 4-4 4' fill='none' stroke='currentColor' stroke-width='2'/></svg>" +
          escapeHtml(tGroup(g)) + " <span class='count'>" + items.length + "</span>";
        head.addEventListener("click", function () {
          expanded[g] = !(expanded[g] !== false);
          buildList();
        });
        var body = document.createElement("div");
        body.className = "group-body";
        if (isOpen) {
          items.forEach(function (m) { body.appendChild(makeMotionBtn(m)); });
        }
        wrap.appendChild(head); wrap.appendChild(body);
        root.appendChild(wrap);
      });
      if (loose.length) { // 无分组按钮同样包 group-body，获得行间距
        var looseBody = document.createElement("div");
        looseBody.className = "group-body";
        loose.forEach(function (m) { looseBody.appendChild(makeMotionBtn(m)); });
        root.appendChild(looseBody);
      }
    });
  }

  function buildDirs() {
    var root = document.getElementById("dir-group");
    root.innerHTML = "";
    var avail = availableDirs();
    DIRECTIONS.forEach(function (d) {
      var on = avail.indexOf(d[0]) >= 0;
      var b = document.createElement("button");
      b.className = "dir-btn" + (state.dir === d[0] ? " active" : "");
      b.disabled = !on;
      b.textContent = tDir(d[0]);
      if (on) b.addEventListener("click", function () {
        if (state.animId) {
          var ok = loadAnim(state.animId, d[0]);
          if (!ok) return;
        } else state.dir = d[0];
        document.querySelectorAll(".dir-btn.active").forEach(function (el) { el.classList.remove("active"); });
        b.classList.add("active");
      });
      root.appendChild(b);
    });
  }

  function buildTabs() {
    var root = document.getElementById("cat-tabs");
    root.innerHTML = "";
    CAT_TABS.forEach(function (c) {
      var b = document.createElement("button");
      b.className = "tab-btn" + (activeCat === c ? " active" : "");
      b.textContent = tCat(c);
      b.addEventListener("click", function () { activeCat = c; buildTabs(); buildList(); });
      root.appendChild(b);
    });
  }

  function escapeHtml(s) {
    return s.replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

