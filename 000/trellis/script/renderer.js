import { terrainBase, isSoil } from "./terrain.js";
import { supportRelations } from "./relationships.js";
import { artworkProfile, artworkPaths } from "./artwork.js";
import { visualVariant } from "./random.js";

export function createRenderer(
  { rules, presentation: display, artwork },
  getState,
  profileId,
  { internalTileSize = null, groundedPlayer = false, fitToFarm = false, showPlayer = true, lazyPlantImages = false, onImagesReady = () => {}, growthCredit = () => 0 } = {},
) {
  const canvas = document.getElementById("game-canvas");
  const ctx = canvas.getContext("2d");
  const cache = { player: null, playerDirections: {} };
  const profile = artworkProfile(artwork, profileId);
  const layered = profile.plantRendering?.mode === "layered";
  const scales = profile.plantRendering?.scales ?? {};
  const margin = layered
    ? Math.ceil(Math.max(1, ...Object.values(scales).flatMap(Object.values)))
    : 0;
  let tileSize = 1,
    previewCache, lastSize = null, viewWidth = 1, viewHeight = 1, originX = 0, originY = 0, fitTileSize = 1, cameraZoom = 1, panX = 0, panY = 0;
  const imageLoads = new Map(), loaded = new Map();
  let fallback = null;
  const loadImage = (src) => {
    if (!imageLoads.has(src)) imageLoads.set(src, new Promise((resolve) => {
      const image = new Image();
      image.onload = () => { loaded.set(src, image); resolve(image); };
      image.onerror = () => { loaded.set(src, null); resolve(null); };
      image.src = src;
    }));
    return imageLoads.get(src);
  };
  function plantPaths(tile, x, y, creditOverride) {
    const id = artwork.speciesAliases?.[tile.plantType] ?? tile.plantType;
    const frames = profile.plantRendering?.growthFrames?.[id], def = rules.species[tile.plantType];
    if (frames && def) {
      const index = Math.max(0, def.growthStages.indexOf(tile.growthStage));
      const fraction = Math.min(1, (index + (tile.growthProgress + (creditOverride ?? growthCredit(tile, x, y))) / def.growthTime) / Math.max(1, def.growthStages.length - 1));
      return [frames[Math.min(frames.length - 1, Math.floor(fraction * (frames.length - 1) + 1e-9))]];
    }
    return profile.plants[id]?.[tile.growthStage] ?? [];
  }
  async function load() {
    const paths = lazyPlantImages ? [profile.fallback, profile.player, ...Object.values(profile.playerDirections ?? {}), ...Object.values(profile.tiles).flat(), ...Object.entries(getState().map).filter(([,t]) => t.plantType).flatMap(([key,t]) => plantPaths(t, ...key.split(",").map(Number)))].filter(Boolean) : artworkPaths(profile);
    await Promise.all(paths.map(loadImage));
    fallback = loaded.get(profile.fallback);
    cache.player = profile.player ? loaded.get(profile.player) : null;
    cache.playerDirections = Object.fromEntries(Object.entries(profile.playerDirections ?? {})
      .map(([direction,path]) => [direction, loaded.get(path) ?? cache.player]));
    const key = document.getElementById("graphics-key");
    if (key) key.hidden = !layered;
  }
  function imageFor(tile, x, y, terrainOnly = false, creditOverride) {
    const plant = !terrainOnly && Boolean(tile.plantType);
    const paths = plant ? plantPaths(tile, x, y, creditOverride) : profile.tiles[terrainBase(tile.tile)];
    if (!paths?.length) return null;
    const legacy = plant ? tile.plantVariant : tile.tileVariant;
    const index = legacy == null ? visualVariant(getState().seed, `${x},${y}:${plant ? tile.plantType + ":" + tile.growthStage : tile.tile}`, paths.length) : legacy % paths.length;
    const src = paths[index];
    if (!imageLoads.has(src)) loadImage(src).then(() => { previewCache = null; onImagesReady(); });
    return loaded.get(src) ?? fallback;
  }
  const bounded = (n) => Math.max(0, Math.min(1, n));
  function progressScale(tile) {
    const species = rules.species[tile.plantType];
    if (!species || tile.growthStage === species.growthStages.at(-1)) return 1;
    return 0.85 + 0.15 * bounded(tile.growthProgress / species.growthTime);
  }
  function ground(target, tile, x, y, px, py, size) {
    const image = imageFor(tile, x, y, layered);
    if (image) target.drawImage(image, px, py, size, size);
    else {
      target.fillStyle =
        display.tiles.colors[tile.tile] ?? display.tiles.colors.default;
      target.fillRect(px, py, size, size);
    }
    // Small code-drawn marks share the existing pixel grid; no extra bitmaps.
    if (["water", "wildflowers", "rockySoil"].includes(tile.tile)) {
      const pixel = size / 32;
      const mark = (color, x, y, w, h) => {
        target.fillStyle = color;
        target.fillRect(
          Math.round(px + x * pixel),
          Math.round(py + y * pixel),
          Math.max(1, Math.round(w * pixel)),
          Math.max(1, Math.round(h * pixel)),
        );
      };
      const variant = visualVariant(
        getState().seed,
        `terrain-marks:${x},${y}`,
        3,
      );
      for (const [a, b] of [
        [5, 8],
        [20, 14],
        [10, 25],
      ]) {
        if (tile.tile === "water") {
          mark("#388999", a, b + variant, 7, 1);
          mark("#7de4e0", a + 1, b + variant, 3, 1);
        } else if (tile.tile === "rockySoil") {
          mark("#182a30", a, b + 2, 5, 2);
          mark("#84968e", a, b, 4, 2);
          mark("#d9c398", a + 1, b, 2, 1);
        } else {
          mark("#83af62", a, b, 1, 6);
          mark("#f1e2a2", a - 2, b, 5, 2);
          mark(variant === 0 ? "#eaa9a3" : "#c0a7df", a, b - 1, 2, 4);
        }
      }
    }
    if (!layered || !isSoil(tile)) return;
    // Reserve units control an authored color cue, not measured soil water content.
    const range = rules.moistureRange,
      wet = bounded((tile.moisture - range.min) / (range.max - range.min));
    target.save();
    target.fillStyle = wet < 0.5 ? "#c68b58" : "#101a2b";
    target.globalAlpha = wet < 0.5 ? 0.3 * (1 - 2 * wet) : 0.42 * (2 * wet - 1);
    target.fillRect(px, py, size, size);
    target.restore();
    if (tile.mulch) {
      const pixel = Math.max(1, Math.round(size / 32));
      for (const [dx, dy, length] of [
        [4, 23, 5],
        [21, 25, 6],
        [10, 27, 5],
        [24, 18, 4],
        [4, 14, 4],
      ]) {
        target.fillStyle = "#68452f";
        target.fillRect(
          Math.round(px + (dx * size) / 32),
          Math.round(py + (dy * size) / 32) + pixel,
          length * pixel,
          2 * pixel,
        );
        target.fillStyle = "#e8c878";
        target.fillRect(
          Math.round(px + (dx * size) / 32),
          Math.round(py + (dy * size) / 32),
          length * pixel,
          pixel,
        );
      }
    }
  }
  function plant(target, tile, x, y, px, py, size, spotlight = false, creditOverride) {
    const image = imageFor(tile, x, y, false, creditOverride);
    if (!image) return;
    const id = artwork.speciesAliases?.[tile.plantType] ?? tile.plantType;
    const scale =
      (spotlight ? 1 : (scales[id]?.[tile.growthStage] ?? 1)) *
      progressScale(tile);
    const extent = Math.max(1, Math.round(size * scale));
    target.drawImage(
      image,
      Math.round(px + (size - extent) / 2),
      Math.round(py + size - extent),
      extent,
      extent,
    );
  }
  function readiness(target, tile, px, py, size) {
    if (!tile.readyToHarvest) return;
    const pixel = Math.max(1, Math.round(size / 32));
    const x = Math.round(px + size - 6 * pixel),
      y = Math.round(py + size - 6 * pixel);
    target.fillStyle = "#102c26";
    target.fillRect(x - pixel, y - pixel, 5 * pixel, 5 * pixel);
    target.fillStyle = "#ffe4a3";
    target.fillRect(x, y, 3 * pixel, 3 * pixel);
  }
  function previewFor(tile, x, y, creditOverride) {
    if (!layered && !["water", "wildflowers", "rockySoil"].includes(tile.tile))
      return imageFor(tile, x, y, false, creditOverride)?.src;
    const signature = JSON.stringify([getState().seed, x, y, tile, tile.plantType ? plantPaths(tile, x, y, creditOverride) : null]);
    if (previewCache?.signature === signature) return previewCache.url;
    const image = document.createElement("canvas");
    image.width = image.height = 32;
    const target = image.getContext("2d");
    target.imageSmoothingEnabled = false;
    ground(target, tile, x, y, 0, 0, 32);
    if (tile.plantType) plant(target, tile, x, y, 0, 0, 32, true, creditOverride);
    readiness(target, tile, 0, 0, 32);
    const url = image.toDataURL("image/png");
    previewCache = { signature, url };
    return url;
  }
  function resize() {
    const container = document.getElementById("game-container");
    const panel = document.getElementById("info-panel");
    const stacked = getComputedStyle(container).flexDirection === "column";
    const farm = document.getElementById("farm-view");
    const width = fitToFarm ? farm.getBoundingClientRect().width :
      container.getBoundingClientRect().width -
      (stacked ? 0 : panel.getBoundingClientRect().width) -
      16;
    const controlsHeight = document
      .getElementById("touch-controls")
      .getBoundingClientRect().height;
    const panoramic = fitToFarm && getComputedStyle(farm).getPropertyValue("--garden-panorama").trim() === "1";
    const fieldHeights = fitToFarm && !panoramic
      ? [document.getElementById("touch-controls"), document.getElementById("field-controls"), document.getElementById("map-view-controls")]
          .filter(Boolean).map(e => e.getBoundingClientRect().height).filter(h => h > 0)
      : [];
    const occupied = fieldHeights.reduce((sum, h) => sum + h, 0)
      + fieldHeights.length * (parseFloat(getComputedStyle(farm).rowGap) || 0);
    const height = stacked ? width
      : fitToFarm ? farm.getBoundingClientRect().height - occupied
      : container.getBoundingClientRect().height - 16 - (controlsHeight ? controlsHeight + 8 : 0);
    fitTileSize = Math.max(
      1,
      Math.floor(Math.min(width, height) / display.viewport.tiles),
    );
    tileSize = Math.max(1, Math.floor(fitTileSize * cameraZoom));
    const dpr = window.devicePixelRatio || 1;
    const fitSize = fitTileSize * display.viewport.tiles, size = tileSize * display.viewport.tiles;
    viewWidth = panoramic ? Math.floor(width) : fitSize;
    viewHeight = panoramic ? Math.floor(height) : fitSize;
    const clampOrigin = (value, viewport) => {
      const visible = Math.min(size, viewport) / 4;
      return Math.round(Math.max(visible-size, Math.min(viewport-visible, value)));
    };
    originX = clampOrigin((viewWidth-size)/2 + panX*tileSize, viewWidth);
    originY = clampOrigin((viewHeight-size)/2 + panY*tileSize, viewHeight);
    panX = (originX-(viewWidth-size)/2)/tileSize;
    panY = (originY-(viewHeight-size)/2)/tileSize;
    const scale = internalTileSize ? Math.min(dpr, internalTileSize / tileSize) : dpr;
    const backingWidth = Math.max(1, Math.ceil(viewWidth * scale - 1e-9));
    const backingHeight = Math.max(1, Math.ceil(viewHeight * scale - 1e-9));
    const signature = `${viewWidth}:${viewHeight}:${backingWidth}:${backingHeight}:${originX}:${originY}:${cameraZoom}`;
    if (signature === lastSize) return false;
    lastSize = signature;
    if (canvas.width !== backingWidth) canvas.width = backingWidth;
    if (canvas.height !== backingHeight) canvas.height = backingHeight;
    canvas.style.width = `${viewWidth}px`;
    canvas.style.height = `${viewHeight}px`;
    ctx.setTransform(backingWidth / viewWidth, 0, 0, backingHeight / viewHeight, 0, 0);
    ctx.imageSmoothingEnabled = false;
    return true;
  }
  function render() {
    const state = getState(),
      count = display.viewport.tiles;
    const startX = fitToFarm ? 0 : state.player.x - Math.floor(count / 2),
      startY = fitToFarm ? 0 : state.player.y - Math.floor(count / 2);
    const known = (x, y) =>
      x >= 0 &&
      y >= 0 &&
      x < rules.mapWidth &&
      y < rules.mapHeight &&
      state.revealed[`${x},${y}`] &&
      state.map[`${x},${y}`];
    ctx.clearRect(0, 0, viewWidth, viewHeight);
    ctx.save();
    if (originX || originY) ctx.translate(originX, originY);
    for (let sy = 0; sy < count; sy++)
      for (let sx = 0; sx < count; sx++) {
        const x = startX + sx,
          y = startY + sy,
          tile = known(x, y);
        if (!tile) {
          ctx.fillStyle = display.fog.color;
          ctx.globalAlpha = display.fog.opacity;
          ctx.fillRect(sx * tileSize, sy * tileSize, tileSize, tileSize);
          ctx.globalAlpha = 1;
          continue;
        }
        ground(ctx, tile, x, y, sx * tileSize, sy * tileSize, tileSize);
      }
    if (layered) {
      ctx.save();
      ctx.beginPath();
      // Canopies never paint over unexplored cells. Roots just outside the view
      // can still contribute visible canopy if their cell was already revealed.
      for (let sy = 0; sy < count; sy++)
        for (let sx = 0; sx < count; sx++)
          if (known(startX + sx, startY + sy))
            ctx.rect(sx * tileSize, sy * tileSize, tileSize, tileSize);
      ctx.clip();
      // Stable root-row order makes lower plants appear in front, independent
      // of map insertion order. Rendering never generates tiles or draws ecology.
      for (let sy = -margin; sy < count + margin; sy++)
        for (let sx = -margin; sx < count + margin; sx++) {
          const x = startX + sx,
            y = startY + sy,
            tile = known(x, y);
          if (tile?.plantType)
            plant(ctx, tile, x, y, sx * tileSize, sy * tileSize, tileSize);
        }
      ctx.restore();
      for (let sy = 0; sy < count; sy++)
        for (let sx = 0; sx < count; sx++) {
          const tile = known(startX + sx, startY + sy);
          if (tile)
            readiness(ctx, tile, sx * tileSize, sy * tileSize, tileSize);
        }
    }
    // Selection reveals available support, not an animated vine or resource bonus.
    ctx.strokeStyle = "#c5e775";
    ctx.lineWidth = Math.max(2, internalTileSize ? tileSize / internalTileSize : 2);
    for (const relation of supportRelations(
      state,
      rules,
      state.selector.x,
      state.selector.y,
    ))
      for (const target of relation.available) {
        if (!state.revealed[`${target.x},${target.y}`]) continue;
        ctx.beginPath();
        ctx.moveTo(
          (state.selector.x - startX + 0.5) * tileSize,
          (state.selector.y - startY + 0.5) * tileSize,
        );
        ctx.lineTo(
          (target.x - startX + 0.5) * tileSize,
          (target.y - startY + 0.5) * tileSize,
        );
        ctx.stroke();
      }
    if (showPlayer) {
      const size = tileSize * display.playerSize,
        offset = (tileSize - size) / 2;
      const playerX = Math.round((state.player.x - startX) * tileSize + offset),
        playerY = Math.round((state.player.y - startY) * tileSize + offset);
      const playerImage = cache.playerDirections[state.playerFacing] ?? cache.player;
      if (playerImage) {
        // Static character pose: no animation loop or additional ecological state.
        ctx.save();
        ctx.globalAlpha = groundedPlayer ? 1 : 0.8;
        ctx.drawImage(
          playerImage,
          playerX,
          Math.round(playerY - (groundedPlayer ? 0 : 0.12 * tileSize)),
          Math.round(size),
          Math.round(size),
        );
        ctx.restore();
      } else {
        ctx.fillStyle = display.playerColor;
        ctx.fillRect(playerX, playerY, size, size);
      }
    }
    // A small warm pointer lies just inside the adjacent tile, never beneath the feet.
    const front = state.facingTarget;
    if (groundedPlayer && front && Math.abs(front.x-state.player.x)+Math.abs(front.y-state.player.y)===1 && known(front.x,front.y)) {
      const dx=front.x-state.player.x,dy=front.y-state.player.y;
      const cx=(state.player.x-startX+.5)*tileSize,cy=(state.player.y-startY+.5)*tileSize;
      const tip=.7*tileSize,base=.56*tileSize,wing=.07*tileSize;
      ctx.save();ctx.fillStyle="#ffe4a3";ctx.beginPath();
      ctx.moveTo(cx+dx*tip,cy+dy*tip);
      ctx.lineTo(cx+dx*base-dy*wing,cy+dy*base+dx*wing);
      ctx.lineTo(cx+dx*base+dy*wing,cy+dy*base-dx*wing);
      ctx.closePath();ctx.fill();ctx.restore();
    }
    if (state.showSelector !== false) {
      if (layered) {
        ctx.strokeStyle = "#102c26";
        ctx.lineWidth = Math.max(4, internalTileSize ? 2 * tileSize / internalTileSize : 4);
        ctx.strokeRect(
          (state.selector.x - startX) * tileSize + 1,
          (state.selector.y - startY) * tileSize + 1,
          tileSize - 2,
          tileSize - 2,
        );
      }
      ctx.strokeStyle = display.selectorColor;
      ctx.lineWidth = Math.max(2, internalTileSize ? tileSize / internalTileSize : 2);
      ctx.strokeRect(
        (state.selector.x - startX) * tileSize + 1,
        (state.selector.y - startY) * tileSize + 1,
        tileSize - 2,
        tileSize - 2,
      );
    }
    ctx.restore();
  }
  // Camera changes are transient presentation only; they never dispatch a garden action.
  function adjustView({factor=1, dx=0, dy=0, clientX=null, clientY=null, reset=false}={}) {
    if (!fitToFarm || ![factor,dx,dy].every(Number.isFinite) || factor<=0) return false;
    if (reset) { cameraZoom=1;panX=0;panY=0;return resize(); }
    const rect=canvas.getBoundingClientRect();
    const x=clientX===null?viewWidth/2:(clientX-rect.left)*viewWidth/rect.width;
    const y=clientY===null?viewHeight/2:(clientY-rect.top)*viewHeight/rect.height;
    if (![x,y].every(Number.isFinite)) return false;
    const worldX=(x-originX)/tileSize, worldY=(y-originY)/tileSize;
    cameraZoom=Math.max(.5,Math.min(4,cameraZoom*factor));
    const nextSize=Math.max(1,Math.floor(fitTileSize*cameraZoom)),board=nextSize*display.viewport.tiles;
    panX=(x-worldX*nextSize-(viewWidth-board)/2+dx*viewWidth/rect.width)/nextSize;
    panY=(y-worldY*nextSize-(viewHeight-board)/2+dy*viewHeight/rect.height)/nextSize;
    return resize();
  }
  // Called only after an actual step. Manual views remain untouched between steps.
  function followPlayer() {
    if (!fitToFarm) return false;
    const {player} = getState();
    panX = display.viewport.tiles / 2 - player.x - 0.5;
    panY = display.viewport.tiles / 2 - player.y - 0.5;
    return resize();
  }
  function cellBounds(x, y) {
    const state = getState(), count = display.viewport.tiles;
    const startX = fitToFarm ? 0 : state.player.x - Math.floor(count / 2);
    const startY = fitToFarm ? 0 : state.player.y - Math.floor(count / 2);
    return { x: originX + (x-startX)*tileSize, y: originY + (y-startY)*tileSize, size: tileSize };
  }
  // Hit-test ground cells, not overlapping decorative canopies. Never discover
  // terrain or alter selection while looking at a patch.
  function tileAtPoint(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    if (
      clientX < rect.left ||
      clientY < rect.top ||
      clientX >= rect.right ||
      clientY >= rect.bottom
    )
      return null;
    const count = display.viewport.tiles,
      state = getState();
    const column = Math.floor(((clientX - rect.left) / rect.width * viewWidth - originX) / tileSize);
    const row = Math.floor(((clientY - rect.top) / rect.height * viewHeight - originY) / tileSize);
    if (column < 0 || row < 0 || column >= count || row >= count) return null;
    const x = (fitToFarm ? 0 : state.player.x - Math.floor(count / 2)) + column;
    const y = (fitToFarm ? 0 : state.player.y - Math.floor(count / 2)) + row;
    if (
      x < 0 ||
      y < 0 ||
      x >= rules.mapWidth ||
      y >= rules.mapHeight ||
      !state.revealed[`${x},${y}`]
    )
      return null;
    const tile = state.map[`${x},${y}`];
    return tile
      ? {
          tile,
          x,
          y,
          clientX: rect.left + (originX + (column + 0.5) * tileSize) * rect.width / viewWidth,
          clientY: rect.top + (originY + (row + 0.5) * tileSize) * rect.height / viewHeight,
        }
      : null;
  }
  return { load, resize, render, imageFor, previewFor, tileAtPoint, cellBounds, adjustView, followPlayer, get view(){return {zoom:cameraZoom,tileSize};} };
}
