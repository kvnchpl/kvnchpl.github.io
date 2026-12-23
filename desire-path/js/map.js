const pathStyle = {
  opacity: 0.64,
  weight: 1.5,
};

const dimensionColors = {
  place: "#bbbbbb",
  time: "#ff7770",
  feeling: "#ffd45a",
  knowing: "#729dff",
  "feeling+time": "#ff9a54",
  "knowing+time": "#cf93e6",
  "feeling+knowing": "#8acb83",
  "feeling+knowing+time": "#b5b5b5",
  all: "#ffffff",
  neutral: "#969696",
};

export function activePathColor(dimensions) {
  if (["place", "time", "feeling", "knowing"].every((dimension) => dimensions.includes(dimension))) {
    return dimensionColors.all;
  }
  const chromaticDimensions = dimensions.filter((dimension) => dimension !== "place").sort();
  return dimensionColors[chromaticDimensions.join("+")] || dimensionColors.place;
}

export function dimensionalPathColor(dimensions) {
  return dimensions.length ? activePathColor(dimensions) : dimensionColors.neutral;
}

function addArrowheads(polyline, { color, start = false, end = false, opacity = 0.8 }) {
  polyline.on("add", () => {
    const path = polyline.getElement();
    const svg = path?.ownerSVGElement;
    if (!path || !svg) return;

    const markerId = `path-arrow-${color.slice(1)}-${String(opacity).replace(".", "-")}`;
    let marker = svg.querySelector(`#${markerId}`);
    if (!marker) {
      let definitions = svg.querySelector("defs");
      if (!definitions) {
        definitions = document.createElementNS("http://www.w3.org/2000/svg", "defs");
        svg.prepend(definitions);
      }
      marker = document.createElementNS("http://www.w3.org/2000/svg", "marker");
      marker.setAttribute("id", markerId);
      marker.setAttribute("viewBox", "0 0 8 8");
      marker.setAttribute("refX", "14");
      marker.setAttribute("refY", "4");
      marker.setAttribute("markerWidth", "8");
      marker.setAttribute("markerHeight", "8");
      marker.setAttribute("markerUnits", "userSpaceOnUse");
      marker.setAttribute("orient", "auto-start-reverse");
      const arrow = document.createElementNS("http://www.w3.org/2000/svg", "path");
      arrow.setAttribute("d", "M0 0 L8 4 L0 8 Z");
      arrow.setAttribute("fill", color);
      arrow.setAttribute("fill-opacity", String(opacity));
      marker.append(arrow);
      definitions.append(marker);
    }

    if (start) path.setAttribute("marker-start", `url(#${markerId})`);
    if (end) path.setAttribute("marker-end", `url(#${markerId})`);
  });
}

function markerIcon(kind) {
  const hitArea = kind === "current" ? 44 : kind === "reachable" ? 40 : 16;
  return L.divIcon({
    className: `encounter-marker encounter-marker--${kind}`,
    html: "<span aria-hidden=\"true\"></span>",
    iconSize: [hitArea, hitArea],
    iconAnchor: [hitArea / 2, hitArea / 2],
  });
}

function addNodeId(marker, id, visible, layer) {
  if (!visible) return;
  L.tooltip({
    className: "node-id",
    direction: "top",
    offset: [0, -8],
    permanent: true,
    interactive: false,
  }).setLatLng(marker.getLatLng()).setContent(id).addTo(layer);
}

function bindEncounterPreview(marker, text) {
  marker.bindTooltip(text, {
    className: "encounter-preview",
    direction: "top",
    offset: [0, -12],
    opacity: 1,
  });
}

// Use the closest copy of a longitude, rather than spanning the entire map
// when two encounters sit on opposite sides of the antimeridian.
export function longitudeNear(longitude, reference) {
  return reference + ((longitude - reference + 180) % 360 + 360) % 360 - 180;
}

export function createEncounterMap(element, settings, onNavigate, onWarning = () => {}, onResetAvailabilityChange = () => {}) {
  element.querySelector(".map-fallback")?.remove();
  // Geographic projection keeps the full latitude range (including the poles).
  const map = L.map(element, {
    crs: L.CRS.EPSG4326,
    zoomControl: false,
    attributionControl: false,
    minZoom: -2,
    zoomSnap: 0.25,
    zoomDelta: 0.5,
    maxZoom: settings.map.maximum_zoom,
    maxBounds: [[-90, -540], [90, 540]],
    maxBoundsViscosity: 0.85,
  });

  // Three lightweight vector copies cover the central world and its neighbors.
  // Keep coastline geometry in one non-interactive path per copy, not a layer
  // per line. The existing local detail replaces the coarse layer near NYC.
  const coastPane = map.createPane("coastline");
  coastPane.style.zIndex = "350";
  coastPane.style.pointerEvents = "none";
  let worldCoast = null;
  let localCoast = null;
  let mapReady = false;
  const coastlineOptions = { pane: "coastline", interactive: false, color: "#999999", opacity: 0.44, weight: 0.8 };

  function coastlineLayer(geojson) {
    const lines = geojson.features.flatMap(({geometry}) =>
      geometry.type === "MultiLineString" ? geometry.coordinates : [geometry.coordinates]
    );
    return L.layerGroup([-360, 0, 360].map(offset => L.polyline(
      lines.map(line => line.map(([longitude, latitude]) => [latitude, longitude + offset])),
      coastlineOptions,
    )));
  }

  function updateCoastline() {
    if (!mapReady) return;
    const center = map.getCenter();
    const longitude = longitudeNear(center.lng, 0);
    const showLocal = localCoast && map.getZoom() >= 8 &&
      center.lat >= 40 && center.lat <= 41.32 && longitude >= -74.3 && longitude <= -72.5;
    if (worldCoast) {
      if (showLocal && map.hasLayer(worldCoast)) worldCoast.remove();
      else if (!showLocal && !map.hasLayer(worldCoast)) worldCoast.addTo(map);
    }
    if (localCoast) {
      if (showLocal && !map.hasLayer(localCoast)) localCoast.addTo(map);
      else if (!showLocal && map.hasLayer(localCoast)) localCoast.remove();
    }
  }

  async function loadCoastline(path, local) {
    try {
      const response = await fetch(path);
      if (!response.ok) throw new Error("Could not load the coastline");
      const coastline = coastlineLayer(await response.json());
      if (local) localCoast = coastline;
      else worldCoast = coastline;
      updateCoastline();
    } catch (error) {
      console.warn(error);
      onWarning("The coastline could not be loaded; encounter paths remain available.");
    }
  }
  loadCoastline(settings.map.world_coastline, false);
  loadCoastline(settings.map.coastline, true);
  map.whenReady(() => { mapReady = true; updateCoastline(); });
  // During a camera flight, switch scale at the threshold rather than
  // retaining the tiny NYC outline until the final moveend.
  map.on("move zoom", updateCoastline);
  const layer = L.layerGroup().addTo(map);
  const supportsHover = window.matchMedia("(hover: hover) and (pointer: fine)").matches;
  let touchPreviewMarker = null;
  let visibleBounds = null;
  let autoFitting = false;
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

  function paddedVisibleBounds() {
    // Smaller relative padding for continental/world-scale neighborhoods
    // keeps the fitted region readable without frequently showing repeat worlds.
    const span = Math.max(visibleBounds.getEast() - visibleBounds.getWest(),
      visibleBounds.getNorth() - visibleBounds.getSouth());
    return visibleBounds.pad(span >= 70 ? 0.08 : 0.28);
  }

  function resetViewIsAvailable() {
    if (!visibleBounds?.isValid()) return false;
    const paddedBounds = paddedVisibleBounds();
    const targetZoom = Math.min(map.getBoundsZoom(paddedBounds), 11);
    const zoomDifference = Math.abs(map.getZoom() - targetZoom);
    const centerOffset = map
      .latLngToContainerPoint(map.getCenter())
      .distanceTo(map.latLngToContainerPoint(paddedBounds.getCenter()));
    return zoomDifference >= 0.5 || centerOffset > 64;
  }

  function updateResetAvailability() {
    onResetAvailabilityChange(!autoFitting && resetViewIsAvailable());
  }

  function fitVisibleBounds(animate = true) {
    if (!visibleBounds?.isValid()) return;
    const bounds = paddedVisibleBounds();
    const canAnimate = animate && mapReady && !reducedMotion.matches;
    const zoom = mapReady ? Math.min(map.getBoundsZoom(bounds), 11) : null;
    const alreadyFitted = mapReady && Math.abs(map.getZoom() - zoom) < 0.01 &&
      map.latLngToContainerPoint(map.getCenter()).distanceTo(map.latLngToContainerPoint(bounds.getCenter())) < 1;
    if (canAnimate && !alreadyFitted) {
      autoFitting = true;
      onResetAvailabilityChange(false);
      map.flyToBounds(bounds, { maxZoom: 11, duration: 0.65 });
    } else {
      autoFitting = false;
      map.fitBounds(bounds, { maxZoom: 11, animate: false });
      updateResetAvailability();
    }
  }

  map.on("moveend", () => {
    autoFitting = false;
    updateResetAvailability();
  });
  map.on("zoomend", updateResetAvailability);
  map.on("dragstart", () => { autoFitting = false; });

  // Layout changes (including the Explore disclosure) resize the map without
  // necessarily resizing the window. Refit using its actual new dimensions.
  let mapWidth = element.clientWidth;
  let mapHeight = element.clientHeight;
  if (typeof ResizeObserver !== "undefined") {
    new ResizeObserver(() => {
      const width = element.clientWidth, height = element.clientHeight;
      if (width === mapWidth && height === mapHeight) return;
      mapWidth = width;
      mapHeight = height;
      if (!mapReady || !width || !height) return;
      map.stop();
      autoFitting = false;
      map.invalidateSize({ pan: false, animate: false });
      fitVisibleBounds(false);
    }).observe(element);
  }

  map.on("click", () => {
    touchPreviewMarker?.closeTooltip();
    touchPreviewMarker = null;
  });

  function render(current, neighbors, encounterById, options = {}) {
    // A quick second traversal supersedes the previous camera flight.
    if (mapReady) map.stop();
    autoFitting = false;
    layer.clearLayers();
    touchPreviewMarker = null;
    const color = activePathColor(options.dimensions || []);
    element.style.setProperty("--active-path-color", color);
    // Stay in the nearest displayed world copy during a trans-Pacific
    // flight, unless that copy is too far outside the available coastline.
    const canonicalLongitude = current.place[0];
    const nearbyLongitude = mapReady ? longitudeNear(canonicalLongitude, map.getCenter().lng) : canonicalLongitude;
    const centerLongitude = Math.abs(nearbyLongitude) <= 360 ? nearbyLongitude : canonicalLongitude;
    const coordinate = encounter => L.latLng(encounter.place[1], longitudeNear(encounter.place[0], centerLongitude));
    const currentLatLng = coordinate(current);
    // Debug/traversed paths can cross the seam between the displayed copies.
    // Draw both visible halves in this case, each with the shorter longitude span.
    function pathSegments(left, right) {
      const a = coordinate(left), b = coordinate(right);
      const nearB = longitudeNear(b.lng, a.lng);
      if (Math.abs(nearB - b.lng) < 1e-8) return [[a, b]];
      const offset = b.lng - nearB;
      return [[a, L.latLng(b.lat, nearB)], [L.latLng(a.lat, a.lng + offset), b]];
    }
    const visibleLatLngs = [currentLatLng];
    const visibleIds = new Set([current.id, ...neighbors.map(({ id }) => id)]);

    if (options.showTraversedPaths) {
      options.traversedPaths.forEach(({ a, b }) => {
        const left = encounterById.get(a);
        const right = encounterById.get(b);
        L.polyline(pathSegments(left, right), {
          color: dimensionColors.neutral,
          dashArray: "3 6",
          interactive: false,
          opacity: 0.46,
          weight: 1.2,
        }).addTo(layer);
      });
    }

    if (options.showAllPaths) {
      options.allPaths.forEach((pair) => {
        const { a, b } = pair;
        const left = encounterById.get(a);
        const right = encounterById.get(b);
        const pathColor = dimensionalPathColor(pair.near);
        const debuggingPath = L.polyline(
          pathSegments(left, right),
          { color: pathColor, opacity: 0.32, weight: 0.9, interactive: false },
        );
        addArrowheads(debuggingPath, {
          color: pathColor,
          start: pair.b_to_a,
          end: pair.a_to_b,
          opacity: 0.68,
        });
        debuggingPath.addTo(layer);
      });
    }

    if (options.showAllNodes || options.showAllPaths || options.showTraversedPaths) {
      const contextIds = options.showAllNodes || options.showAllPaths
        ? [...encounterById.keys()]
        : new Set(options.traversedPaths.flatMap(({ a, b }) => [a, b]));
      contextIds.forEach((id) => {
        const encounter = encounterById.get(id);
        const latLng = coordinate(encounter);
        visibleLatLngs.push(latLng);
        if (visibleIds.has(id)) return;
        const marker = L.marker(latLng, {
          icon: markerIcon("context"),
          interactive: false,
          keyboard: false,
          alt: "",
        }).addTo(layer);
        addNodeId(marker, id, options.showNodeIds, layer);
      });
    }

    neighbors.forEach(({ id, bridge }) => {
      const neighbor = encounterById.get(id);
      const latLng = coordinate(neighbor);
      visibleLatLngs.push(latLng);
      const visiblePath = L.polyline(
        [currentLatLng, latLng],
        { ...pathStyle, color, dashArray: bridge ? "4 5" : null, className: "encounter-path" },
      );
      addArrowheads(visiblePath, { color, end: true });
      visiblePath.addTo(layer);
      const marker = L.marker(latLng, {
        icon: markerIcon("reachable"),
        keyboard: true,
        alt: neighbor.title.toUpperCase(),
      });
      bindEncounterPreview(marker, neighbor.title.toUpperCase());
      marker.on("click", () => {
        if (!supportsHover && touchPreviewMarker !== marker) {
          touchPreviewMarker?.closeTooltip();
          marker.openTooltip();
          touchPreviewMarker = marker;
          return;
        }
        touchPreviewMarker = null;
        onNavigate(id);
      });
      marker.addTo(layer);
      addNodeId(marker, id, options.showNodeIds, layer);
    });

    const currentMarker = L.marker(currentLatLng, {
      icon: markerIcon("current"),
      keyboard: true,
      alt: `current: ${current.title.toUpperCase()}`,
      zIndexOffset: 1000,
    }).addTo(layer);
    bindEncounterPreview(currentMarker, current.title.toUpperCase());
    currentMarker.on("click", () => {
      if (supportsHover) return;
      touchPreviewMarker?.closeTooltip();
      currentMarker.openTooltip();
      touchPreviewMarker = currentMarker;
    });
    addNodeId(currentMarker, current.id, options.showNodeIds, layer);

    const bounds = L.latLngBounds(visibleLatLngs);
    const changed = !visibleBounds || !visibleBounds.equals(bounds);
    visibleBounds = bounds;
    // Always refit on arrival, even when the next neighborhood has identical
    // bounds. Dimension/context changes still refit when their extent changes.
    const longWrap = mapReady && Math.abs(centerLongitude - map.getCenter().lng) > 180;
    if (options.resetOnArrival || changed) fitVisibleBounds(!longWrap);
    updateResetAvailability();
  }

  function resetView() {
    if (mapReady) map.stop();
    fitVisibleBounds();
  }

  return { render, resetView };
}
