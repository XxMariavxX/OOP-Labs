const LAYOUT = {
  maxCols: 5,
  maxLines: 5,
  partPad: 6,
  titleAbove: 22,
  titleRow: 24,
  stack: 12,
  gapX: 120,
  dummyW: 90,
  anchorGap: 46,
  rowGap: 130,
  topPad: 30,
  bottomPad: 60,
  labelCol: 150,
  margin: 32,
  loopDepth: 26,
  libMinW: 340,
  boxMinW: 220,
  boxBaseW: 320,
  lineBase: 15,
  lineMin: 13,
  maxCanvas: 30000,
};

const LABEL_FRACTIONS = [0.5, 0.35, 0.65, 0.2, 0.8, 0.12, 0.88, 0.05, 0.95];
const LABEL_TEXT = "#include";
const LABEL_PAD_X = 6;
const LABEL_H = 18;
const FONT_TITLE = "700 14px system-ui, sans-serif";
const FONT_BODY = "400 12px Consolas, monospace";
const FONT_LABEL = "600 12px system-ui, sans-serif";
const FONT_MORE = "700 12px system-ui, sans-serif";
const FONT_TOOLTIP = "400 12px Consolas, monospace";
const FONT_TOOLTIP_TITLE = "700 13px system-ui, sans-serif";
const EMPTY_PART_TEXT = "(немає #include)";

const RANK = { module: 0, rc: 0, library: 1, external: 2 };

export class Viewer {
  constructor() {
    this.canvas = document.getElementById("myCanvas");
    this.ctx = this.canvas ? this.canvas.getContext("2d") : null;
    this.nodePositions = new Map();
    this.geoOf = new Map();
    this.edges = [];
    this.labels = [];
    this.dependents = new Map();
    this.rowBands = [];
    this.hoveredNodeId = null;
    this.pointerClient = null;
    this.pointerPos = { x: 0, y: 0 };
    this.scale = 1;
    this.logicalW = 0;
    this.logicalH = 0;
    this.frame = null;
    this.lastNodes = [];
    this.theme = this.loadTheme();

    if (this.canvas) {
      this.canvas.addEventListener("mousemove", (e) => this.handleMouseMove(e));
      this.canvas.addEventListener("mouseleave", () => this.handleMouseLeave());
      const wrapper = this.canvas.parentElement;
      if (wrapper) wrapper.addEventListener("scroll", () => this.refreshHover());
      window.addEventListener("resize", () => this.handleResize());
    }
  }

  loadTheme() {
    const target = this.canvas || document.documentElement;
    const styles = getComputedStyle(target);
    const getVar = (name, fallback) =>
      styles.getPropertyValue(name).trim() || fallback;

    return {
      textLight: getVar("--text-light", "#C0B2B2"),
      textMuted: getVar("--text-muted", "#A5878F"),
      textHighlight: getVar("--text-highlight", "#C0B2B2"),

      cppBg: getVar("--node-cpp-bg", "#4B2A53"),
      cppBgHover: getVar("--node-cpp-bg-hover", "#6E4468"),
      cppBorder: getVar("--node-cpp-border", "#896378"),

      hBg: getVar("--node-h-bg", "#6E4468"),
      hBgHover: getVar("--node-h-bg-hover", "#896378"),
      hBorder: getVar("--node-h-border", "#A5878F"),

      rcBg: getVar("--node-rc-bg", "#5E3A6B"),
      rcBgHover: getVar("--node-rc-bg-hover", "#6E4468"),
      rcBorder: getVar("--node-rc-border", "#C0B2B2"),

      stdBg: getVar("--node-std-bg", "#271637"),
      stdBorder: getVar("--node-std-border", "#A5878F"),

      extBg: getVar("--node-ext-bg", "#271637"),
      extBorder: getVar("--node-ext-border", "#896378"),

      edgeColor: getVar("--edge-color", "rgba(165, 135, 143, 0.38)"),
      edgeArrow: getVar("--edge-arrow", "rgba(165, 135, 143, 0.5)"),
      edgeArrowDimmed: getVar("--edge-arrow-dimmed", "rgba(165, 135, 143, 0.1)"),
      edgeHighlight: getVar("--edge-highlight", "#C0B2B2"),
      edgeLabelBg: getVar("--edge-label-bg", "#271637"),
      edgeLabelBorder: getVar("--edge-label-border", "#A5878F"),
    };
  }

  reset() {
    this.nodePositions.clear();
    this.geoOf = new Map();
    this.edges = [];
    this.labels = [];
    this.dependents = new Map();
    this.rowBands = [];
    this.hoveredNodeId = null;
    this.pointerClient = null;
    this.lastNodes = [];
    if (this.canvas) {
      this.canvas.width = 0;
      this.canvas.height = 0;
      this.canvas.style.cursor = "default";
    }
  }

  render(fileNodes) {
    if (!this.canvas || !this.ctx || !fileNodes || fileNodes.length === 0) return;
    this.theme = this.loadTheme();
    this.lastNodes = fileNodes;
    this.hoveredNodeId = null;
    this.layout(fileNodes);
    this.drawScene();
    this.centerScroll();
  }

  handleResize() {
    if (!this.canvas || !this.ctx || this.lastNodes.length === 0) return;
    this.hoveredNodeId = null;
    this.canvas.style.cursor = "default";
    this.layout(this.lastNodes);
    this.drawScene();
    this.refreshHover();
  }

  centerScroll() {
    const wrapper = this.canvas.parentElement;
    if (!wrapper) return;
    wrapper.scrollTop = 0;
    const overflow = this.canvas.width - wrapper.clientWidth;
    wrapper.scrollLeft = overflow > LAYOUT.labelCol * 2 ? overflow / 2 : 0;
  }

  handleMouseMove(e) {
    this.pointerClient = { x: e.clientX, y: e.clientY };
    this.refreshHover();
  }

  handleMouseLeave() {
    this.pointerClient = null;
    if (this.hoveredNodeId !== null) {
      this.hoveredNodeId = null;
      this.canvas.style.cursor = "default";
      this.scheduleDraw();
    }
  }

  refreshHover() {
    if (!this.canvas || !this.pointerClient || this.nodePositions.size === 0) return;
    const rect = this.canvas.getBoundingClientRect();
    this.pointerPos = {
      x: (this.pointerClient.x - rect.left) / this.scale,
      y: (this.pointerClient.y - rect.top) / this.scale,
    };
    const foundId = this.findNodeAt(this.pointerPos.x, this.pointerPos.y);
    if (foundId !== this.hoveredNodeId) {
      this.hoveredNodeId = foundId;
      this.canvas.style.cursor = foundId ? "pointer" : "default";
    }
    this.scheduleDraw();
  }

  scheduleDraw() {
    if (this.frame !== null) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = null;
      this.drawScene();
    });
  }

  findNodeAt(x, y) {
    for (const [id, pos] of this.nodePositions) {
      const b = pos.bounds;
      if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) return id;
    }
    return null;
  }

  layout(fileNodes) {
    const wrapper = this.canvas.parentElement;
    const fullW = wrapper ? wrapper.offsetWidth : 800;
    const fullH = wrapper ? wrapper.offsetHeight : 500;
    const metrics = this.createMetrics(fullW);
    const { bands, items, edges } = this.buildStructure(fileNodes, metrics);
    bands.forEach((band) => this.bandExtent(band));

    const labelCol = bands.length > 1 ? LAYOUT.labelCol : 0;
    const half = Math.max(...bands.map((band) => band.half));
    const contentW = labelCol + half * 2 + LAYOUT.margin * 2;
    const contentH =
      LAYOUT.topPad +
      bands.reduce((sum, band) => sum + band.height, 0) +
      LAYOUT.rowGap * (bands.length - 1) +
      LAYOUT.bottomPad;

    const scale = Math.min(1, LAYOUT.maxCanvas / contentW, LAYOUT.maxCanvas / contentH);
    const pW = contentW * scale;
    const pH = contentH * scale;
    const sb = this.scrollbarWidth(wrapper);
    const vBar = pH > fullH - (pW > fullW ? sb : 0);
    const availW = fullW - (vBar ? sb : 0);
    const canvasPW = Math.max(pW, availW);
    const hBar = canvasPW > availW;
    const canvasPH = Math.max(pH, fullH - (hBar ? sb : 0));

    this.scale = scale;
    this.logicalW = canvasPW / scale;
    this.logicalH = canvasPH / scale;
    this.canvas.width = Math.round(canvasPW);
    this.canvas.height = Math.round(canvasPH);

    this.placeBands(bands, labelCol);
    this.edges = this.routeEdges(edges, items);
    this.placeLabels();
  }

  scrollbarWidth(wrapper) {
    if (!wrapper) return 0;
    const probe = document.createElement("div");
    probe.className = wrapper.className;
    probe.style.cssText =
      "position:absolute;left:0;top:0;width:60px;height:60px;overflow-y:scroll;visibility:hidden;pointer-events:none";
    wrapper.appendChild(probe);
    const width = probe.offsetWidth - probe.clientWidth;
    probe.remove();
    return width;
  }

  createMetrics(viewW) {
    const scale = Math.min(1, Math.max(0.6, viewW / 1000));
    return {
      boxW: Math.max(LAYOUT.boxMinW, Math.round(LAYOUT.boxBaseW * scale)),
      lineH: Math.max(LAYOUT.lineMin, Math.round(LAYOUT.lineBase * scale)),
    };
  }

  partRows(count) {
    if (count === 0) return 1;
    return Math.min(count, LAYOUT.maxLines) + (count > LAYOUT.maxLines ? 1 : 0);
  }

  countArrows(fileNodes) {
    const incoming = new Map(fileNodes.map((n) => [n.id, n.includes.length]));
    const outgoing = new Map();
    for (const node of fileNodes) {
      for (const id of node.includes) outgoing.set(id, (outgoing.get(id) || 0) + 1);
    }
    return new Map(
      fileNodes.map((n) => [n.id, Math.max(incoming.get(n.id), outgoing.get(n.id) || 0)])
    );
  }

  measureNode(node, metrics, arrows) {
    const { lineH } = metrics;
    const spread = Math.ceil(((arrows - 1) * LAYOUT.anchorGap) / 0.84);
    const boxW = Math.max(metrics.boxW, spread);
    if (node.kind === "library") {
      const rectH = LAYOUT.titleRow + this.partRows(node.headers.length) * lineH + LAYOUT.partPad * 2;
      return this.geometry({ rectW: Math.max(boxW, LAYOUT.libMinW), rectH, titleAbove: 0, stack: LAYOUT.stack, lineH });
    }
    if (node.kind === "external") {
      const rectH = LAYOUT.titleRow + LAYOUT.partPad * 2;
      return this.geometry({ rectW: boxW, rectH, titleAbove: 0, stack: 0, lineH });
    }
    const partHeights = node.parts.map(
      (part) => this.partRows(part.lines.length) * lineH + LAYOUT.partPad * 2
    );
    return this.geometry({
      rectW: boxW,
      rectH: partHeights.reduce((sum, h) => sum + h, 0),
      titleAbove: LAYOUT.titleAbove,
      stack: 0,
      lineH,
      partHeights,
    });
  }

  geometry({ rectW, rectH, titleAbove, stack, lineH, partHeights = [rectH] }) {
    return {
      rectW,
      rectH,
      titleAbove,
      stack,
      lineH,
      partHeights,
      outerW: rectW + stack,
      outerH: titleAbove + rectH + stack,
    };
  }

  buildRows(fileNodes) {
    const byLevel = new Map();
    for (const node of fileNodes) {
      const level = node.level ?? 0;
      if (!byLevel.has(level)) byLevel.set(level, []);
      byLevel.get(level).push(node);
    }

    const levels = [...byLevel.keys()].sort((a, b) => b - a);
    const rows = [];
    for (const level of levels) {
      const sorted = byLevel
        .get(level)
        .sort((a, b) => (RANK[a.kind] ?? 0) - (RANK[b.kind] ?? 0) || a.name.localeCompare(b.name));
      for (let i = 0; i < sorted.length; i += LAYOUT.maxCols) {
        rows.push({ level, nodes: sorted.slice(i, i + LAYOUT.maxCols) });
      }
    }
    return rows;
  }

  buildStructure(fileNodes, metrics) {
    const arrows = this.countArrows(fileNodes);
    this.geoOf = new Map(
      fileNodes.map((n) => [n.id, this.measureNode(n, metrics, arrows.get(n.id))])
    );
    const items = new Map();
    const bands = this.buildRows(fileNodes).map((row, index) => ({
      index,
      items: row.nodes.map((node) => {
        const item = {
          id: node.id,
          kind: "node",
          node,
          band: index,
          width: this.geoOf.get(node.id).outerW,
          x: 0,
          cx: 0,
        };
        items.set(item.id, item);
        return item;
      }),
    }));

    const bandOf = new Map();
    for (const band of bands) {
      for (const item of band.items) bandOf.set(item.id, band.index);
    }

    const edges = [];
    for (const node of fileNodes) {
      for (const childId of node.includes) {
        if (childId === node.id || !bandOf.has(childId)) continue;
        edges.push(this.makeEdge(node.id, childId, bandOf, bands, items, edges.length));
      }
    }

    this.orderBands(bands, this.upperNeighbors(edges, items));
    return { bands, items, edges };
  }

  makeEdge(parentId, childId, bandOf, bands, items, index) {
    const bp = bandOf.get(parentId);
    const bc = bandOf.get(childId);
    const step = Math.sign(bp - bc);
    const stops = [childId];
    for (let k = bc + step; step !== 0 && k !== bp; k += step) {
      const id = `dummy:${index}:${k}`;
      const item = { id, kind: "dummy", band: k, width: LAYOUT.dummyW, x: 0, cx: 0 };
      items.set(id, item);
      bands[k].items.push(item);
      stops.push(id);
    }
    stops.push(parentId);
    const mode = step === 0 ? "loop" : step < 0 ? "normal" : "reversed";
    return { index, parentId, childId, stops, mode };
  }

  upperNeighbors(edges, items) {
    const upAdj = new Map();
    for (const edge of edges) {
      for (let i = 0; i < edge.stops.length - 1; i += 1) {
        const a = items.get(edge.stops[i]);
        const b = items.get(edge.stops[i + 1]);
        if (Math.abs(a.band - b.band) !== 1) continue;
        const upper = a.band < b.band ? a : b;
        const lower = upper === a ? b : a;
        if (!upAdj.has(lower.id)) upAdj.set(lower.id, []);
        upAdj.get(lower.id).push(upper.id);
      }
    }
    return upAdj;
  }

  orderBands(bands, upAdj) {
    bands.forEach((band) => band.items.forEach((item, i) => {
      item.order = i;
    }));
    for (let k = 1; k < bands.length; k += 1) {
      const prevPos = new Map(bands[k - 1].items.map((item, i) => [item.id, i]));
      const band = bands[k];
      band.items.forEach((item) => {
        item.weight = this.barycenter(item, upAdj, prevPos);
      });
      band.items.sort((a, b) => a.weight - b.weight || a.order - b.order);
    }
  }

  barycenter(item, upAdj, prevPos) {
    const positions = (upAdj.get(item.id) || [])
      .filter((id) => prevPos.has(id))
      .map((id) => prevPos.get(id));
    if (positions.length === 0) return 1e9 + item.order;
    return positions.reduce((sum, p) => sum + p, 0) / positions.length;
  }

  bandExtent(band) {
    const { items } = band;
    const first = items.findIndex((item) => item.kind === "node");
    let last = items.length - 1;
    while (last > first && items[last].kind !== "node") last -= 1;

    const gap = LAYOUT.gapX;
    const leftW = items.slice(0, first).reduce((sum, item) => sum + item.width + gap, 0);
    const rightW = items.slice(last + 1).reduce((sum, item) => sum + item.width + gap, 0);
    const blockW =
      items.slice(first, last + 1).reduce((sum, item) => sum + item.width, 0) + gap * (last - first);
    const nodeHeights = items
      .filter((item) => item.kind === "node")
      .map((item) => this.geoOf.get(item.id).outerH);

    band.leftW = leftW;
    band.blockW = blockW;
    band.half = blockW / 2 + Math.max(leftW, rightW);
    band.height = Math.max(...nodeHeights);
  }

  placeBands(bands, labelCol) {
    const center = labelCol + (this.logicalW - labelCol) / 2;
    this.nodePositions.clear();
    this.rowBands = [];
    let y = LAYOUT.topPad;

    for (const band of bands) {
      let x = center - band.blockW / 2 - band.leftW;
      band.top = y;
      for (const item of band.items) {
        item.x = x;
        if (item.kind === "dummy") {
          item.cx = x + item.width / 2;
        } else {
          this.setNodePosition(item, band, y);
        }
        x += item.width + LAYOUT.gapX;
      }
      this.rowBands.push({ top: y, height: band.height });
      y += band.height + LAYOUT.rowGap;
    }
  }

  setNodePosition(item, band, y) {
    const geo = this.geoOf.get(item.id);
    this.nodePositions.set(item.id, {
      node: item.node,
      row: band.index,
      geo,
      bounds: { x: item.x, y, w: geo.outerW, h: geo.outerH },
      rectX: item.x + geo.stack,
      rectY: y + geo.titleAbove + geo.stack,
      rectW: geo.rectW,
      rectH: geo.rectH,
    });
  }

  routeEdges(edges, items) {
    const anchors = this.computeAnchors(edges, items);
    this.dependents = new Map();
    const routed = [];
    for (const edge of edges) {
      const points = this.curve(this.dedupe(this.routeEdge(edge, anchors, items)));
      if (points.length < 2) continue;
      routed.push({ parentId: edge.parentId, childId: edge.childId, points });
      if (!this.dependents.has(edge.childId)) this.dependents.set(edge.childId, []);
      this.dependents.get(edge.childId).push(edge.parentId);
    }
    return routed;
  }

  endSides(mode) {
    if (mode === "loop") return { start: "bottom", end: "bottom" };
    if (mode === "normal") return { start: "top", end: "bottom" };
    return { start: "bottom", end: "top" };
  }

  itemCenter(item) {
    return item.kind === "dummy" ? item.cx : item.x + item.width / 2;
  }

  computeAnchors(edges, items) {
    const groups = new Map();
    const add = (key, id, neighbor) => {
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push({ id, neighbor });
    };

    for (const edge of edges) {
      const sides = this.endSides(edge.mode);
      const first = items.get(edge.stops[1]);
      const last = items.get(edge.stops[edge.stops.length - 2]);
      add(`${edge.childId}|${sides.start}`, `${edge.index}:start`, this.itemCenter(first));
      add(`${edge.parentId}|${sides.end}`, `${edge.index}:end`, this.itemCenter(last));
    }

    const anchors = new Map();
    for (const list of groups.values()) {
      list.sort((a, b) => a.neighbor - b.neighbor);
      list.forEach((entry, i) => anchors.set(entry.id, this.spreadRatio(i, list.length)));
    }
    return anchors;
  }

  spreadRatio(index, total) {
    if (total <= 1) return 0.5;
    return 0.08 + (0.84 * index) / (total - 1);
  }

  dedupe(points) {
    return points.filter(
      (p, i) => i === 0 || p.x !== points[i - 1].x || p.y !== points[i - 1].y
    );
  }

  curve(points) {
    const result = points.slice(0, 1);
    for (let i = 1; i < points.length; i += 1) {
      const a = points[i - 1];
      const b = points[i];
      const steps = a.x === b.x || a.y === b.y ? 1 : 24;
      for (let step = 1; step <= steps; step += 1) {
        const t = step / steps;
        const across = t * t * (3 - 2 * t);
        const along = 1.5 * t * (1 - t) + t * t * t;
        result.push({ x: a.x + (b.x - a.x) * across, y: a.y + (b.y - a.y) * along });
      }
    }
    return result;
  }

  routeEdge(edge, anchors, items) {
    const parent = this.nodePositions.get(edge.parentId);
    const child = this.nodePositions.get(edge.childId);
    const sx = child.rectX + child.rectW * anchors.get(`${edge.index}:start`);
    const ex = parent.rectX + parent.rectW * anchors.get(`${edge.index}:end`);
    const dummies = edge.stops.slice(1, -1).map((id) => items.get(id));

    if (edge.mode === "loop") return this.loopRoute(child, parent, sx, ex);
    if (edge.mode === "normal") return this.downRoute(child, parent, sx, ex, dummies);
    return this.upRoute(child, parent, sx, ex, dummies);
  }

  downRoute(child, parent, sx, ex, dummies) {
    const points = [
      { x: sx, y: child.rectY },
      { x: sx, y: child.bounds.y },
    ];
    for (const d of dummies) {
      const band = this.rowBands[d.band];
      points.push({ x: d.cx, y: band.top + band.height }, { x: d.cx, y: band.top });
    }
    const parentBand = this.rowBands[parent.row];
    points.push(
      { x: ex, y: parentBand.top + parentBand.height },
      { x: ex, y: parent.rectY + parent.rectH + 2 }
    );
    return points;
  }

  upRoute(child, parent, sx, ex, dummies) {
    const points = [
      { x: sx, y: child.rectY + child.rectH },
      { x: sx, y: child.bounds.y + child.bounds.h },
    ];
    for (const d of dummies) {
      const band = this.rowBands[d.band];
      points.push({ x: d.cx, y: band.top }, { x: d.cx, y: band.top + band.height });
    }
    points.push(
      { x: ex, y: this.rowBands[parent.row].top },
      { x: ex, y: parent.rectY - 2 }
    );
    return points;
  }

  loopRoute(child, parent, sx, ex) {
    const childBottom = child.rectY + child.rectH;
    const parentBottom = parent.rectY + parent.rectH;
    const low = Math.max(childBottom, parentBottom) + LAYOUT.loopDepth;
    return [
      { x: sx, y: childBottom + 2 },
      { x: sx, y: low },
      { x: ex, y: low },
      { x: ex, y: parentBottom + 2 },
    ];
  }

  placeLabels() {
    this.ctx.save();
    this.ctx.font = FONT_LABEL;
    const w = Math.ceil(this.ctx.measureText(LABEL_TEXT).width) + LABEL_PAD_X * 2;
    this.ctx.restore();

    const blockers = [...this.nodePositions.values()].map((pos) => pos.bounds);
    const placed = [];
    this.labels = this.edges.map((edge) => {
      const box = this.bestLabelBox(edge.points, w, blockers, placed);
      placed.push(box);
      return { box, parentId: edge.parentId, childId: edge.childId };
    });
  }

  bestLabelBox(points, w, blockers, placed) {
    let best = null;
    let bestCost = Infinity;
    for (const fraction of LABEL_FRACTIONS) {
      const p = this.pointAt(points, fraction);
      const box = this.clampBox({ x: p.x - w / 2, y: p.y - LABEL_H / 2, w, h: LABEL_H });
      const cost = this.overlapCost(box, blockers, placed);
      if (cost < bestCost) {
        best = box;
        bestCost = cost;
      }
      if (cost === 0) break;
    }
    return best;
  }

  clampBox(box) {
    return {
      ...box,
      x: Math.min(Math.max(box.x, 0), this.logicalW - box.w),
      y: Math.min(Math.max(box.y, 0), this.logicalH - box.h),
    };
  }

  overlapCost(box, blockers, placed) {
    let cost = 0;
    for (const o of blockers) cost += this.overlapArea(box, o, 2);
    for (const o of placed) cost += this.overlapArea(box, o, 3);
    return cost;
  }

  overlapArea(a, b, pad) {
    const w = Math.min(a.x + a.w, b.x + b.w + pad) - Math.max(a.x, b.x - pad);
    const h = Math.min(a.y + a.h, b.y + b.h + pad) - Math.max(a.y, b.y - pad);
    return w > 0 && h > 0 ? w * h : 0;
  }

  pointAt(points, fraction) {
    const lengths = [];
    let total = 0;
    for (let i = 1; i < points.length; i += 1) {
      const len = Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
      lengths.push(len);
      total += len;
    }

    let target = total * fraction;
    for (let i = 0; i < lengths.length; i += 1) {
      if (target <= lengths[i] || i === lengths.length - 1) {
        const ratio = lengths[i] === 0 ? 0 : Math.min(1, target / lengths[i]);
        const a = points[i];
        const b = points[i + 1];
        return { x: a.x + (b.x - a.x) * ratio, y: a.y + (b.y - a.y) * ratio };
      }
      target -= lengths[i];
    }
    return points[0];
  }

  computeFocus() {
    const hovered = this.hoveredNodeId;
    if (hovered === null || !this.nodePositions.has(hovered)) return null;
    const down = this.collectReachable(hovered, (id) => this.nodePositions.get(id).node.includes);
    const up = this.collectReachable(hovered, (id) => this.dependents.get(id) || []);
    return { hovered, down, up };
  }

  collectReachable(start, nextOf) {
    const seen = new Set();
    const queue = [start];
    while (queue.length > 0) {
      const current = queue.shift();
      for (const next of nextOf(current)) {
        if (next === start || seen.has(next)) continue;
        seen.add(next);
        queue.push(next);
      }
    }
    return seen;
  }

  isEdgeHighlighted(focus, edge) {
    const { hovered, down, up } = focus;
    const p = edge.parentId;
    const c = edge.childId;
    return (up.has(p) && (up.has(c) || c === hovered)) || ((p === hovered || down.has(p)) && down.has(c));
  }

  isNodeActive(focus, id) {
    return id === focus.hovered || focus.down.has(id) || focus.up.has(id);
  }

  drawScene() {
    if (!this.canvas || !this.ctx) return;
    const ctx = this.ctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.setTransform(this.scale, 0, 0, this.scale, 0, 0);

    const focus = this.computeFocus();
    this.drawRowLabels(ctx);
    for (const edge of this.edges) {
      const highlighted = focus !== null && this.isEdgeHighlighted(focus, edge);
      this.drawEdge(ctx, edge, highlighted, focus !== null);
    }
    for (const [id, pos] of this.nodePositions) {
      const dimmed = focus !== null && !this.isNodeActive(focus, id);
      this.drawNode(ctx, pos, dimmed, id === this.hoveredNodeId);
    }
    this.drawEdgeLabels(ctx, focus);
    this.drawHoverTooltip(ctx);
  }

  drawEdgeLabels(ctx, focus) {
    const marked = this.labels.map((label) => ({
      label,
      highlighted: focus !== null && this.isEdgeHighlighted(focus, label),
    }));
    marked.sort((a, b) => Number(a.highlighted) - Number(b.highlighted));
    for (const { label, highlighted } of marked) {
      this.drawEdgeLabel(ctx, label.box, highlighted, focus !== null);
    }
  }

  drawRowLabels(ctx) {
    if (this.rowBands.length < 2) return;
    const first = this.rowBands[0];
    const last = this.rowBands[this.rowBands.length - 1];
    ctx.save();
    ctx.font = FONT_LABEL;
    ctx.fillStyle = this.theme.textMuted;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText("Верхній рівень", LAYOUT.margin, first.top + first.height / 2);
    ctx.fillText("Нижній рівень", LAYOUT.margin, last.top + last.height / 2);
    ctx.restore();
  }

  drawEdge(ctx, edge, highlighted, hasFocus) {
    const t = this.theme;
    let style = { color: t.edgeArrow, width: 2.6, head: 12 };
    if (highlighted) style = { color: t.edgeHighlight, width: 3.8, head: 15 };
    else if (hasFocus) style = { color: t.edgeArrowDimmed, width: 1.6, head: 11 };

    const last = edge.points[edge.points.length - 1];
    const pts = edge.points.filter(
      (p, i) => i === 0 || p === last || Math.hypot(p.x - last.x, p.y - last.y) > style.head
    );
    const prev = pts[pts.length - 2];
    const angle = Math.atan2(last.y - prev.y, last.x - prev.x);
    const baseX = last.x - Math.cos(angle) * style.head * 0.8;
    const baseY = last.y - Math.sin(angle) * style.head * 0.8;

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length - 1; i += 1) ctx.lineTo(pts[i].x, pts[i].y);
    ctx.lineTo(baseX, baseY);
    ctx.strokeStyle = style.color;
    ctx.lineWidth = style.width;
    ctx.stroke();
    this.drawArrowHead(ctx, last, angle, style.head, style.color);
    ctx.restore();
  }

  drawArrowHead(ctx, tip, angle, size, color) {
    ctx.beginPath();
    ctx.moveTo(tip.x, tip.y);
    ctx.lineTo(
      tip.x - size * Math.cos(angle - Math.PI / 6),
      tip.y - size * Math.sin(angle - Math.PI / 6)
    );
    ctx.lineTo(
      tip.x - size * Math.cos(angle + Math.PI / 6),
      tip.y - size * Math.sin(angle + Math.PI / 6)
    );
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
  }

  drawEdgeLabel(ctx, box, highlighted, hasFocus) {
    const t = this.theme;
    ctx.save();
    if (hasFocus && !highlighted) ctx.globalAlpha = 0.35;
    this.roundRectPath(ctx, box.x, box.y, box.w, box.h, 4);
    ctx.fillStyle = t.edgeLabelBg;
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = t.edgeLabelBorder;
    ctx.stroke();

    ctx.font = FONT_LABEL;
    ctx.fillStyle = highlighted ? t.edgeHighlight : t.textMuted;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(LABEL_TEXT, box.x + box.w / 2, box.y + box.h / 2);
    ctx.restore();
  }

  drawNode(ctx, pos, dimmed, hovered) {
    ctx.save();
    if (dimmed) ctx.globalAlpha = 0.25;
    if (pos.node.kind === "library") this.drawLibrary(ctx, pos, hovered);
    else if (pos.node.kind === "external") this.drawExternal(ctx, pos, hovered);
    else this.drawModule(ctx, pos, hovered);
    ctx.restore();
  }

  partBlocks(pos) {
    let top = pos.rectY;
    return pos.node.parts.map((part, i) => {
      const height = pos.geo.partHeights[i];
      const block = { label: part.label, lines: part.lines, top, height };
      top += height;
      return block;
    });
  }

  drawModule(ctx, pos, hovered) {
    const t = this.theme;
    const { node, rectX, rectY, rectW, rectH, geo } = pos;
    const blocks = this.partBlocks(pos);

    this.drawText(ctx, node.name, {
      x: rectX + rectW / 2,
      y: rectY - LAYOUT.titleAbove / 2,
      maxW: rectW,
      font: FONT_TITLE,
      color: t.textLight,
      align: "center",
      baseline: "middle",
    });

    ctx.save();
    this.roundRectPath(ctx, rectX, rectY, rectW, rectH, 8);
    ctx.clip();
    blocks.forEach((block, i) => {
      ctx.fillStyle = this.partFill(block.label, hovered);
      ctx.fillRect(rectX, block.top, rectW, block.height);
      if (i > 0) this.strokeLine(ctx, rectX, block.top, rectX + rectW, block.top, t.edgeColor, 1);
    });
    ctx.restore();

    this.roundRectPath(ctx, rectX, rectY, rectW, rectH, 8);
    ctx.lineWidth = node.isMain ? 3.2 : hovered ? 2.4 : 1.5;
    ctx.strokeStyle = node.isMain || hovered ? t.edgeHighlight : this.moduleBorder(node);
    ctx.stroke();

    for (const block of blocks) {
      this.drawPartLines(ctx, block.lines, {
        x: rectX + 10,
        y: block.top + LAYOUT.partPad,
        w: rectW,
        lineH: geo.lineH,
        color: t.textLight,
        empty: EMPTY_PART_TEXT,
      });
    }
  }

  strokeLine(ctx, x1, y1, x2, y2, color, width) {
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.stroke();
  }

  moduleBorder(node) {
    const t = this.theme;
    if (node.kind === "rc") return t.rcBorder;
    const onlyHeader = node.parts.length === 1 && node.parts[0].label === "h";
    return onlyHeader ? t.hBorder : t.cppBorder;
  }

  partFill(label, hovered) {
    const t = this.theme;
    if (label === "rc") return hovered ? t.rcBgHover : t.rcBg;
    if (label === "h") return hovered ? t.hBgHover : t.hBg;
    return hovered ? t.cppBgHover : t.cppBg;
  }

  drawLibrary(ctx, pos, hovered) {
    const t = this.theme;
    const { node, bounds, rectX, rectY, rectW, rectH, geo } = pos;

    [0, geo.stack / 2, geo.stack].forEach((offset, i, all) => {
      const isFront = i === all.length - 1;
      this.roundRectPath(ctx, bounds.x + offset, bounds.y + offset, rectW, rectH, 8);
      ctx.fillStyle = t.stdBg;
      ctx.fill();
      ctx.lineWidth = isFront && hovered ? 2.4 : 1.2;
      ctx.strokeStyle = isFront && hovered ? t.edgeHighlight : t.stdBorder;
      ctx.stroke();
    });

    this.drawText(ctx, node.name, {
      x: rectX + 10,
      y: rectY + LAYOUT.partPad + LAYOUT.titleRow / 2,
      maxW: rectW - 20,
      font: FONT_TITLE,
      color: t.textLight,
      align: "left",
      baseline: "middle",
    });

    this.drawPartLines(ctx, node.headers, {
      x: rectX + 10,
      y: rectY + LAYOUT.partPad + LAYOUT.titleRow,
      w: rectW,
      lineH: geo.lineH,
      color: t.textMuted,
      empty: "",
    });
  }

  drawExternal(ctx, pos, hovered) {
    const t = this.theme;
    const { node, rectX, rectY, rectW, rectH } = pos;

    this.roundRectPath(ctx, rectX, rectY, rectW, rectH, 8);
    ctx.fillStyle = t.extBg;
    ctx.fill();
    ctx.setLineDash([6, 4]);
    ctx.lineWidth = hovered ? 2.4 : 1.5;
    ctx.strokeStyle = hovered ? t.edgeHighlight : t.extBorder;
    ctx.stroke();
    ctx.setLineDash([]);

    this.drawText(ctx, node.name, {
      x: rectX + rectW / 2,
      y: rectY + rectH / 2,
      maxW: rectW - 20,
      font: FONT_TITLE,
      color: t.textLight,
      align: "center",
      baseline: "middle",
    });
  }

  drawPartLines(ctx, lines, opts) {
    const { x, y, w, lineH, color, empty } = opts;
    ctx.save();
    ctx.font = FONT_BODY;
    ctx.textAlign = "left";
    ctx.textBaseline = "top";

    if (lines.length === 0) {
      if (empty) {
        ctx.fillStyle = this.theme.textMuted;
        ctx.fillText(empty, x, y);
      }
      ctx.restore();
      return;
    }

    const visible = lines.slice(0, LAYOUT.maxLines);
    ctx.fillStyle = color;
    visible.forEach((line, idx) => {
      ctx.fillText(this.truncateText(ctx, line, w - 20), x, y + idx * lineH);
    });

    const remaining = lines.length - visible.length;
    if (remaining > 0) {
      ctx.font = FONT_MORE;
      ctx.fillStyle = this.theme.edgeHighlight;
      ctx.fillText(`… ще ${remaining}`, x, y + visible.length * lineH);
    }
    ctx.restore();
  }

  drawText(ctx, text, opts) {
    ctx.save();
    ctx.font = opts.font;
    ctx.fillStyle = opts.color;
    ctx.textAlign = opts.align;
    ctx.textBaseline = opts.baseline;
    ctx.fillText(this.truncateText(ctx, text, opts.maxW), opts.x, opts.y);
    ctx.restore();
  }

  drawHoverTooltip(ctx) {
    if (this.hoveredNodeId === null) return;
    const pos = this.nodePositions.get(this.hoveredNodeId);
    if (!pos) return;
    const hidden = this.hiddenLines(pos.node);
    if (hidden.length > 0) this.drawTooltip(ctx, pos.node.name, hidden);
  }

  hiddenLines(node) {
    if (node.kind === "library") return node.headers.slice(LAYOUT.maxLines);
    if (node.kind === "external") return [];
    return node.parts.flatMap((part) => part.lines.slice(LAYOUT.maxLines));
  }

  drawTooltip(ctx, title, lines) {
    const t = this.theme;
    const lineH = 18;
    const padX = 10;
    const padY = 8;
    const titleH = 22;

    ctx.save();
    ctx.font = FONT_TOOLTIP;
    let textW = ctx.measureText(title).width;
    for (const line of lines) {
      textW = Math.max(textW, ctx.measureText(line).width);
    }

    const boxW = textW + padX * 2;
    const boxH = titleH + lines.length * lineH + padY * 2;

    let x = this.pointerPos.x + 16;
    let y = this.pointerPos.y + 16;
    if (x + boxW > this.logicalW - 10) x = this.pointerPos.x - boxW - 16;
    if (y + boxH > this.logicalH - 10) y = this.logicalH - boxH - 10;
    if (x < 0) x = 10;
    if (y < 0) y = 10;

    this.roundRectPath(ctx, x, y, boxW, boxH, 6);
    ctx.fillStyle = t.edgeLabelBg;
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = t.edgeLabelBorder;
    ctx.stroke();

    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    ctx.fillStyle = t.textHighlight;
    ctx.font = FONT_TOOLTIP_TITLE;
    ctx.fillText(title, x + padX, y + padY);

    ctx.font = FONT_TOOLTIP;
    lines.forEach((line, idx) => {
      ctx.fillStyle = t.textLight;
      ctx.fillText(line, x + padX, y + padY + titleH + idx * lineH);
    });

    ctx.restore();
  }

  roundRectPath(ctx, x, y, w, h, r) {
    const radius = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.arcTo(x + w, y, x + w, y + h, radius);
    ctx.arcTo(x + w, y + h, x, y + h, radius);
    ctx.arcTo(x, y + h, x, y, radius);
    ctx.arcTo(x, y, x + w, y, radius);
    ctx.closePath();
  }

  truncateText(ctx, text, maxWidth) {
    if (ctx.measureText(text).width <= maxWidth) return text;
    let truncated = text;
    while (ctx.measureText(`${truncated}...`).width > maxWidth && truncated.length > 0) {
      truncated = truncated.slice(0, -1);
    }
    return `${truncated}...`;
  }
}