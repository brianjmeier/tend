export const PAGE_BRIDGE_SCRIPT = String.raw`(function (w) {
  "use strict";
  var O = w.Object;
  var apply = w.Reflect.apply;
  var own = O.getOwnPropertyDescriptor;
  var protoOf = O.getPrototypeOf;
  var MathCeil = w.Math.ceil;
  var MathHypot = w.Math.hypot;
  var MathMin = w.Math.min;
  var MathMax = w.Math.max;
  var MathAbs = w.Math.abs;
  var define = O.defineProperty;
  var keysOf = O.keys;
  var S = w.String.prototype;
  var strLower = S.toLowerCase;
  var strStartsWith = S.startsWith;
  var strIndexOf = S.indexOf;
  var strSlice = S.slice;
  var strTrim = S.trim;
  var strReplace = S.replace;
  var arrJoin = w.Array.prototype.join;
  var reTest = w.RegExp.prototype.test;
  var put = function (list, value) {
    define(list, list.length, { value: value, writable: true, enumerable: true, configurable: true });
  };
  var find = function (proto, name) {
    while (proto !== null && proto !== undefined) {
      var held = own(proto, name);
      if (held !== undefined) return held;
      proto = protoOf(proto);
    }
    return undefined;
  };
  var method = function (proto, name) {
    var fn = find(proto, name).value;
    return function (self) {
      var args = [];
      for (var i = 1; i < arguments.length; i += 1) put(args, arguments[i]);
      return apply(fn, self, args);
    };
  };
  var getter = function (proto, name) {
    var held = find(proto, name);
    var get = held === undefined ? undefined : held.get;
    return function (self) { return get === undefined ? self[name] : apply(get, self, []); };
  };
  var setter = function (proto, name) {
    var held = find(proto, name);
    var set = held === undefined ? undefined : held.set;
    return function (self, value) {
      if (set === undefined) self[name] = value;
      else apply(set, self, [value]);
    };
  };
  var D = w.Document.prototype;
  var E = w.Element.prototype;
  var N = w.Node.prototype;
  var listen = method(w.EventTarget.prototype, "addEventListener");
  var docAll = method(D, "querySelectorAll");
  var docOne = method(D, "querySelector");
  var elementFromPoint = method(D, "elementFromPoint");
  var createElement = method(D, "createElement");
  var createElementNS = method(D, "createElementNS");
  var createText = method(D, "createTextNode");
  var importNode = method(D, "importNode");
  var rootOf = getter(D, "documentElement");
  var headOf = getter(D, "head");
  var bodyOf = getter(D, "body");
  var activeOf = getter(D, "activeElement");
  var elAll = method(E, "querySelectorAll");
  var getAttribute = method(E, "getAttribute");
  var setAttribute = method(E, "setAttribute");
  var removeAttribute = method(E, "removeAttribute");
  var hasAttribute = method(E, "hasAttribute");
  var removeAttributeNode = method(E, "removeAttributeNode");
  var rectOf = method(E, "getBoundingClientRect");
  var closest = method(E, "closest");
  var replaceWith = method(E, "replaceWith");
  var attributesOf = getter(E, "attributes");
  var localNameOf = getter(E, "localName");
  var idOf = getter(E, "id");
  var childrenOf = getter(E, "children");
  var appendChild = method(N, "appendChild");
  var removeChild = method(N, "removeChild");
  var insertBefore = method(N, "insertBefore");
  var scrollLeftOf = getter(E, "scrollLeft");
  var scrollLeftTo = setter(E, "scrollLeft");
  var childNodesOf = getter(N, "childNodes");
  var nodeTypeOf = getter(N, "nodeType");
  var dataOf = getter(w.CharacterData.prototype, "data");
  var textOf = getter(E, "textContent");
  var textTo = setter(E, "textContent");
  var valueOf = getter(w.HTMLTextAreaElement.prototype, "value");
  var valueTo = setter(w.HTMLTextAreaElement.prototype, "value");
  var focus = method(w.HTMLElement.prototype, "focus");
  var computedStyle = w.getComputedStyle;
  var parentNodeOf = getter(N, "parentNode");
  var parentElementOf = getter(N, "parentElement");
  var ownerOf = getter(N, "ownerDocument");
  var styleOf = getter(w.HTMLElement.prototype, "style");
  var setProperty = method(w.CSSStyleDeclaration.prototype, "setProperty");
  var attrName = getter(w.Attr.prototype, "name");
  var attrValue = getter(w.Attr.prototype, "value");
  var Parser = w.DOMParser;
  var parseFrom = method(Parser.prototype, "parseFromString");
  var getSelection = w.getSelection;
  var removeAllRanges = method(w.Selection.prototype, "removeAllRanges");
  var Observer = w.ResizeObserver;
  var observe = Observer === undefined ? undefined : method(Observer.prototype, "observe");
  var portPost = method(w.MessagePort.prototype, "postMessage");
  var portOnMessage = setter(w.MessagePort.prototype, "onmessage");
  var msgData = getter(w.MessageEvent.prototype, "data");
  var msgPorts = getter(w.MessageEvent.prototype, "ports");
  var msgSource = getter(w.MessageEvent.prototype, "source");
  var stopNow = method(w.Event.prototype, "stopImmediatePropagation");
  var prevent = method(w.Event.prototype, "preventDefault");
  var typeOf = getter(w.Event.prototype, "type");
  var eventTargetOf = getter(w.Event.prototype, "target");
  var inputTypeOf = getter(w.HTMLInputElement.prototype, "type");
  var inputNameOf = getter(w.HTMLInputElement.prototype, "name");
  var inputValueOf = getter(w.HTMLInputElement.prototype, "value");
  var textareaNameOf = getter(w.HTMLTextAreaElement.prototype, "name");
  var inputCheckedOf = getter(w.HTMLInputElement.prototype, "checked");
  var detailOf = getter(w.UIEvent.prototype, "detail");
  var M = w.MouseEvent.prototype;
  var clientX = getter(M, "clientX");
  var clientY = getter(M, "clientY");
  var buttonOf = getter(M, "button");
  var buttonsOf = getter(M, "buttons");
  var metaOf = getter(M, "metaKey");
  var ctrlOf = getter(M, "ctrlKey");
  var shiftOf = getter(M, "shiftKey");
  var altOf = getter(M, "altKey");
  var relatedOf = getter(M, "relatedTarget");
  var P = w.PointerEvent.prototype;
  var pointerIdOf = getter(P, "pointerId");
  var pointerTypeOf = getter(P, "pointerType");
  var primaryOf = getter(P, "isPrimary");
  var Wh = w.WheelEvent.prototype;
  var deltaXOf = getter(Wh, "deltaX");
  var deltaYOf = getter(Wh, "deltaY");
  var deltaModeOf = getter(Wh, "deltaMode");
  var G = w.GestureEvent === undefined ? null : w.GestureEvent.prototype;
  var scaleOf = getter(G, "scale");
  var gestureX = getter(G, "clientX");
  var gestureY = getter(G, "clientY");
  var K = w.KeyboardEvent.prototype;
  var keyOf = getter(K, "key");
  var codeOf = getter(K, "code");
  var repeatOf = getter(K, "repeat");
  var keyMetaOf = getter(K, "metaKey");
  var keyCtrlOf = getter(K, "ctrlKey");
  var keyShiftOf = getter(K, "shiftKey");
  var keyAltOf = getter(K, "altKey");
  var isTrusted = function (event) {
    var held = own(event, "isTrusted");
    if (held === undefined) return false;
    return held.get === undefined ? held.value === true : apply(held.get, event, []) === true;
  };
  var parentWindow = w.parent;
  var doc = w.document;
  var nonce = getAttribute(rootOf(doc), "data-tend-nonce");

  var GO = "data-tend-board-go";
  var GLYPH = "data-tend-board-glyph";
  var HOVER = "data-tend-hover";
  var PICKED = "data-tend-picked";
  var SVG_NS = "http://www.w3.org/2000/svg";
  var ARROW_PATHS = ["M7 7h10v10", "M7 17 17 7"];
  var SILENT = O.create(null);
  var CONTROLS = "button, input, select, textarea, label, summary, [role=button], [tabindex], [contenteditable]";
  var EDITING = "input, textarea, select, [contenteditable]";
  var STILL_PX = 4;
  var SPACES = /\s+/g;
  var IDENT = /^[a-zA-Z][\w-]*$/;
  var SILENT_NAMES = ["style", "script", "template", "noscript", "head", "title"];

  for (var silent = 0; silent < SILENT_NAMES.length; silent += 1) SILENT[SILENT_NAMES[silent]] = 1;
  var port = null;
  var revision = 0;
  var picking = false;
  var passwords = false;
  var picked = null;
  var watched = [];
  var linked = [];
  var blocks = [];
  var hovered = null;
  var press = null;
  var lastHeight = -1;
  var pendingPick = null;
  var drawings = [];
  var drawingPress = null;
  var editingLeaf = null;
  var pendingEdits = [];
  var nextEdit = 0;
  var regionSpecs = [];
  var regionView = null;
  var regions = [];
  var gestureScale = 1;

  var send = function (message) { if (port !== null) portPost(port, message); };
  var all = function (scope, selector) {
    var found = nodeTypeOf(scope) === 9 ? docAll(scope, selector) : elAll(scope, selector);
    return listOf(found);
  };
  var listOf = function (live) {
    var out = [];
    for (var i = 0; i < live.length; i += 1) put(out, live[i]);
    return out;
  };
  var removeNode = function (node) {
    var parent = parentNodeOf(node);
    if (parent !== null) removeChild(parent, node);
  };
  var lower = function (text) { return apply(strLower, text, []); };
  var startsWith = function (text, head) { return apply(strStartsWith, text, [head]); };
  var isTend = function (name) { return startsWith(lower(name), "data-tend-"); };
  var removedAttribute = function (name, navigating) {
    var lowered = lower(name);
    var colon = apply(strIndexOf, lowered, [":"]);
    var local = apply(strSlice, lowered, [colon + 1]);
    return startsWith(local, "on") || navigating[local] === 1 || isTend(lowered);
  };
  var sanitize = function (source, policy) {
    var parsed = parseFrom(new Parser(), source, "text/html");
    var names = O.create(null);
    var removed = [];
    for (var i = 0; i < policy.elements.length; i += 1) {
      var name = policy.elements[i];
      if (names[name] !== 1) { names[name] = 1; put(removed, name); }
      var lowered = lower(name);
      if (names[lowered] !== 1) { names[lowered] = 1; put(removed, lowered); }
    }
    var navigating = O.create(null);
    for (var j = 0; j < policy.attributes.length; j += 1) navigating[policy.attributes[j]] = 1;
    var gone = all(parsed, apply(arrJoin, removed, [","]));
    for (var k = 0; k < gone.length; k += 1) removeNode(gone[k]);
    var every = all(parsed, "*");
    for (var m = 0; m < every.length; m += 1) {
      var attrs = listOf(attributesOf(every[m]));
      for (var n = 0; n < attrs.length; n += 1) if (removedAttribute(attrName(attrs[n]), navigating)) removeAttributeNode(every[m], attrs[n]);
    }
    return parsed;
  };
  var carry = function (to, attr) {
    var name = attrName(attr);
    if (isTend(name) || name === "style") return;
    try { setAttribute(to, name, attrValue(attr)); } catch (refused) {}
  };
  var place = function (parsed) {
    var root = rootOf(doc);
    var head = headOf(doc);
    var body = bodyOf(doc);
    var headNodes = listOf(childNodesOf(head));
    for (var i = 0; i < headNodes.length; i += 1) {
      var owned = nodeTypeOf(headNodes[i]) === 1 && hasAttribute(headNodes[i], "data-tend-own");
      if (!owned) removeNode(headNodes[i]);
    }
    var bodyNodes = listOf(childNodesOf(body));
    for (var j = 0; j < bodyNodes.length; j += 1) removeNode(bodyNodes[j]);
    var holders = [root, body];
    for (var h = 0; h < holders.length; h += 1) {
      var held = listOf(attributesOf(holders[h]));
      for (var a = 0; a < held.length; a += 1) {
        var name = attrName(held[a]);
        if (!isTend(name) && name !== "style") removeAttributeNode(holders[h], held[a]);
      }
    }
    var pairs = [[rootOf(parsed), root], [bodyOf(parsed), body]];
    for (var p = 0; p < pairs.length; p += 1) {
      var from = pairs[p][0] === null ? [] : listOf(attributesOf(pairs[p][0]));
      for (var f = 0; f < from.length; f += 1) carry(pairs[p][1], from[f]);
    }
    var moves = [[headOf(parsed), head], [bodyOf(parsed), body]];
    for (var q = 0; q < moves.length; q += 1) {
      var nodes = moves[q][0] === null ? [] : listOf(childNodesOf(moves[q][0]));
      for (var c = 0; c < nodes.length; c += 1) appendChild(moves[q][1], importNode(doc, nodes[c], true));
    }
  };
  var wordsOf = function (element) {
    var parts = [];
    var walk = function (node) {
      var type = nodeTypeOf(node);
      if (type === 3) { put(parts, dataOf(node) || ""); return; }
      if (type !== 1 || SILENT[localNameOf(node)] === 1 || hasAttribute(node, GLYPH)) return;
      put(parts, " ");
      var kids = listOf(childNodesOf(node));
      for (var i = 0; i < kids.length; i += 1) walk(kids[i]);
      put(parts, " ");
    };
    walk(element);
    var joined = apply(arrJoin, parts, [""]);
    var trimmed = apply(strTrim, joined, []);
    var spaced = apply(strReplace, trimmed, [SPACES, " "]);
    return apply(strSlice, spaced, [0, 300]);
  };
  var boxOf = function (element) {
    var rect = rectOf(element);
    return { x: rect.left, y: rect.top, w: rect.width, h: rect.height };
  };
  var regionOf = function (element) {
    for (var i = 0; i < regions.length; i += 1) if (regions[i].element === element) return regions[i];
    return null;
  };
  var measuredBox = function (element) {
    var box = boxOf(element);
    var region = regionOf(element);
    if (region === null) return box;
    var clip = boxOf(region.viewport);
    box.region = { origin: { x: clip.x - region.x0 * region.scale - region.scroll, y: clip.y - region.y0 * region.scale }, scale: region.scale, clip: clip, stored: { x: clip.x - region.x0, y: clip.y - region.y0 } };
    return box;
  };
  var applyRegions = function () {
    if (regionView === null) return;
    var found = all(doc, "figure.tend-board[id]");
    var next = [];
    for (var i = 0; i < found.length; i += 1) {
      var element = found[i];
      var region = regionOf(element);
      if (region === null) {
        var viewport = createElement(doc, "div");
        var surface = createElement(doc, "div");
        setAttribute(viewport, "data-tend-region", "");
        appendChild(viewport, surface);
        insertBefore(element, viewport, childNodesOf(element)[0] || null);
        region = { element: element, viewport: viewport, surface: surface, x0: 0, y0: 0, width: 0, height: 0, scale: 1, scroll: 0 };
        (function (held) {
          listen(held.viewport, "scroll", function () { held.scroll = scrollLeftOf(held.viewport); reportBoxes(); }, { passive: true });
        })(region);
      }
      var spec = null;
      for (var j = 0; j < regionSpecs.length; j += 1) if (regionSpecs[j].element === idOf(element)) spec = regionSpecs[j];
      var bounds = spec === null ? { x: 0, y: 0, w: 0, h: 0 } : spec.bounds;
      region.x0 = MathMin(0, bounds.x);
      region.y0 = MathMin(0, bounds.y);
      region.width = MathMax(0, bounds.x + bounds.w) - region.x0 + 24;
      region.height = MathMax(0, bounds.y + bounds.h) - region.y0 + 24;
      region.scale = 1;
      if (regionView.phone) {
        var fit = MathMin(1, boxOf(element).w / region.width);
        var floor = spec === null || spec.minimumLabel === null ? 0 : MathMin(1, 10.5 / spec.minimumLabel);
        region.scale = MathMax(fit, floor);
      }
      var style = styleOf(region.viewport);
      setProperty(style, "width", "100%");
      setProperty(style, "height", region.height * region.scale + "px");
      setProperty(style, "overflow-x", "auto");
      setProperty(style, "overflow-y", "hidden");
      setProperty(style, "touch-action", "pan-x");
      setProperty(style, "overscroll-behavior-x", "contain");
      setProperty(styleOf(region.surface), "width", region.width * region.scale + "px");
      setProperty(styleOf(region.surface), "height", region.height * region.scale + "px");
      var limit = MathMax(0, region.width * region.scale - boxOf(region.viewport).w);
      region.scroll = MathMin(limit, MathMax(0, region.scroll));
      scrollLeftTo(region.viewport, region.scroll);
      put(next, region);
    }
    regions = next;
  };
  var scrollRegion = function (at, dx) {
    if (regionView === null || dx === 0) return dx;
    for (var i = regions.length - 1; i >= 0; i -= 1) {
      var held = regions[i], box = boxOf(held.element);
      if (at.x >= box.x && at.x <= box.x + box.w && at.y >= box.y && at.y <= box.y + box.h) {
        var clip = boxOf(held.viewport);
        var limit = MathMax(0, held.width * held.scale - clip.w);
        var before = held.scroll;
        held.scroll = MathMin(limit, MathMax(0, before + dx / regionView.screenScale));
        scrollLeftTo(held.viewport, held.scroll);
        reportBoxes();
        return dx - (held.scroll - before) * regionView.screenScale;
      }
    }
    return dx;
  };
  var leafAt = function (at) {
    var found = elementAt(at.x, at.y);
    if (found === null || hasAttribute(found, GLYPH)) return null;
    var id = idOf(found) || "";
    if (id === "" || SILENT[localNameOf(found)] === 1 || all(doc, "[id]").filter(function (element) { return idOf(element) === id; }).length !== 1) return null;
    var name = localNameOf(found);
    if (name === "img" || name === "input" || name === "br" || name === "hr" || name === "path" || name === "rect" || name === "ellipse" || name === "circle" || name === "line" || name === "polygon") return null;
    var nodes = childNodesOf(found);
    for (var i = 0; i < nodes.length; i += 1) if (nodeTypeOf(nodes[i]) !== 3) return null;
    return found;
  };
  var finishEdit = function (commit) {
    var held = editingLeaf;
    if (held === null) return;
    editingLeaf = null;
    var after = valueOf(held.editor);
    removeAttribute(held.target, "data-tend-editing");
    removeNode(held.editor);
    send({ kind: "editing", active: false });
    if (!commit || after === held.before) return;
    var request = nextEdit += 1;
    put(pendingEdits, { request: request, target: held.target, before: held.before });
    textTo(held.target, after);
    send({ kind: "edited", request: request, element: idOf(held.target), before: held.before, after: after });
    reportLayout();
  };
  var startEdit = function (at) {
    if (picking || editingLeaf !== null) return false;
    var target = leafAt(at);
    if (target === null) return false;
    var before = textOf(target) || "";
    if (before.length > 4000) return false;
    var box = boxOf(target), look = computedStyle(target);
    var editor = createElement(doc, "textarea");
    setAttribute(editor, "data-tend-edit", "");
    setAttribute(editor, "aria-label", "Edit label");
    setAttribute(editor, "maxlength", "4000");
    valueTo(editor, before);
    var style = styleOf(editor);
    setProperty(style, "position", "fixed");
    setProperty(style, "left", box.x + "px");
    setProperty(style, "top", box.y + "px");
    setProperty(style, "width", MathMax(80, box.w) + "px");
    setProperty(style, "height", MathMax(28, box.h) + "px");
    setProperty(style, "box-sizing", "border-box");
    setProperty(style, "padding", "0");
    setProperty(style, "margin", "0");
    setProperty(style, "border", "0");
    setProperty(style, "outline", "2px solid var(--tend-accent)");
    setProperty(style, "background", "var(--tend-surface)");
    setProperty(style, "color", look.color);
    setProperty(style, "font", look.font);
    setProperty(style, "text-align", look.textAlign);
    setProperty(style, "resize", "none");
    setProperty(style, "z-index", "2147483647");
    editingLeaf = { target: target, editor: editor, before: before };
    setAttribute(target, "data-tend-editing", "");
    listen(editor, "blur", function () { if (editingLeaf !== null && editingLeaf.editor === editor) finishEdit(true); }, true);
    appendChild(rootOf(doc), editor);
    send({ kind: "editing", active: true });
    focus(editor);
    return true;
  };
  var targetOf = function (element) {
    var parts = [];
    var current = element;
    var text = wordsOf(element);
    var named = null;
    while (named === null && current !== null && localNameOf(current) !== "html") {
      var parent = parentElementOf(current);
      var id = idOf(current) || "";
      if (apply(reTest, IDENT, [id]) && all(ownerOf(current), "#" + id).length === 1) {
        named = "#" + id;
      } else {
        var name = localNameOf(current);
        var siblings = parent === null ? [current] : listOf(childrenOf(parent));
        var index = 0;
        var reached = false;
        for (var i = 0; i < siblings.length && !reached; i += 1) {
          if (localNameOf(siblings[i]) === name) index += 1;
          reached = siblings[i] === current;
        }
        put(parts, name + ":nth-of-type(" + index + ")");
        current = parent;
      }
    }
    var path = [];
    if (named !== null) put(path, named);
    for (var back = parts.length - 1; back >= 0; back -= 1) put(path, parts[back]);
    var joined = apply(arrJoin, path, [" > "]);
    if (named !== null) return { selector: joined, text: text };
    return { selector: path.length === 0 ? "html" : "html > " + joined, text: text };
  };
  var findOne = function (selector) {
    try { return docOne(doc, selector); } catch (unparsed) { return null; }
  };
  var glyphHost = function (found) {
    var glyph = closest(found, "[" + GLYPH + "]");
    return glyph === null ? null : parentElementOf(glyph);
  };
  var elementAt = function (x, y) {
    var found = elementFromPoint(doc, x, y);
    if (found === null) return null;
    var name = localNameOf(found);
    if (name === "html" || name === "body") return null;
    return glyphHost(found) || found;
  };
  var reportHeight = function () {
    var root = rootOf(doc);
    var height = MathCeil(boxOf(root).h);
    if (height === lastHeight) return;
    lastHeight = height;
    send({ kind: "height", px: height });
  };
  var reportBoxes = function () {
    var boxes = [];
    for (var i = 0; i < watched.length; i += 1) {
      var element = findOne(watched[i]);
      var box = element === null ? null : measuredBox(element);
      put(boxes, { selector: watched[i], box: box === null ? null : O.assign({}, box, { text: wordsOf(element) }) });
    }
    send({ kind: "boxes", boxes: boxes });
  };
  var reportLayout = function () {
    reportHeight();
    reportBoxes();
  };
  var reportLinks = function () {
    var found = all(doc, "[data-board-link],[data-board-session]");
    linked = found;
    var links = [];
    for (var i = 0; i < found.length; i += 1) {
      put(links, {
        board: getAttribute(found[i], "data-board-link"),
        session: getAttribute(found[i], "data-board-session"),
        station: getAttribute(found[i], "data-board-station"),
        shape: getAttribute(found[i], "data-board-shape"),
      });
    }
    send({ kind: "links", links: links });
  };
  var reportDiagrams = function () {
    blocks = all(doc, "pre.mermaid");
    if (blocks.length === 0) return;
    var sources = [];
    for (var i = 0; i < blocks.length; i += 1) put(sources, textOf(blocks[i]) || "");
    send({ kind: "diagrams", revision: revision, sources: sources });
  };
  var applyTokens = function (tokens) {
    var style = styleOf(rootOf(doc));
    var names = keysOf(tokens);
    for (var i = 0; i < names.length; i += 1) setProperty(style, "--tend-" + names[i], tokens[names[i]]);
  };
  var applyMarks = function () {
    var was = all(doc, "[" + PICKED + "]");
    for (var i = 0; i < was.length; i += 1) removeAttribute(was[i], PICKED);
    if (!picking) {
      var hover = all(doc, "[" + HOVER + "]");
      for (var j = 0; j < hover.length; j += 1) removeAttribute(hover[j], HOVER);
      hovered = null;
    }
    var chosen = picking && picked !== null ? findOne(picked) : null;
    if (chosen !== null) setAttribute(chosen, PICKED, "");
  };
  var markLinks = function (marks) {
    var glyphs = all(doc, "[" + GLYPH + "]");
    for (var i = 0; i < glyphs.length; i += 1) removeNode(glyphs[i]);
    var gone = all(doc, "[" + GO + "]");
    for (var j = 0; j < gone.length; j += 1) removeAttribute(gone[j], GO);
    for (var k = 0; k < linked.length && k < marks.length; k += 1) {
      if (marks[k] !== null) markLink(linked[k], marks[k]);
    }
  };
  var markLink = function (node, mark) {
      setAttribute(node, GO, "");
      var glyph = createElement(doc, "span");
      setAttribute(glyph, GLYPH, mark.live ? "" : "stale");
      setAttribute(glyph, "title", mark.title);
      var svg = createElementNS(doc, SVG_NS, "svg");
      setAttribute(svg, "viewBox", "0 0 24 24");
      setAttribute(svg, "aria-hidden", "true");
      for (var p = 0; p < ARROW_PATHS.length; p += 1) {
        var path = createElementNS(doc, SVG_NS, "path");
        setAttribute(path, "d", ARROW_PATHS[p]);
        appendChild(svg, path);
      }
      appendChild(glyph, svg);
      if (!mark.live && mark.word !== null) appendChild(glyph, createText(doc, mark.word));
      appendChild(node, glyph);
  };
  var drawDiagrams = function (drawn) {
    for (var i = 0; i < blocks.length && i < drawn.length; i += 1) {
      var block = blocks[i];
      var figure = createElement(doc, "figure");
      setAttribute(figure, "class", "tend-diagram");
      var id = getAttribute(block, "id");
      if (id !== null) setAttribute(figure, "id", id);
      var result = drawn[i];
      if (typeof result.svg === "string") {
        var svg = rootOf(parseFrom(new Parser(), result.svg, "image/svg+xml"));
        appendChild(figure, importNode(doc, svg, true));
      } else {
        setAttribute(figure, "data-tend-diagram-error", "");
        appendChild(figure, createText(doc, result.reason + "\n" + (textOf(block) || "")));
      }
      replaceWith(block, figure);
    }
    blocks = [];
  };
  var clearSelection = function () {
    var selection = apply(getSelection, w, []);
    if (selection !== null) removeAllRanges(selection);
  };
  var setHover = function (next) {
    if (hovered === next) return;
    if (hovered !== null) removeAttribute(hovered, HOVER);
    hovered = next;
    if (hovered !== null) setAttribute(hovered, HOVER, "");
  };

  var onParent = function (event) {
    var order = msgData(event);
    if (order === null || typeof order !== "object") return;
    switch (order.kind) {
      case "edit-at":
        send({ kind: "edit-started", request: order.request, started: startEdit(order.at) });
        return;
      case "edit-result": {
        var next = [];
        for (var e = 0; e < pendingEdits.length; e += 1) {
          var edit = pendingEdits[e];
          if (edit.request === order.request) { if (!order.committed) textTo(edit.target, edit.before); }
          else put(next, edit);
        }
        pendingEdits = next;
        reportLayout();
        return;
      }
      case "regions":
        regionSpecs = order.regions;
        regionView = order.view;
        applyRegions();
        reportLayout();
        return;
      case "region-scroll":
        send({ kind: "region-scrolled", request: order.request, dx: scrollRegion(order.at, order.dx) });
        return;
      case "drawings":
        drawings = order.hits;
        return;
      case "page":
        revision = order.revision;
        lastHeight = -1;
        picking = order.picking;
        passwords = order.passwords === true;
        picked = order.picked;
        try {
          place(sanitize(order.html, order.policy));
        } catch (refused) {
          send({ kind: "broken", reason: refused instanceof w.Error ? apply(strSlice, refused.message, [0, 300]) : "The page could not be placed." });
          return;
        }
        regions = [];
        applyRegions();
        applyTokens(order.tokens);
        applyMarks();
        hovered = null;
        reportLinks();
        reportDiagrams();
        reportLayout();
        return;
      case "tokens":
        applyTokens(order.tokens);
        return;
      case "marks":
        picking = order.picking;
        picked = order.picked;
        applyMarks();
        return;
      case "link-marks":
        markLinks(order.marks);
        reportLayout();
        return;
      case "diagrams":
        if (order.revision !== revision) return;
        drawDiagrams(order.drawn);
        reportLayout();
        return;
      case "watch":
        watched = order.selectors;
        reportBoxes();
        return;
      case "anchor-at": {
        var under = elementAt(order.at.x, order.at.y);
        var anchored = under;
        var element = "";
        while (anchored !== null && element === "") {
          var candidate = idOf(anchored) || "";
          var matches = candidate === "" ? [] : all(doc, "[id]");
          var count = 0;
          for (var match = 0; match < matches.length; match += 1) if (idOf(matches[match]) === candidate) count += 1;
          if (candidate !== "" && count === 1) element = candidate;
          else anchored = parentElementOf(anchored);
        }
        send({ kind: "anchor-pick", request: order.request, pick: element === "" ? null : { element: element, text: wordsOf(anchored), box: measuredBox(anchored) } });
        return;
      }
      case "clear-selection":
        clearSelection();
        return;
    }
  };

  listen(w, "message", function (event) {
    if (port !== null || msgSource(event) !== parentWindow) return;
    var data = msgData(event);
    var ports = msgPorts(event);
    if (data === null || typeof data !== "object" || data.kind !== "tend-page-port" || ports.length !== 1) return;
    stopNow(event);
    port = ports[0];
    portOnMessage(port, onParent);
    send({ kind: "ready", nonce: nonce });
  }, true);

  listen(w, "wheel", function (event) {
    prevent(event);
    if (!isTrusted(event)) return;
    var dx = deltaXOf(event), dy = deltaYOf(event), mode = deltaModeOf(event), zoom = ctrlOf(event) || metaOf(event);
    if (!zoom && shiftOf(event)) { if (dx === 0) dx = dy; dy = 0; }
    if (!zoom && regions.length > 0) {
      var unit = 1;
      if (mode === 1) unit = 16;
      if (mode === 2) unit = regionView.wheelPage;
      if (unit > 0) dx = scrollRegion({ x: clientX(event), y: clientY(event) }, dx * unit) / unit;
    }
    if (dx !== 0 || dy !== 0) send({ kind: "wheel", dx: dx, dy: dy, mode: mode, zoom: zoom, x: clientX(event), y: clientY(event) });
  }, { capture: true, passive: false });
  listen(w, "gesturestart", function (event) {
    prevent(event);
    gestureScale = 1;
  }, { capture: true, passive: false });
  listen(w, "gesturechange", function (event) {
    prevent(event);
    if (!isTrusted(event)) return;
    var scale = scaleOf(event);
    if (typeof scale !== "number" || !(scale > 0) || !(gestureScale > 0)) return;
    var ratio = scale / gestureScale;
    gestureScale = scale;
    send({ kind: "pinch", ratio: ratio, x: gestureX(event), y: gestureY(event) });
  }, { capture: true, passive: false });
  listen(w, "gestureend", function (event) { prevent(event); }, { capture: true, passive: false });

  var hitsDrawing = function (x, y) {
    for (var i = 0; i < drawings.length; i += 1) {
      var hit = drawings[i];
      var allowed = hit.clip === undefined || (x >= hit.clip.x && x <= hit.clip.x + hit.clip.w && y >= hit.clip.y && y <= hit.clip.y + hit.clip.h);
      if (allowed) {
      if (hit.kind === "stroke") {
        for (var j = 1; j < hit.points.length; j += 1) {
          var a = hit.points[j - 1], b = hit.points[j];
          var dx = b.x - a.x, dy = b.y - a.y;
          var length = dx * dx + dy * dy;
          var t = length === 0 ? 0 : MathMax(0, MathMin(1, ((x - a.x) * dx + (y - a.y) * dy) / length));
          if (MathHypot(x - a.x - t * dx, y - a.y - t * dy) <= hit.width / 2) return true;
        }
      } else if (x >= hit.x && x <= hit.x + hit.w && y >= hit.y && y <= hit.y + hit.h) {
        if (hit.kind === "box" && (hit.filled || MathMin(x - hit.x, hit.x + hit.w - x, y - hit.y, hit.y + hit.h - y) <= 6)) return true;
        var nx = (x - hit.x - hit.w / 2) / (hit.w / 2), ny = (y - hit.y - hit.h / 2) / (hit.h / 2);
        var radius = MathMin(hit.w, hit.h) / 2;
        var ellipse = MathHypot(nx, ny), diamond = MathAbs(nx) + MathAbs(ny);
        if (hit.kind === "ellipse" && ellipse <= 1 && (hit.filled || (1 - ellipse) * radius <= 6)) return true;
        if (hit.kind === "diamond" && diamond <= 1 && (hit.filled || (1 - diamond) * radius <= 6)) return true;
      }
      }
    }
    return false;
  };
  var forwardDrawing = function (event) {
    prevent(event);
    stopNow(event);
    send({ kind: "pointer", id: pointerIdOf(event), type: typeOf(event), x: clientX(event), y: clientY(event), pointer: pointerTypeOf(event), keys: { meta: metaOf(event), ctrl: ctrlOf(event), shift: shiftOf(event), alt: altOf(event) } });
  };
  listen(w, "pointerdown", function (event) {
    if (!isTrusted(event)) return;
    if (primaryOf(event) && buttonOf(event) === 0 && hitsDrawing(clientX(event), clientY(event))) {
      press = null;
      drawingPress = pointerIdOf(event);
      forwardDrawing(event);
      return;
    }
    if (picking) stopNow(event);
    if (!primaryOf(event) || buttonOf(event) !== 0) { press = null; return; }
    var downTarget = eventTargetOf(event);
    var onControl = downTarget === null || nodeTypeOf(downTarget) !== 1 || closest(downTarget, CONTROLS) !== null;
    press = { id: pointerIdOf(event), x: clientX(event), y: clientY(event), moved: false, pointer: pointerTypeOf(event), control: onControl };
  }, true);
  listen(w, "pointermove", function (event) {
    if (!isTrusted(event)) return;
    if (drawingPress === pointerIdOf(event)) { forwardDrawing(event); return; }
    if (press !== null && pointerIdOf(event) === press.id && press.pointer === "touch" && !press.control && MathHypot(clientX(event) - press.x, clientY(event) - press.y) > STILL_PX) {
      drawingPress = press.id;
      send({ kind: "pointer", id: press.id, type: "pointerdown", x: press.x, y: press.y, pointer: "touch", keys: { meta: false, ctrl: false, shift: false, alt: false } });
      press = null;
      forwardDrawing(event);
      return;
    }
    if (press !== null && pointerIdOf(event) === press.id && MathHypot(clientX(event) - press.x, clientY(event) - press.y) > STILL_PX) press.moved = true;
    if (!picking || buttonsOf(event) !== 0 || pointerTypeOf(event) === "touch") return;
    var under = elementAt(clientX(event), clientY(event));
    setHover(under !== null && hasAttribute(under, PICKED) ? null : under);
  }, true);
  listen(w, "pointerout", function (event) {
    if (isTrusted(event) && relatedOf(event) === null) setHover(null);
  }, true);
  listen(w, "pointercancel", function (event) {
    press = null;
    if (isTrusted(event) && drawingPress === pointerIdOf(event)) { forwardDrawing(event); drawingPress = null; }
  }, true);
  listen(w, "pointerup", function (event) {
    if (!isTrusted(event)) return;
    if (drawingPress === pointerIdOf(event)) { forwardDrawing(event); drawingPress = null; return; }
    if (picking) stopNow(event);
    var held = press;
    press = null;
    if (held === null || held.moved || pointerIdOf(event) !== held.id) return;
    if (MathHypot(clientX(event) - held.x, clientY(event) - held.y) > STILL_PX) return;
    var found = elementFromPoint(doc, held.x, held.y);
    var keys = { meta: metaOf(event), ctrl: ctrlOf(event), shift: shiftOf(event), alt: altOf(event) };
    if (picking) {
      var element = elementAt(held.x, held.y);
      var pick = null;
      if (element !== null) {
        var target = targetOf(element);
        pick = { selector: target.selector, text: target.text, box: boxOf(element) };
      }
      setHover(null);
      pendingPick = { kind: "press", x: held.x, y: held.y, pointer: held.pointer, keys: keys, pick: pick, link: null };
      return;
    }
    if (found !== null && closest(found, CONTROLS) !== null) return;
    var host = found === null ? null : glyphHost(found);
    var link = null;
    for (var i = 0; host !== null && i < linked.length; i += 1) if (linked[i] === host) link = i;
    send({ kind: "press", x: held.x, y: held.y, pointer: held.pointer, keys: keys, pick: null, link: link });
  }, true);
  listen(w, "dblclick", function (event) {
    if (!isTrusted(event)) return;
    if (hitsDrawing(clientX(event), clientY(event))) return;
    if (startEdit({ x: clientX(event), y: clientY(event) })) { prevent(event); stopNow(event); }
  }, true);
  listen(w, "keydown", function (event) {
    if (!isTrusted(event) || editingLeaf === null) return;
    var key = keyOf(event);
    if (key === "Escape" || (key === "Enter" && !keyShiftOf(event))) {
      prevent(event);
      stopNow(event);
      finishEdit(key === "Enter");
    }
  }, true);
  var quiet = function (event) {
    if (!picking || !isTrusted(event)) return;
    stopNow(event);
    var type = typeOf(event);
    if (type === "click" || type === "auxclick" || type === "dblclick") prevent(event);
    if (type !== "click") return;
    var chosen = pendingPick;
    pendingPick = null;
    if (chosen !== null && detailOf(event) <= 1) send(chosen);
  };
  listen(w, "mousedown", quiet, true);
  listen(w, "mouseup", quiet, true);
  listen(w, "click", quiet, true);
  listen(w, "auxclick", quiet, true);
  listen(w, "dblclick", quiet, true);

  var editing = function () {
    var active = activeOf(doc);
    return active !== null && nodeTypeOf(active) === 1 && closest(active, EDITING) !== null;
  };
  var forwardKey = function (kind) {
    return function (event) {
      if (!isTrusted(event)) return;
      var key = keyOf(event);
      var meta = keyMetaOf(event);
      var ctrl = keyCtrlOf(event);
      if (key !== "Escape") {
        if (editing()) return;
        var lowered = typeof key === "string" ? lower(key) : "";
        if ((meta || ctrl) && (lowered === "c" || lowered === "a")) return;
      }
      send({ kind: "key", type: kind, key: key, code: codeOf(event), repeat: repeatOf(event), keys: { meta: meta, ctrl: ctrl, shift: keyShiftOf(event), alt: keyAltOf(event) } });
    };
  };
  listen(w, "keydown", forwardKey("keydown"), true);
  listen(w, "keyup", forwardKey("keyup"), true);

  var SUBMIT_FIELDS_MAX = 12;
  var SUBMIT_TEXT_MAX = 64000;
  var SUBMIT_FORM_MAX = 80;
  var buttonTypeOf = getter(w.HTMLButtonElement.prototype, "type");
  var composingOf = getter(w.KeyboardEvent.prototype, "isComposing");
  var submitForm = function (form) {
    if (form === null || nodeTypeOf(form) !== 1 || localNameOf(form) !== "form") return;
    var formId = idOf(form);
    if (formId === "" || formId.length > SUBMIT_FORM_MAX) return;
    var inputs = all(form, "input");
    var fields = [];
    var sendable = true;
    for (var i = 0; i < inputs.length; i += 1) {
      var kind = inputTypeOf(inputs[i]);
      var value = inputValueOf(inputs[i]);
      var chosen = kind === "radio" ? inputCheckedOf(inputs[i]) : (kind === "text" || (kind === "password" && passwords)) && value !== "";
      if (chosen) {
        var name = inputNameOf(inputs[i]);
        if (name === "" || name.length > SUBMIT_FORM_MAX || value.length > SUBMIT_TEXT_MAX) sendable = false;
        put(fields, { name: name, value: value });
      }
    }
    var texts = all(form, "textarea");
    for (var t = 0; t < texts.length; t += 1) {
      var written = valueOf(texts[t]);
      if (written === "") continue;
      var named = textareaNameOf(texts[t]);
      if (named === "" || named.length > SUBMIT_FORM_MAX || written.length > SUBMIT_TEXT_MAX) sendable = false;
      put(fields, { name: named, value: written });
    }
    if (sendable && fields.length <= SUBMIT_FIELDS_MAX) send({ kind: "submit", form: formId, fields: fields });
  };
  listen(w, "submit", function (event) {
    prevent(event);
    stopNow(event);
    if (isTrusted(event)) submitForm(eventTargetOf(event));
  }, true);
  listen(w, "click", function (event) {
    if (!isTrusted(event)) return;
    var target = eventTargetOf(event);
    if (target === null || nodeTypeOf(target) !== 1) return;
    var control = closest(target, "button, input");
    if (control === null) return;
    var submits = localNameOf(control) === "button" ? buttonTypeOf(control) === "submit" : inputTypeOf(control) === "submit";
    if (localNameOf(control) === "button" && buttonTypeOf(control) === "button") {
      var buttonId = idOf(control);
      if (buttonId !== "" && buttonId.length <= SUBMIT_FORM_MAX) send({ kind: "button", element: buttonId });
      return;
    }
    var form = closest(control, "form");
    if (!submits || form === null) return;
    prevent(event);
    stopNow(event);
    submitForm(form);
  }, true);
  listen(w, "keydown", function (event) {
    if (!isTrusted(event) || keyOf(event) !== "Enter" || composingOf(event)) return;
    var target = eventTargetOf(event);
    if (target === null || nodeTypeOf(target) !== 1 || localNameOf(target) !== "input") return;
    var form = closest(target, "form");
    if (form === null) return;
    prevent(event);
    stopNow(event);
    submitForm(form);
  }, true);

  if (Observer !== undefined) {
    observe(new Observer(function () { reportLayout(); }), rootOf(doc));
  }
})(window)`
