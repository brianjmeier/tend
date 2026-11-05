(() => {
  "use strict";
  const payload = JSON.parse(document.getElementById("sprite-data").textContent);
  const status = document.getElementById("asset-status");
  const gallery = document.getElementById("gallery");
  const controls = document.getElementById("controls");
  const contract = document.getElementById("contract");
  const inspection = document.getElementById("inspection");
  const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
  const poseNames = ["quiet", "attentive", "working", "presenting"];
  const variantNames = ["canonical", "sage", "lavender", "ochre", "rose", "teal", "berry", "blue"];
  const sizes = [16, 24, 32, 96];
  const cards = [];
  const assetRoot = new URL("../../../backlog/tendy-companion/animation-sprites/bundle/", document.baseURI);
  const state = { ready: false, pending: [], errors: [], paused: false, motion: "system", surface: "checker", context: "all", pose: "all" };
  let manifest;
  let animationFrame = 0;
  let lastTick = performance.now();

  const element = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const reduced = () => state.motion === "static" || (state.motion === "system" && motionQuery.matches);
  const totalMs = (pose) => pose.durationsMs.reduce((sum, duration) => sum + duration, 0);
  const physicalAtlas = (value, variant) => {
    const fallback = value.atlas ?? { width: value.grid.columns * value.grid.frameWidth, height: value.grid.rows * value.grid.frameHeight };
    const entry = value.variants?.[variant];
    return { width: entry?.nativeWidth ?? fallback.width, height: entry?.nativeHeight ?? fallback.height, pixelRatio: entry?.pixelRatio ?? 1 };
  };
  const requireValue = (condition, message) => { if (!condition) throw new Error(message); };
  const snapshot = () => ({
    ready: state.ready, paused: state.paused, reducedMotion: reduced(), motionMode: state.motion,
    documentHidden: document.hidden, pendingVariants: [...state.pending], errors: [...state.errors],
    cards: cards.map(card => ({ variant: card.variant, pose: card.poseName, frame: card.frame,
      loopCount: card.loopCount, complete: card.complete, paused: card.paused,
      scrubbed: card.manualFrame !== null, elapsedMs: Math.round(card.elapsed), playback: card.pose.playback,
      durationMs: totalMs(card.pose), staticFrame: card.pose.staticFrame })),
  });
  const assertions = () => ({
    twentyPoseVariants: cards.length === 20,
    fourMarkerSizes: cards.every(card => card.sprites.length === 4 && card.sprites.every((sprite, at) => Number(sprite.dataset.size) === sizes[at])),
    framesInRange: cards.every(card => card.frame >= 0 && card.frame < card.pose.frames),
    presentingOnce: cards.filter(card => card.poseName === "presenting").every(card => card.pose.playback === "once"),
    presentingHoldsLast: cards.filter(card => card.poseName === "presenting" && card.complete && card.manualFrame === null && !reduced()).every(card => card.frame === card.pose.frames - 1),
    reducedMotionStatic: !reduced() || cards.filter(card => card.manualFrame === null).every(card => card.frame === card.pose.staticFrame),
    aspectPreserved: cards.every(card => card.sprites.every(sprite => Math.abs(parseFloat(sprite.style.width) / parseFloat(sprite.style.height) - manifest.grid.frameWidth / manifest.grid.frameHeight) < 0.001)),
  });
  window.tendyPreviewDebug = Object.freeze({ snapshot, assertions });

  function validate(value) {
    requireValue(value && value.schemaVersion === 1, "Expected sprite schemaVersion 1.");
    const grid = value.grid;
    requireValue(grid && grid.columns === 8 && Number.isInteger(grid.rows) && grid.rows > 0, "Expected an 8-column atlas with positive row count.");
    requireValue(Number.isInteger(grid.frameWidth) && grid.frameWidth > 0 && Number.isInteger(grid.frameHeight) && grid.frameHeight > 0, "Frame dimensions must be positive integers.");
    requireValue(value.layout === undefined || value.layout === "uniform_grid" || value.layout === "packed_rectangles", "Unsupported sprite layout.");
    const atlas = physicalAtlas(value);
    requireValue(Number.isInteger(atlas.width) && atlas.width > 0 && Number.isInteger(atlas.height) && atlas.height > 0, "Physical atlas dimensions must be positive integers.");
    for (const name of variantNames) {
      const variant = value.variants?.[name];
      if (!variant) continue;
      requireValue(typeof variant.file === "string" && /^[a-z0-9][a-z0-9._/-]*\.png$/i.test(variant.file) && !variant.file.includes(".."), "Atlas files must stay relative to the production asset directory.");
      const native = physicalAtlas(value, name);
      requireValue(Number.isInteger(native.width) && native.width > 0 && Number.isInteger(native.height) && native.height > 0, "Variant native dimensions must be positive integers.");
      requireValue(Number.isFinite(native.pixelRatio) && native.pixelRatio > 0, "Variant pixelRatio must be positive.");
    }
    const rows = new Set();
    for (const name of poseNames) {
      const pose = value.poses?.[name];
      requireValue(pose && Number.isInteger(pose.row) && pose.row >= 0 && pose.row < grid.rows && !rows.has(pose.row), "Each pose needs a distinct starting row.");
      requireValue(Number.isInteger(pose.frames) && pose.frames > 0 && Array.isArray(pose.durationsMs) && pose.durationsMs.length === pose.frames && pose.durationsMs.every(duration => Number.isFinite(duration) && duration > 0), "Each pose needs one positive duration per declared frame.");
      for (let row = pose.row; row < pose.row + Math.ceil(pose.frames / grid.columns); row += 1) {
        requireValue(row < grid.rows && !rows.has(row), "Pose frame rows must fit without overlap."); rows.add(row);
      }
      requireValue(pose.playback === (name === "presenting" ? "once" : "loop"), "Presenting plays once; quiet, attentive and working loop.");
      requireValue(pose.staticFrame === (name === "presenting" ? pose.frames - 1 : 0), "Presenting static frame is its last; loop static frames are zero.");
    }
    const recordCount = poseNames.reduce((sum, name) => sum + value.poses[name].frames, 0);
    if (value.layout === "packed_rectangles") {
      requireValue(value.framesmeta && typeof value.framesmeta === "object", "Packed rectangles require complete framesmeta.");
      for (const variant of variantNames.filter(name => value.variants[name])) requireValue(Array.isArray(value.framesmeta[variant]) && value.framesmeta[variant].length === recordCount, "Each packed variant needs one record per logical frame.");
    }
    if (value.framesmeta !== undefined) {
      requireValue(typeof value.framesmeta === "object" && value.framesmeta !== null, "framesmeta must be keyed by variant.");
      for (const variant of variantNames) {
        const records = value.framesmeta[variant];
        if (records === undefined) continue;
        const native = physicalAtlas(value, variant);
        requireValue(Array.isArray(records) && records.length === recordCount, "Each framesmeta variant needs one record per logical frame.");
        const seen = new Set();
        for (const record of records) {
          requireValue(poseNames.includes(record.pose) && Number.isInteger(record.frame) && record.frame >= 0 && record.frame < value.poses[record.pose].frames, "Invalid frame registration identity.");
          requireValue(Number.isInteger(record.row) && record.row >= 0 && record.row < grid.rows && Number.isInteger(record.column) && record.column >= 0 && record.column < grid.columns, "Source row/column must stay in the logical contact grid.");
          const key = record.pose + ":" + record.frame;
          requireValue(!seen.has(key), "Duplicate frame registration."); seen.add(key);
          const rect = record.rect;
          requireValue(rect && ["x", "y", "width", "height"].every(key => Number.isFinite(rect[key])) && rect.x >= 0 && rect.y >= 0 && rect.width > 0 && rect.height > 0 && rect.x + rect.width <= native.width && rect.y + rect.height <= native.height, "Source rectangle must stay inside its variant’s native atlas.");
          if (record.registration !== undefined) requireValue(Number.isFinite(record.registration.x) && Number.isFinite(record.registration.y), "Registration translation must be finite.");
        }
      }
    }
    return value;
  }

  function atlasUrl(variant) {
    return new URL(manifest.variants[variant].file, assetRoot).href;
  }

  function setSpriteFrame(node, variant, pose, frame, size) {
    const grid = manifest.grid;
    const atlas = physicalAtlas(manifest, variant);
    const scale = size / grid.frameHeight;
    const densityScale = 1 / atlas.pixelRatio;
    const sourceScale = densityScale * scale;
    const poseName = poseNames.find(name => manifest.poses[name] === pose);
    const metadata = manifest.framesmeta?.[variant]?.find(record => record.pose === poseName && record.frame === frame);
    const nativeCellWidth = atlas.width / grid.columns;
    const nativeCellHeight = atlas.height / grid.rows;
    const rect = metadata?.rect ?? { x: (frame % grid.columns) * nativeCellWidth, y: (pose.row + Math.floor(frame / grid.columns)) * nativeCellHeight, width: nativeCellWidth, height: nativeCellHeight };
    const registration = metadata?.registration ?? { x: 0, y: 0 };
    node.style.height = size + "px";
    node.style.width = (grid.frameWidth * scale) + "px";
    let cell = node.firstElementChild;
    if (!cell) { cell = element("span", "sprite-cell"); node.append(cell); }
    cell.style.height = (rect.height * sourceScale) + "px";
    cell.style.width = (rect.width * sourceScale) + "px";
    cell.style.backgroundImage = 'url("' + atlasUrl(variant).replaceAll('"', "%22") + '")';
    cell.style.backgroundSize = (atlas.width * sourceScale) + "px " + (atlas.height * sourceScale) + "px";
    cell.style.backgroundPosition = (-rect.x * sourceScale) + "px " + (-rect.y * sourceScale) + "px";
    cell.style.transform = "translate(" + (registration.x * scale) + "px," + (registration.y * scale) + "px)";
    node.dataset.frameIndex = String(frame);
    node.dataset.registrationX = String(registration.x);
    node.dataset.registrationY = String(registration.y);
    node.dataset.sourceRect = [rect.x, rect.y, rect.width, rect.height].join(",");
    node.dataset.sourceRow = String(metadata?.row ?? pose.row + Math.floor(frame / grid.columns));
    node.dataset.sourceColumn = String(metadata?.sourceColumn ?? metadata?.column ?? frame % grid.columns);
    node.dataset.pixelRatio = String(atlas.pixelRatio);
    node.dataset.densityScale = String(densityScale);
    node.dataset.nativeAtlas = atlas.width + "x" + atlas.height;
  }

  function frameAt(card) {
    if (card.manualFrame !== null) return card.manualFrame;
    if (reduced()) return card.pose.staticFrame;
    const duration = totalMs(card.pose);
    if (card.pose.playback === "once" && card.elapsed >= duration) return card.pose.frames - 1;
    let within = card.pose.playback === "loop" ? card.elapsed % duration : card.elapsed;
    for (let at = 0; at < card.pose.frames; at += 1) {
      if (within < card.pose.durationsMs[at]) return at;
      within -= card.pose.durationsMs[at];
    }
    return card.pose.frames - 1;
  }

  function paint(card) {
    card.frame = frameAt(card);
    card.loopCount = card.pose.playback === "loop" ? Math.floor(card.elapsed / totalMs(card.pose)) : 0;
    card.complete = card.pose.playback === "once" && card.elapsed >= totalMs(card.pose);
    const wrapper = card.node;
    wrapper.dataset.frameIndex = String(card.frame);
    wrapper.dataset.loopCount = String(card.loopCount);
    wrapper.dataset.complete = String(card.complete);
    wrapper.dataset.static = String(reduced() && card.manualFrame === null);
    wrapper.dataset.paused = String(state.paused || card.paused || card.manualFrame !== null);
    card.range.value = String(card.frame);
    card.sprites.forEach((sprite, at) => setSpriteFrame(sprite, card.variant, card.pose, card.frame, sizes[at]));
    card.contacts.forEach((node, at) => node.classList.toggle("active", at === card.frame));
    card.debug.textContent = "frame " + card.frame + "/" + (card.pose.frames - 1) + " · " + card.pose.durationsMs[card.frame] + "ms · " +
      (card.manualFrame !== null ? "scrubbed" : reduced() ? "reduced motion / static" : card.complete ? "complete / holding " + (card.pose.frames - 1) : state.paused || card.paused ? "paused" : card.pose.playback) +
      (card.pose.playback === "loop" ? " · loops " + card.loopCount : "");
    card.pause.textContent = card.paused || card.manualFrame !== null ? "Play" : "Pause";
    card.pause.setAttribute("aria-label", card.pause.textContent + " " + card.variant + " " + card.poseName);
  }

  function createCard(variant, poseName) {
    const pose = manifest.poses[poseName];
    const node = element("article", "pose-card");
    node.dataset.variant = variant;
    node.dataset.pose = poseName;
    node.dataset.assetState = "loaded";
    const header = element("header");
    header.append(element("h3", "", poseName[0].toUpperCase() + poseName.slice(1)),
      element("p", "", pose.playback + " · " + totalMs(pose) + "ms · static frame " + pose.staticFrame));
    const stage = element("div", "stage");
    const sprites = sizes.map(size => {
      const marker = element("div", "marker");
      const sprite = element("span", "sprite");
      sprite.dataset.size = String(size);
      sprite.setAttribute("role", "img");
      sprite.setAttribute("aria-label", "Tendy " + poseName + " pose, " + variant + " scarf");
      marker.append(sprite, element("small", "", size === 96 ? "96px enlarged" : size + "px"));
      stage.append(marker);
      return sprite;
    });
    const cardControls = element("div", "pose-controls");
    const pause = element("button", "", "Pause");
    const replay = element("button", "", "Replay");
    pause.type = replay.type = "button";
    pause.setAttribute("aria-label", "Pause " + variant + " " + poseName);
    replay.setAttribute("aria-label", "Replay " + variant + " " + poseName);
    const rangeLabel = element("label", "", "Frame");
    const range = element("input");
    range.type = "range"; range.min = "0"; range.max = String(pose.frames - 1); range.step = "1";
    range.setAttribute("aria-label", "Scrub " + variant + " " + poseName + " frame");
    rangeLabel.append(range);
    cardControls.append(pause, replay, rangeLabel);
    const debug = element("div", "frame-debug");
    const details = element("details", "contacts");
    details.append(element("summary", "", "Inspect all " + pose.frames + " timed frames"));
    const contactGrid = element("div", "contact-grid");
    const contacts = [];
    const card = { variant, poseName, pose, node, stage, sprites, range, debug, pause, contacts,
      elapsed: 0, frame: pose.staticFrame, loopCount: 0, complete: false, paused: false, manualFrame: null };
    for (let at = 0; at < pose.frames; at += 1) {
      const contact = element("button", "contact-frame");
      contact.type = "button";
      contact.setAttribute("aria-label", variant + " " + poseName + " frame " + at);
      const sprite = element("span", "sprite");
      setSpriteFrame(sprite, variant, pose, at, 32);
      contact.append(sprite, element("span", "", at + " · " + pose.durationsMs[at] + "ms"));
      contact.addEventListener("click", () => { card.manualFrame = at; card.paused = true; paint(card); });
      contacts.push(contact);
      contactGrid.append(contact);
    }
    details.append(contactGrid);
    pause.addEventListener("click", () => {
      if (card.manualFrame !== null) {
        card.elapsed = card.pose.durationsMs.slice(0, card.manualFrame).reduce((sum, time) => sum + time, 0);
        card.manualFrame = null; card.paused = false;
      }
      else card.paused = !card.paused;
      paint(card);
    });
    replay.addEventListener("click", () => { card.manualFrame = null; card.elapsed = 0; card.paused = false; paint(card); });
    range.addEventListener("input", () => { card.manualFrame = Number(range.value); card.paused = true; paint(card); });
    node.append(header, stage, cardControls, debug, details);
    cards.push(card);
    paint(card);
    return node;
  }

  function applyControls() {
    document.body.dataset.reducedMotion = String(reduced());
    document.body.dataset.surface = state.surface;
    document.getElementById("pause-all").textContent = state.paused ? "Play all" : "Pause all";
    document.getElementById("motion-status").textContent = reduced() ? "Static: reduced motion" : "Animation preview enabled";
    for (const card of cards) {
      card.stage.className = "stage" + (state.surface === "checker" ? "" : " " + state.surface);
      card.node.hidden = state.pose !== "all" && state.pose !== card.poseName;
      paint(card);
    }
    for (const section of gallery.children) section.hidden = state.context !== "all" && state.context !== section.dataset.variant;
  }

  function tick(now) {
    const delta = Math.max(0, Math.min(now - lastTick, 100));
    lastTick = now;
    if (!document.hidden && !state.paused && !reduced()) {
      for (const card of cards) {
        if (!card.paused && card.manualFrame === null && !(card.pose.playback === "once" && card.complete)) card.elapsed += delta;
        paint(card);
      }
    }
    animationFrame = requestAnimationFrame(tick);
  }

  async function start() {
    if (!payload.manifest) {
      status.textContent = payload.issue || "Assets being generated";
      document.body.dataset.status = "generating";
      return;
    }
    manifest = validate(payload.manifest);
    const failures = [];
    const loaded = new Set();
    await Promise.all(variantNames.filter(variant => manifest.variants[variant]).map(async variant => {
      const image = new Image();
      image.src = atlasUrl(variant);
      try {
        await image.decode();
        const atlas = physicalAtlas(manifest, variant);
        requireValue(image.naturalWidth === atlas.width && image.naturalHeight === atlas.height,
          variant + " image dimensions do not match the physical atlas.");
        loaded.add(variant);
      } catch (error) { failures.push(variant + ": " + error.message); }
    }));
    state.pending = variantNames.filter(variant => !loaded.has(variant));
    state.errors.push(...failures);
    for (const variant of variantNames) {
      const section = element("section", "context-section");
      section.dataset.variant = variant;
      const header = element("div", "context-heading");
      const native = physicalAtlas(manifest, variant);
      header.append(element("h2", "", variant === "canonical" ? "Indigo" : variant[0].toUpperCase() + variant.slice(1)),
        element("small", "", manifest.variants[variant] ? manifest.variants[variant].file + " · physical " + native.width + "×" + native.height + " · pixel ratio " + native.pixelRatio.toFixed(6) : "Asset not declared yet"));
      const grid = element("div", "pose-grid");
      if (loaded.has(variant)) {
        poseNames.forEach(pose => grid.append(createCard(variant, pose)));
      } else {
        for (const pose of poseNames) {
          const placeholder = element("article", "pose-card pending-card");
          placeholder.dataset.variant = variant; placeholder.dataset.pose = pose; placeholder.dataset.assetState = "pending";
          placeholder.append(element("strong", "", pose[0].toUpperCase() + pose.slice(1)),
            element("p", "", "Assets being generated"), element("small", "", "No placeholder art or invented frame is substituted."));
          grid.append(placeholder);
        }
      }
      section.append(header, grid); gallery.append(section);
    }
    const contextControl = document.getElementById("context");
    const poseControl = document.getElementById("pose");
    variantNames.forEach(name => { const option = element("option", "", name); option.value = name; contextControl.append(option); });
    poseNames.forEach(name => { const option = element("option", "", name); option.value = name; poseControl.append(option); });
    for (const key of ["motion", "surface", "context", "pose"]) {
      document.getElementById(key).addEventListener("change", event => { state[key] = event.target.value; applyControls(); });
    }
    document.getElementById("pause-all").addEventListener("click", () => { state.paused = !state.paused; applyControls(); });
    document.getElementById("replay-all").addEventListener("click", () => {
      for (const card of cards) { card.elapsed = 0; card.manualFrame = null; card.paused = false; }
      lastTick = performance.now(); applyControls();
    });
    motionQuery.addEventListener("change", applyControls);
    document.addEventListener("visibilitychange", () => { lastTick = performance.now(); });
    window.addEventListener("pagehide", () => { cancelAnimationFrame(animationFrame); animationFrame = 0; });
    window.addEventListener("pageshow", () => {
      if (cards.length && !animationFrame) { lastTick = performance.now(); animationFrame = requestAnimationFrame(tick); }
    });
    const atlas = physicalAtlas(manifest);
    contract.append(element("span", "", "RGBA PNG · 5 contexts · " + poseNames.reduce((sum, name) => sum + manifest.poses[name].frames, 0) * variantNames.length + " logical timed frames"),
      element("span", "", "Pose timing grid " + manifest.grid.columns + "×" + manifest.grid.rows),
      element("span", "", "Reference atlas " + atlas.width + "×" + atlas.height + " · native dimensions per context above"),
      element("span", "", "Normalized viewport " + manifest.grid.frameWidth + "×" + manifest.grid.frameHeight),
      element("span", "", "Layout " + (manifest.layout ?? "uniform_grid")));
    const list = element("ul");
    for (const variant of variantNames) list.append(element("li", "", variant + (loaded.has(variant) ? ": dimensions verified · declared SHA-256 " + (manifest.variants[variant].sha256 || "not declared") : ": generation pending")));
    inspection.append(element("h2", "", "Inspectability"), list);
    controls.hidden = contract.hidden = inspection.hidden = false;
    status.textContent = state.pending.length ? "Generation in progress. Available atlases are provisional inspection material. Missing: " + state.pending.join(", ") + "." :
      "All eight production atlases loaded. Thirty-two pose/context specimens and all declared timed contact frames are available; final art validation is a separate packaging gate.";
    state.ready = state.pending.length === 0; document.body.dataset.status = state.ready ? "ready" : "generating";
    document.body.dataset.loadedVariants = String(loaded.size);
    applyControls(); animationFrame = requestAnimationFrame(tick);
  }

  start().catch(error => {
    state.errors.push(error.message); status.textContent = error.message;
    status.classList.add("error"); document.body.dataset.status = "error";
  });
})();
