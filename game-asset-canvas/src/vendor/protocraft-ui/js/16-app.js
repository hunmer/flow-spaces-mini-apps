/* ProtoCraft UI 原型绘制工坊 — 由 protocraft_ui.html 拆分。经典 script 共享全局作用域，按编号顺序加载。 */

    /* ======================================================================
       22. 初始示例原型（方便首次进入直观体验 UI 组件与标注）
       ====================================================================== */
    function seedStarterPrototype() {
      const nav = createComponentElement('navbar', 0, 0, 1280, 60);
      nav.text = 'ProtoCraft 控制台';
      nav.subtext = '工作台, 项目列表, 组件库, 团队设置';
      nav.annotation = { index: '#1', text: '全局顶部导航栏', color: '#4F46E5' };

      const search = createComponentElement('searchbar', 64, 108, 320, 40);
      search.text = '搜索项目或原型页面...';

      const cta = createComponentElement('button', 1068, 108, 148, 40);
      cta.text = '+ 新建原型项目';
      cta.annotation = { index: '#2', text: '主操作按钮（点击弹窗）', color: '#EF4444' };

      const card1 = createComponentElement('card', 64, 184, 360, 210);
      card1.text = '移动端电商改版原型';
      card1.subtext = '包含首页信息流、商品详情页与结算流程低保真线框，支持团队实时评审标注。';
      card1.annotation = { index: '#3', text: '项目概要卡片', color: '#10B981' };

      const imgBox = createComponentElement('image', 456, 184, 360, 210);
      imgBox.text = 'Banner 视觉预览区 (16:9)';

      const card2 = createComponentElement('card', 848, 184, 368, 210);
      card2.text = '待办评审清单';
      card2.subtext = '请确认关键交互状态与组件规范。';

      const cb1 = createComponentElement('checkbox', 868, 278, 220, 32);
      cb1.text = '完成登录页交互流程';
      cb1.checked = true;

      const sw1 = createComponentElement('switch', 868, 328, 180, 32);
      sw1.text = '开启设计走查提醒';
      sw1.checked = true;

      const list1 = createComponentElement('listitem', 64, 434, 560, 68);
      list1.text = '林设计师 · 更新了结算页按钮状态';
      list1.subtext = '2 分钟前 · v1.4 原型评审';

      const avatar = createComponentElement('avatar', 664, 440, 56, 56);
      avatar.text = '林';

      const badge = createComponentElement('badge', 740, 455, 96, 28);
      badge.text = '评审通过';
      badge.fill = '#ECFDF5';
      badge.stroke = '#A7F3D0';
      badge.textColor = '#047857';

      state.elements.push(nav, search, cta, card1, imgBox, card2, cb1, sw1, list1, avatar, badge);
    }


    /* ======================================================================
       23. 总渲染入口与初始化启动
       ====================================================================== */
    function renderAll() {
      renderCanvas();
      renderOverlay();
      renderLayersList();
      renderInspector();
      renderPagesList();
      renderPagesStrip();
    }

    function init() {
      renderComponentLibrary();
      bindToolbarEvents();
      bindViewportEvents();
      bindKeyboardEvents();
      bindPagesEvents();
      bindStripEvents();
      bindHostBridgeEvents();

      // 多页面结构初始化（把当前画布归入「页面 1」，state.elements 挂到页面引用）
      initPages();

      // 初始画布保持空白（不再种入示例组件），从左侧组件库或比例预设开始创作
      syncCanvasSizeInputs();
      fitCanvasToScreen();
      pushHistory();
      updateToolUI();
      renderAll();

      // 通知宿主（画布节点 iframe）初始化完成，宿主随即回传已保存工程
      notifyReady();
    }

    // 页面加载完毕后启动应用（脚本置于 body 末尾，若 DOM 已就绪则直接启动）
    if (document.readyState === 'loading') {
      window.addEventListener('DOMContentLoaded', init);
    } else {
      init();
    }

