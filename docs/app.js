let IMG_W = 3734;
let IMG_H = 5600;
let bounds = [[0, 0], [IMG_H, IMG_W]];
const STORAGE_MARKER_ZOOM_ANIMATION = "buzmap_marker_zoom_animation_v1";
const STORAGE_MARKER_CLUSTERING = "buzmap_marker_clustering_v1";
const STORAGE_POINT_MOVE_ENABLED = "buzmap_point_move_enabled_v1";
let markerZoomAnimationEnabled = true;
let markerClusteringEnabled = false;
try { markerClusteringEnabled = localStorage.getItem(STORAGE_MARKER_CLUSTERING) === "1"; } catch {}
let pointMoveEnabled = false;
try { pointMoveEnabled = localStorage.getItem(STORAGE_POINT_MOVE_ENABLED) === "1"; } catch {}
try {
  markerZoomAnimationEnabled = localStorage.getItem(STORAGE_MARKER_ZOOM_ANIMATION) !== "0";
} catch {}

const map = L.map("map", {
  crs: L.CRS.Simple,
  minZoom: -2,
  maxZoom: 4,
  zoomControl: false,
  attributionControl: false,
  preferCanvas: true,
  markerZoomAnimation: markerZoomAnimationEnabled
});
L.control.zoom({ position: "bottomright" }).addTo(map);

let $markerAnimationToggle = null;
let $markerClusteringToggle = null;

function updateMarkerClusteringToggle() {
  if (!$markerClusteringToggle) return;
  const state = markerClusteringEnabled ? "включена" : "выключена";
  $markerClusteringToggle.setAttribute("aria-pressed", String(markerClusteringEnabled));
  $markerClusteringToggle.setAttribute("aria-label", `Группировка меток ${state}. Нажмите, чтобы ${markerClusteringEnabled ? "выключить" : "включить"}.`);
  $markerClusteringToggle.title = `Группировка близких меток одной категории: ${state}.`;
  $markerClusteringToggle.classList.toggle("buzmapZoomMotion__button--active", markerClusteringEnabled);
  const stateLabel = $markerClusteringToggle.querySelector(".buzmapZoomMotion__state");
  if (stateLabel) stateLabel.textContent = markerClusteringEnabled ? "Вкл." : "Выкл.";
}

function setMarkerClustering(enabled) {
  markerClusteringEnabled = !!enabled;
  try { localStorage.setItem(STORAGE_MARKER_CLUSTERING, markerClusteringEnabled ? "1" : "0"); } catch {}
  updateMarkerClusteringToggle();
  schedulePointCanvasDraw();
}

function updateMarkerAnimationToggle() {
  if (!$markerAnimationToggle) return;
  const state = markerZoomAnimationEnabled ? "включена" : "выключена";
  $markerAnimationToggle.setAttribute("aria-pressed", String(markerZoomAnimationEnabled));
  $markerAnimationToggle.setAttribute("aria-label", `Анимация иконок при зуме ${state}. Нажмите, чтобы ${markerZoomAnimationEnabled ? "выключить" : "включить"}.`);
  $markerAnimationToggle.title = `Анимация иконок при увеличении и уменьшении: ${state}.`;
  $markerAnimationToggle.classList.toggle("buzmapZoomMotion__button--active", markerZoomAnimationEnabled);
  const stateLabel = $markerAnimationToggle.querySelector(".buzmapZoomMotion__state");
  if (stateLabel) stateLabel.textContent = markerZoomAnimationEnabled ? "Вкл." : "Выкл.";
}

function setMarkerZoomAnimation(enabled) {
  markerZoomAnimationEnabled = !!enabled;
  map.options.markerZoomAnimation = markerZoomAnimationEnabled;
  const markerPane = map.getPane("markerPane");
  if (markerPane) {
    L.DomUtil.removeClass(markerPane, "leaflet-zoom-hide");
    if (!markerZoomAnimationEnabled) L.DomUtil.addClass(markerPane, "leaflet-zoom-hide");
  }
  L.DomUtil.removeClass(pointCanvas, "leaflet-zoom-animated");
  L.DomUtil.removeClass(pointCanvas, "leaflet-zoom-hide");
  L.DomUtil.addClass(pointCanvas, markerZoomAnimationEnabled ? "leaflet-zoom-animated" : "leaflet-zoom-hide");
  const proposalMarkerIcon = proposalMoveMarker?.getElement();
  if (proposalMarkerIcon) {
    L.DomUtil.removeClass(proposalMarkerIcon, "leaflet-zoom-animated");
    L.DomUtil.removeClass(proposalMarkerIcon, "leaflet-zoom-hide");
    L.DomUtil.addClass(proposalMarkerIcon, markerZoomAnimationEnabled ? "leaflet-zoom-animated" : "leaflet-zoom-hide");
  }
  try {
    localStorage.setItem(STORAGE_MARKER_ZOOM_ANIMATION, markerZoomAnimationEnabled ? "1" : "0");
  } catch {}
  updateMarkerAnimationToggle();
}

const markerZoomMotionControl = L.control({ position: "bottomright" });
markerZoomMotionControl.onAdd = () => {
  const container = L.DomUtil.create("div", "buzmapZoomMotion leaflet-bar");
  $markerAnimationToggle = L.DomUtil.create("button", "buzmapZoomMotion__button", container);
  $markerAnimationToggle.type = "button";
  $markerAnimationToggle.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 3v18m-4-3 4 3 4-3M17 21V3m-4 3 4-3 4 3"/></svg><span class="buzmapZoomMotion__label">Анимация меток</span><span class="buzmapZoomMotion__state"></span>`;
  $markerAnimationToggle.addEventListener("click", () => setMarkerZoomAnimation(!markerZoomAnimationEnabled));
  $markerClusteringToggle = L.DomUtil.create("button", "buzmapZoomMotion__button", container);
  $markerClusteringToggle.type = "button";
  $markerClusteringToggle.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="7" cy="7" r="3"/><circle cx="17" cy="7" r="3"/><circle cx="12" cy="17" r="3"/><path d="M9.5 9 11 14m3.5-5L13 14"/></svg><span class="buzmapZoomMotion__label">Группировать метки</span><span class="buzmapZoomMotion__state"></span>`;
  $markerClusteringToggle.addEventListener("click", () => setMarkerClustering(!markerClusteringEnabled));
  L.DomEvent.disableClickPropagation(container);
  L.DomEvent.disableScrollPropagation(container);
  updateMarkerAnimationToggle();
  updateMarkerClusteringToggle();
  return container;
};
markerZoomMotionControl.addTo(map);


map.getContainer().style.background = "#0b0e16";

let mapOverlay = L.imageOverlay("map.webp", bounds, { interactive: false }).addTo(map);
map.fitBounds(bounds);

const DEFAULT_ZONE_CATEGORY = { id: "resource-zones", name: "Зоны сбора", color: "#d69a36" };
let zoneCategories = [{ ...DEFAULT_ZONE_CATEGORY }];
let zoneGroups = [];
let zoneGroupTransform = null;
let zoneDraftGroupId = "";
let zoneDraftEditZoneId = "";

function getZoneGroup(zone) {
  return zone?.groupId ? zoneGroups.find(group => group.id === zone.groupId) || null : null;
}
function getZoneCategoryId(zone) {
  const group = getZoneGroup(zone); return group ? group.categoryId : (zone?.categoryId || "");
}
function getZoneColor(zone) {
  return getZoneGroup(zone)?.color || zone?.color || DEFAULT_ZONE_CATEGORY.color;
}
function getZoneIconPath(zone) {
  const group = getZoneGroup(zone);
  if (group?.iconMode === "none") return "";
  const path = categoryMeta?.[getZoneCategoryId(zone)]?.icon || "";
  return assetCache.get(path) || (path.startsWith("custom-icon:") ? "" : path);
}
function buildZoneGroupSelect(id, selectedId = "") {
  return `<select class="field" id="${esc(id)}"><option value="">Без папки</option>${zoneGroups.map(group => `<option value="${esc(group.id)}" ${group.id === selectedId ? "selected" : ""}>${esc(group.name)}</option>`).join("")}</select>`;
}
function parseZoneResources(value) {
  return [...new Set(String(value || "").split(/[\n;,]+/).map(item => item.trim().replace(/\s+/g, " ").slice(0, 80)).filter(Boolean))].slice(0, 50);
}

let mapZones = [];
let zoneDrawMode = false;
let zoneDraftPoints = [];
let zoneEditingId = null;
let zoneEditingOriginal = null;
let zoneAppendMode = false;
let zoneAppendAddedCount = 0;
let zoneReturnToManagerOnFinish = false;
let collapsedZoneGroupIds = new Set();
let zoneEditHandlesLayer = L.layerGroup().addTo(map);
let zoneLayer = L.layerGroup().addTo(map);
let zonePolygonLayers = new Map();
let zoneDraftLayer = L.layerGroup().addTo(map);

function isZoneOwner() {
  return currentRole === "owner";
}

function getMapZoneCategoryOptions() {
  const ids = [...new Set([
    ...(Array.isArray(categoryOrder) ? categoryOrder : []),
    ...Object.keys(categoryMeta || {}),
    ...(Array.isArray(rawPoints) ? rawPoints.map(point => point.category) : [])
  ])].filter(category => typeof category === "string" && category && category !== "other");
  return ids.map(id => ({ id, name: getCategoryTitle(id) || id }));
}

function getMapZoneCategoryName(categoryId) {
  return getMapZoneCategoryOptions().find(category => category.id === categoryId)?.name
    || (categoryId ? "Категория удалена" : "Не привязана — показывается всегда");
}

function buildMapZoneCategorySelect(id, selectedId = "", allowUnassigned = false) {
  const categories = getMapZoneCategoryOptions();
  const placeholder = allowUnassigned
    ? `<option value="" ${selectedId ? "" : "selected"}>Не привязана — показывать всегда</option>`
    : `<option value="" disabled ${selectedId ? "" : "selected"}>Выберите категорию карты</option>`;
  return `<select class="field" id="${esc(id)}" ${allowUnassigned ? "" : "required"}>
    ${placeholder}
    ${categories.map(category => `<option value="${esc(category.id)}" ${category.id === selectedId ? "selected" : ""}>${esc(category.name)}</option>`).join("")}
  </select>`;
}

function normalizeZoneData(payload) {
  // Retain legacy zone-category definitions while migrating the editor to groups.
  const legacyCategories = Array.isArray(payload?.categories)
    ? payload.categories.filter(item =>
        item && typeof item.id === "string" && typeof item.name === "string" &&
        /^#[0-9a-f]{6}$/i.test(item.color || "")
      )
    : [];
  zoneCategories = legacyCategories.length ? legacyCategories : [{ ...DEFAULT_ZONE_CATEGORY }];
  const validMapCategoryIds = new Set(getMapZoneCategoryOptions().map(category => category.id));
  zoneGroups = (Array.isArray(payload?.groups) ? payload.groups : []).filter(group =>
    group && typeof group.id === "string" && typeof group.name === "string"
  ).map(group => ({
    id: group.id,
    name: String(group.name).slice(0, 100),
    categoryId: validMapCategoryIds.has(group.categoryId) ? group.categoryId : "",
    color: /^#[0-9a-f]{6}$/i.test(group.color || "") ? group.color : DEFAULT_ZONE_CATEGORY.color,
    iconMode: group.iconMode === "none" ? "none" : "category",
    description: String(group.description || "").slice(0, 1000),
    resources: parseZoneResources(Array.isArray(group.resources) ? group.resources.join("\n") : ""),
    editorNotes: String(group.editorNotes || "").slice(0, 2000)
  }));
  const validGroupIds = new Set(zoneGroups.map(group => group.id));
  mapZones = (Array.isArray(payload?.zones) ? payload.zones : []).filter(zone =>
    zone && typeof zone.id === "string" && typeof zone.name === "string" &&
    Array.isArray(zone.points) && zone.points.length >= 3 &&
    zone.points.every(point => Number.isFinite(Number(point.x)) && Number.isFinite(Number(point.y)))
  ).map(zone => ({
    id: zone.id,
    name: String(zone.name).slice(0, 100),
    description: String(zone.description || "").slice(0, 1000),
    resources: parseZoneResources(Array.isArray(zone.resources) ? zone.resources.join("\n") : ""),
    editorNotes: String(zone.editorNotes || "").slice(0, 2000),
    groupId: validGroupIds.has(zone.groupId) ? zone.groupId : "",
    categoryId: validMapCategoryIds.has(zone.categoryId) ? zone.categoryId : "",
    color: /^#[0-9a-f]{6}$/i.test(zone.color || "") ? zone.color : DEFAULT_ZONE_CATEGORY.color,
    points: zone.points.map(point => ({ x: Number(point.x), y: Number(point.y) }))
  }));
}

async function loadMapZones() {
  if (!supabaseClient) return;
  const { data, error } = await supabaseClient.from("map_zones").select("payload").eq("id", "main").maybeSingle();
  if (error) {
    console.warn("Не удалось загрузить зоны карты:", error.message);
    return;
  }
  normalizeZoneData(data?.payload || {});
  renderMapZones();
}

async function saveMapZones() {
  if (!supabaseClient || !isZoneOwner() || !isAdmin) throw new Error("Редактировать зоны может только владелец карты в режиме редактора.");
  const payload = { categories: zoneCategories, groups: zoneGroups, zones: mapZones };
  const { error } = await supabaseClient.from("map_zones").upsert({
    id: "main", payload, updated_at: new Date().toISOString(), updated_by: currentUser.id
  }, { onConflict: "id" });
  if (error) throw error;
}

function syncMapZoneCategoryVisibility() {
  for (const zone of mapZones) {
    const polygon = zonePolygonLayers.get(zone.id);
    if (!polygon) continue;
    const categoryId = getZoneCategoryId(zone);
    const shouldBeVisible = !categoryId || enabledCategories.has(categoryId);
    const isVisible = zoneLayer.hasLayer(polygon);
    if (shouldBeVisible && !isVisible) zoneLayer.addLayer(polygon);
    else if (!shouldBeVisible && isVisible) zoneLayer.removeLayer(polygon);
  }
}
function renderMapZones() {
  zoneLayer.clearLayers();
  zonePolygonLayers.clear();
  for (const zone of mapZones) {
    const group = getZoneGroup(zone);
    const color = getZoneColor(zone);
    const polygon = L.polygon(zone.points.map(point => [point.y, point.x]), {
      color, weight: 2.5, opacity: 0.95, fillColor: color, fillOpacity: 0.2, interactive: true
    });
    const iconPath = getZoneIconPath(zone);
    const iconHtml = iconPath ? `<img class="zonePopup__icon" src="${esc(iconPath)}" alt="">` : "";
    const resources = [...new Set([...(group?.resources || []), ...(zone.resources || [])])];
    const resourcesHtml = resources.length
      ? `<div class="zonePopup__resources"><span>Добывается:</span>${resources.map(item => `<em>${esc(item)}</em>`).join("")}</div>` : "";
    const groupDescription = group?.description
      ? `<div class="zonePopup__description">${esc(group.description).replace(/\r?\n/g, "<br>")}</div>` : "";
    const zoneDescription = zone.description
      ? `<div class="zonePopup__description">${esc(zone.description).replace(/\r?\n/g, "<br>")}</div>` : "";
    polygon.bindPopup(`<div class="zonePopup">${iconHtml}<strong class="zonePopup__title">${esc(zone.name)}</strong>${resourcesHtml}${groupDescription}${zoneDescription}</div>`);
    polygon.on("contextmenu", event => {
      if (!isZoneOwner() || !isAdmin) return;
      if (event.originalEvent) {
        L.DomEvent.preventDefault(event.originalEvent);
        L.DomEvent.stopPropagation(event.originalEvent);
      }
      openZoneContextMenu(zone.id);
    });
    const zoneLayers = [polygon];
    if (iconPath) {
      const center = {
        x: zone.points.reduce((sum, point) => sum + point.x, 0) / zone.points.length,
        y: zone.points.reduce((sum, point) => sum + point.y, 0) / zone.points.length
      };
      zoneLayers.push(L.marker([center.y, center.x], {
        icon: L.divIcon({
          className: "zoneMapIcon",
          html: '<img src="' + esc(iconPath) + '" alt="">',
          iconSize: [30, 30],
          iconAnchor: [15, 15]
        }),
        interactive: false,
        keyboard: false,
        zIndexOffset: 180
      }));
    }
    zonePolygonLayers.set(zone.id, L.layerGroup(zoneLayers));
  }
  syncMapZoneCategoryVisibility();
}

function redrawZoneDraft() {
  zoneDraftLayer.clearLayers();
  if (zoneDraftPoints.length >= 2) {
    L.polyline(zoneDraftPoints.map(point => [point.y, point.x]), { color: "#f0b64b", weight: 3, dashArray: "8 7" }).addTo(zoneDraftLayer);
  }
  for (const point of zoneDraftPoints) {
    L.circleMarker([point.y, point.x], { radius: 5, color: "#fff", weight: 2, fillColor: "#d69a36", fillOpacity: 1 }).addTo(zoneDraftLayer);
  }
}


function resetZoneEditToolbar() {
  if ($zoneDrawToolbar) {
    $zoneDrawToolbar.hidden = true;
    const label = $zoneDrawToolbar.querySelector("span");
    if (label) label.textContent = "Отмечайте вершины границы зоны";
    if ($finishZoneDrawBtn) $finishZoneDrawBtn.textContent = "Завершить";
  }
  map.getContainer().style.cursor = "";
}


function stopZoneDrawing() {
  if (zoneEditingId && zoneEditingOriginal) {
    const zone = mapZones.find(item => item.id === zoneEditingId);
    if (zone) zone.points = zoneEditingOriginal.map(point => ({ ...point }));
  }
  if (zoneGroupTransform) {
    zoneGroupTransform.originals.forEach(original => {
      const zone = mapZones.find(item => item.id === original.id);
      if (zone) zone.points = original.points.map(point => ({ ...point }));
    });
  }
  zoneEditingId = null;
  zoneEditingOriginal = null;
  zoneGroupTransform = null;
  zoneAppendMode = false;
  zoneAppendAddedCount = 0;
  zoneReturnToManagerOnFinish = false;
  zoneEditHandlesLayer.clearLayers();
  zoneDrawMode = false;
  zoneDraftGroupId = "";
  zoneDraftEditZoneId = "";
  zoneDraftPoints = [];
  zoneDraftLayer.clearLayers();
  resetZoneEditToolbar();
  renderMapZones();
}

function showZoneEditToolbar(message, buttonLabel) {
  if ($zoneDrawToolbar) {
    $zoneDrawToolbar.hidden = false;
    const label = $zoneDrawToolbar.querySelector("span");
    if (label) label.textContent = message;
    if ($finishZoneDrawBtn) $finishZoneDrawBtn.textContent = buttonLabel;
  }
}

function startZoneGeometryEdit(zoneId, returnToManager = true) {
  if (!isZoneOwner() || !isAdmin) return;
  const zone = mapZones.find(item => item.id === zoneId);
  if (!zone) return;
  closeModal();
  zoneEditingId = zone.id;
  zoneEditingOriginal = zone.points.map(point => ({ ...point }));
  zoneAppendMode = false;
  zoneAppendAddedCount = 0;
  zoneReturnToManagerOnFinish = returnToManager;
  showZoneEditToolbar("Перетаскивайте белые точки, чтобы изменить контур зоны", "Сохранить контур");
  zoneEditHandlesLayer.clearLayers();
  zone.points.forEach((point, index) => {
    const handle = L.marker([point.y, point.x], {
      draggable: true,
      icon: L.divIcon({ className: "zoneVertexHandle", html: "<span></span>", iconSize: [20, 20], iconAnchor: [10, 10] })
    }).addTo(zoneEditHandlesLayer);
    handle.on("drag", event => {
      const latlng = event.target.getLatLng();
      zone.points[index] = { x: Number(latlng.lng.toFixed(2)), y: Number(latlng.lat.toFixed(2)) };
      renderMapZones();
    });
    handle.on("dragend", event => {
      const latlng = event.target.getLatLng();
      zone.points[index] = { x: Number(latlng.lng.toFixed(2)), y: Number(latlng.lat.toFixed(2)) };
      renderMapZones();
    });
  });
  map.getContainer().style.cursor = "grab";
}

function findNearestZoneSegment(points, candidate) {
  let nearestIndex = 0;
  let nearestDistance = Infinity;
  for (let index = 0; index < points.length; index += 1) {
    const a = points[index];
    const b = points[(index + 1) % points.length];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const lengthSquared = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((candidate.x - a.x) * dx + (candidate.y - a.y) * dy) / lengthSquared));
    const projectedX = a.x + t * dx;
    const projectedY = a.y + t * dy;
    const distance = (candidate.x - projectedX) ** 2 + (candidate.y - projectedY) ** 2;
    if (distance < nearestDistance) {
      nearestDistance = distance;
      nearestIndex = index;
    }
  }
  return nearestIndex;
}

function insertZoneVertex(zone, candidate) {
  if (!zone || !Array.isArray(zone.points) || zone.points.length < 3) return -1;
  if (zone.points.length >= 100) {
    alert("В одной зоне можно разместить не более 100 вершин.");
    return -1;
  }
  const index = findNearestZoneSegment(zone.points, candidate);
  zone.points.splice(index + 1, 0, {
    x: Number(candidate.x.toFixed(2)),
    y: Number(candidate.y.toFixed(2))
  });
  return index + 1;
}

function startZoneAppendPoints(zoneId, returnToManager = false) {
  if (!isZoneOwner() || !isAdmin) return;
  const zone = mapZones.find(item => item.id === zoneId);
  if (!zone) return;
  closeModal();
  zoneEditingId = zone.id;
  zoneEditingOriginal = zone.points.map(point => ({ ...point }));
  zoneAppendMode = true;
  zoneAppendAddedCount = 0;
  zoneReturnToManagerOnFinish = returnToManager;
  zoneEditHandlesLayer.clearLayers();
  zone.points.forEach(point => {
    L.circleMarker([point.y, point.x], {
      radius: 3, color: "#fff", weight: 1.5, fillColor: "#d69a36", fillOpacity: 1, interactive: false
    }).addTo(zoneEditHandlesLayer);
  });
  showZoneEditToolbar("Кликайте рядом с границей зоны, чтобы добавить вершины (" + zone.points.length + " точек)", "Сохранить контур");
  map.getContainer().style.cursor = "crosshair";
}

function startZoneGeometryTransform(zones, mode, description, returnToManager = false) {
  if (!isZoneOwner() || !isAdmin) return;
  const validZones = zones.filter(Boolean);
  if (!validZones.length) return;
  closeModal();
  const allPoints = validZones.flatMap(zone => zone.points);
  const center = {
    x: allPoints.reduce((sum, point) => sum + point.x, 0) / allPoints.length,
    y: allPoints.reduce((sum, point) => sum + point.y, 0) / allPoints.length
  };
  const farthestPoint = allPoints.reduce((best, point) => {
    const distance = Math.hypot(point.x - center.x, point.y - center.y);
    return distance > best.distance ? { point, distance } : best;
  }, { point: allPoints[0], distance: 0 }).point;
  const anchor = mode === "scale" ? { x: farthestPoint.x, y: farthestPoint.y } : { ...center };
  zoneGroupTransform = {
    mode,
    center,
    anchor,
    initialDistance: Math.max(0.05, Math.hypot(anchor.x - center.x, anchor.y - center.y)),
    originals: validZones.map(zone => ({ id: zone.id, points: zone.points.map(point => ({ ...point })) }))
  };
  zoneReturnToManagerOnFinish = returnToManager;
  showZoneEditToolbar(
    mode === "move"
      ? "Перетаскивайте центральную ручку, чтобы перенести " + description
      : "Тяните ручку от центра наружу или внутрь, чтобы изменить размер " + description,
    "Сохранить"
  );
  zoneEditHandlesLayer.clearLayers();
  const handle = L.marker([anchor.y, anchor.x], {
    draggable: true,
    icon: L.divIcon({
      className: "zoneGroupTransformHandle",
      html: "<span>" + (mode === "move" ? "✥" : "↗") + "</span>",
      iconSize: [38, 38],
      iconAnchor: [19, 19]
    })
  }).addTo(zoneEditHandlesLayer);
  handle.on("drag", event => {
    const current = event.target.getLatLng();
    const transform = zoneGroupTransform;
    if (!transform) return;
    const dx = current.lng - transform.anchor.x;
    const dy = current.lat - transform.anchor.y;
    const distance = Math.hypot(current.lng - transform.center.x, current.lat - transform.center.y);
    const scale = transform.mode === "scale"
      ? Math.max(0.08, Math.min(8, distance / transform.initialDistance))
      : 1;
    transform.originals.forEach(original => {
      const zone = mapZones.find(item => item.id === original.id);
      if (!zone) return;
      zone.points = original.points.map(point => transform.mode === "move"
        ? { x: Number((point.x + dx).toFixed(2)), y: Number((point.y + dy).toFixed(2)) }
        : {
            x: Number((transform.center.x + (point.x - transform.center.x) * scale).toFixed(2)),
            y: Number((transform.center.y + (point.y - transform.center.y) * scale).toFixed(2))
          });
    });
    renderMapZones();
  });
  handle.on("dragend", () => renderMapZones());
  map.getContainer().style.cursor = mode === "move" ? "move" : "nwse-resize";
}

function startZoneGroupTransform(groupId, mode) {
  if (!isZoneOwner() || !isAdmin) return;
  const group = zoneGroups.find(item => item.id === groupId);
  const zones = mapZones.filter(zone => zone.groupId === groupId);
  if (!group || !zones.length) { alert("В папке пока нет участков."); return; }
  startZoneGeometryTransform(zones, mode, "папку «" + group.name + "»", true);
}

function startZoneSingleTransform(zoneId, mode, returnToManager = false) {
  if (!isZoneOwner() || !isAdmin) return;
  const zone = mapZones.find(item => item.id === zoneId);
  if (!zone) return;
  startZoneGeometryTransform([zone], mode, "зону «" + zone.name + "»", returnToManager);
}

function startZoneDrawing(groupId = "", redrawZoneId = "", returnToManager = true) {
  if (!isZoneOwner() || !isAdmin) return;
  closeModal();
  zoneDrawMode = true;
  zoneReturnToManagerOnFinish = returnToManager;
  const redrawZone = mapZones.find(zone => zone.id === redrawZoneId) || null;
  zoneDraftEditZoneId = redrawZone?.id || "";
  zoneDraftGroupId = redrawZone?.groupId || (zoneGroups.some(group => group.id === groupId) ? groupId : "");
  zoneDraftPoints = [];
  zoneDraftLayer.clearLayers();
  if ($zoneDrawToolbar) {
    $zoneDrawToolbar.hidden = false;
    const label = $zoneDrawToolbar.querySelector("span");
    if (label) label.textContent = redrawZone ? "Нарисуйте новый контур зоны" : "Отмечайте вершины границы новой зоны";
    if ($finishZoneDrawBtn) $finishZoneDrawBtn.textContent = "Завершить";
  }
  map.getContainer().style.cursor = "crosshair";
}

function finishZoneDrawing() {
  if (zoneGroupTransform) {
    const transform = zoneGroupTransform;
    const returnToManager = zoneReturnToManagerOnFinish;
    void (async () => {
      try {
        await saveMapZones();
        zoneGroupTransform = null;
        zoneReturnToManagerOnFinish = false;
        zoneEditHandlesLayer.clearLayers();
        resetZoneEditToolbar();
        renderMapZones();
        if (returnToManager) openZonesManager();
      } catch (error) {
        transform.originals.forEach(original => {
          const zone = mapZones.find(item => item.id === original.id);
          if (zone) zone.points = original.points.map(point => ({ ...point }));
        });
        zoneGroupTransform = null;
        zoneReturnToManagerOnFinish = false;
        zoneEditHandlesLayer.clearLayers();
        resetZoneEditToolbar();
        renderMapZones();
        alert("Не удалось сохранить изменение геометрии: " + error.message);
      }
    })();
    return;
  }
  if (zoneEditingId) {
    const returnToManager = zoneReturnToManagerOnFinish;
    void (async () => {
      try {
        await saveMapZones();
        zoneEditingId = null;
        zoneEditingOriginal = null;
        zoneAppendMode = false;
        zoneAppendAddedCount = 0;
        zoneReturnToManagerOnFinish = false;
        zoneEditHandlesLayer.clearLayers();
        resetZoneEditToolbar();
        renderMapZones();
        if (returnToManager) openZonesManager();
      } catch (error) {
        const zone = mapZones.find(item => item.id === zoneEditingId);
        if (zone && zoneEditingOriginal) zone.points = zoneEditingOriginal.map(point => ({ ...point }));
        zoneEditingId = null;
        zoneEditingOriginal = null;
        zoneAppendMode = false;
        zoneAppendAddedCount = 0;
        zoneReturnToManagerOnFinish = false;
        zoneEditHandlesLayer.clearLayers();
        resetZoneEditToolbar();
        renderMapZones();
        alert("Не удалось сохранить контур: " + error.message);
      }
    })();
    return;
  }
  if (!zoneDrawMode || zoneDraftPoints.length < 3) { alert("Для создания зоны поставьте минимум три точки."); return; }
  const points = zoneDraftPoints.map(point => ({ ...point }));
  const draftGroupId = zoneDraftGroupId;
  const redrawZoneId = zoneDraftEditZoneId;
  const returnToManager = zoneReturnToManagerOnFinish;
  stopZoneDrawing();
  if (redrawZoneId) {
    const zone = mapZones.find(item => item.id === redrawZoneId);
    if (!zone) { alert("Исходный участок больше не найден."); return; }
    const previousPoints = zone.points.map(point => ({ ...point }));
    zone.points = points;
    void (async () => {
      try {
        await saveMapZones();
        renderMapZones();
        if (returnToManager) openZonesManager();
      } catch (error) {
        zone.points = previousPoints;
        renderMapZones();
        alert("Не удалось перерисовать участок: " + error.message);
      }
    })();
    return;
  }
  const group = zoneGroups.find(item => item.id === draftGroupId) || null;
  const html = '<div class="formRow"><label for="zoneName">Название участка</label><input class="field" id="zoneName" maxlength="100" placeholder="Например, Северный участок"></div>' +
    '<div class="formRow"><label for="zoneDescription">Описание участка</label><textarea class="field" id="zoneDescription" rows="3" placeholder="Особенности именно этого участка…"></textarea></div>' +
    '<div class="formRow"><label for="zoneResources">Что добывается именно здесь (по одному на строку)</label><textarea class="field" id="zoneResources" rows="3"></textarea></div>' +
    '<div class="formRow"><label for="zoneEditorNotes">Заметки редактора (не отображаются на карте)</label><textarea class="field" id="zoneEditorNotes" rows="2"></textarea></div>' +
    '<div class="formRow"><label for="zoneMapGroup">Папка зон</label>' + buildZoneGroupSelect("zoneMapGroup", draftGroupId) + '</div>' +
    '<div class="formRow"><label for="zoneMapCategory">Категория карты</label>' + buildMapZoneCategorySelect("zoneMapCategory", group?.categoryId || "", true) + '</div>' +
    '<div class="formRow"><label for="zoneColor">Цвет области</label><input id="zoneColor" type="color" value="' + esc(group?.color || DEFAULT_ZONE_CATEGORY.color) + '"></div>' +
    '<div class="modalActions"><button class="btn" id="zoneSaveBtn" type="button">Сохранить зону</button><button class="btn btn--ghost" id="zoneCancelSaveBtn" type="button">Отмена</button></div>';
  openModal("Новая зона", html);
  const gs = document.getElementById("zoneMapGroup"), cs = document.getElementById("zoneMapCategory"), ci = document.getElementById("zoneColor");
  const sync = () => {
    const selected = zoneGroups.find(item => item.id === gs?.value);
    cs.disabled = !!selected; ci.disabled = !!selected;
    if (selected) { cs.value = selected.categoryId || ""; ci.value = selected.color; }
  };
  gs?.addEventListener("change", sync); sync();
  document.getElementById("zoneCancelSaveBtn")?.addEventListener("click", closeModal);
  document.getElementById("zoneSaveBtn")?.addEventListener("click", async () => {
    const name = document.getElementById("zoneName")?.value.trim();
    const selected = zoneGroups.find(item => item.id === gs?.value) || null;
    const categoryId = selected?.categoryId || cs?.value || "";
    if (!name) { alert("Укажите название зоны."); return; }
    if (!selected && !getMapZoneCategoryOptions().some(category => category.id === categoryId)) {
      alert("Выберите категорию карты или папку."); return;
    }
    const zone = {
      id: crypto.randomUUID(), name,
      description: document.getElementById("zoneDescription")?.value.trim() || "",
      resources: parseZoneResources(document.getElementById("zoneResources")?.value || ""),
      editorNotes: document.getElementById("zoneEditorNotes")?.value.trim() || "",
      groupId: selected?.id || "", categoryId,
      color: selected?.color || ci?.value || hashColor(categoryId),
      points
    };
    mapZones.push(zone);
    try { await saveMapZones(); renderMapZones(); closeModal(); }
    catch (error) {
      mapZones = mapZones.filter(item => item.id !== zone.id);
      alert("Не удалось сохранить зону: " + error.message);
    }
  });
}

function renderZoneManagerItem(zone) {
  const group = getZoneGroup(zone);
  return '<div class="zoneManager__item"><span class="zoneManager__swatch" style="background:' + esc(getZoneColor(zone)) + '"></span><span class="zoneManager__details"><span class="zoneManager__name">' + esc(zone.name) + '</span><span class="zoneManager__meta">' + esc(group?.name || getMapZoneCategoryName(getZoneCategoryId(zone))) + '</span></span><button class="btn btn--ghost" type="button" data-zone-edit="' + esc(zone.id) + '">Изменить</button><button class="btn btn--ghost" type="button" data-zone-delete="' + esc(zone.id) + '">Удалить</button></div>';
}

function openZoneGroupEditor(groupId = "") {
  if (!isZoneOwner() || !isAdmin) return;
  const group = zoneGroups.find(item => item.id === groupId) || null;
  const previous = group ? JSON.parse(JSON.stringify(group)) : null;
  const html = '<div class="formRow"><label for="zoneGroupName">Название папки</label><input class="field" id="zoneGroupName" maxlength="100" value="' + esc(group?.name || "") + '" placeholder="Например, Сканеры"></div>' +
    '<div class="formRow"><label for="zoneGroupCategory">Категория карты</label>' + buildMapZoneCategorySelect("zoneGroupCategory", group?.categoryId || "", true) + '<div class="muted">Фильтр этой категории управляет видимостью всей папки.</div></div>' +
    '<div class="formRow zoneManager__category"><div><label for="zoneGroupColor">Общий цвет</label><input class="field" id="zoneGroupColor" type="color" value="' + esc(group?.color || DEFAULT_ZONE_CATEGORY.color) + '"></div><div><label for="zoneGroupIconMode">Иконка</label><select class="field" id="zoneGroupIconMode"><option value="category" ' + (group?.iconMode !== "none" ? "selected" : "") + '>Иконка категории</option><option value="none" ' + (group?.iconMode === "none" ? "selected" : "") + '>Без иконки</option></select></div></div>' +
    '<div class="formRow"><label for="zoneGroupDescription">Общее описание</label><textarea class="field" id="zoneGroupDescription" rows="3">' + esc(group?.description || "") + '</textarea></div>' +
    '<div class="formRow"><label for="zoneGroupResources">Общие ресурсы (по одному на строку)</label><textarea class="field" id="zoneGroupResources" rows="4">' + esc((group?.resources || []).join("\n")) + '</textarea></div>' +
    '<div class="formRow"><label for="zoneGroupEditorNotes">Заметки редактора (не отображаются на карте)</label><textarea class="field" id="zoneGroupEditorNotes" rows="3">' + esc(group?.editorNotes || "") + '</textarea></div>' +
    '<div class="formRow"><label><input id="zoneGroupAutoAssign" type="checkbox" ' + (!group ? "checked" : "") + '> Добавить все свободные зоны выбранной категории в эту папку</label></div>' +
    '<div class="modalActions"><button class="btn" id="zoneGroupSaveBtn" type="button">Сохранить</button><button class="btn btn--ghost" id="zoneGroupCancelBtn" type="button">Назад</button></div>';
  openModal(group ? "Настройки папки" : "Новая папка зон", html);
  document.getElementById("zoneGroupCancelBtn")?.addEventListener("click", openZonesManager);
  document.getElementById("zoneGroupSaveBtn")?.addEventListener("click", async () => {
    const name = document.getElementById("zoneGroupName")?.value.trim();
    if (!name) { alert("Укажите название папки."); return; }
    const next = {
      id: group?.id || crypto.randomUUID(), name,
      categoryId: document.getElementById("zoneGroupCategory")?.value || "",
      color: document.getElementById("zoneGroupColor")?.value || DEFAULT_ZONE_CATEGORY.color,
      iconMode: document.getElementById("zoneGroupIconMode")?.value === "none" ? "none" : "category",
      description: document.getElementById("zoneGroupDescription")?.value.trim() || "",
      resources: parseZoneResources(document.getElementById("zoneGroupResources")?.value || ""),
      editorNotes: document.getElementById("zoneGroupEditorNotes")?.value.trim() || ""
    };
    const previousZoneGroups = mapZones.map(zone => ({ id: zone.id, groupId: zone.groupId }));
    const autoAssign = !!document.getElementById("zoneGroupAutoAssign")?.checked;
    if (group) Object.assign(group, next); else zoneGroups.push(next);
    if (autoAssign && next.categoryId) {
      mapZones.filter(zone => !zone.groupId && zone.categoryId === next.categoryId).forEach(zone => { zone.groupId = next.id; });
    }
    try { await saveMapZones(); renderMapZones(); openZonesManager(); }
    catch (error) {
      previousZoneGroups.forEach(previousZone => {
        const zone = mapZones.find(item => item.id === previousZone.id);
        if (zone) zone.groupId = previousZone.groupId || "";
      });
      if (group) Object.assign(group, previous); else zoneGroups = zoneGroups.filter(item => item.id !== next.id);
      alert("Не удалось сохранить папку: " + error.message);
    }
  });
}



function openZoneContextMenu(zoneId) {
  if (!isZoneOwner() || !isAdmin) return;
  const zone = mapZones.find(item => item.id === zoneId);
  if (!zone) return;
  const html = '<div class="helpText">Выберите действие для полигона «' + esc(zone.name) + '».</div>' +
    '<div class="zoneContextMenu">' +
    '<button class="btn" id="zoneContextEditBtn" type="button">Изменить название и сведения</button>' +
    '<button class="btn btn--ghost" id="zoneContextVerticesBtn" type="button">Изменить вершины контура</button>' +
    '<button class="btn btn--ghost" id="zoneContextAppendBtn" type="button">Дорисовать границу (добавить точки)</button>' +
    '<button class="btn btn--ghost" id="zoneContextMoveBtn" type="button">Перенести всю зону</button>' +
    '<button class="btn btn--ghost" id="zoneContextScaleBtn" type="button">Увеличить / уменьшить</button>' +
    '<button class="btn btn--ghost" id="zoneContextRedrawBtn" type="button">Перерисовать с нуля</button></div>';
  openModal("Редактирование зоны", html);
  document.getElementById("zoneContextEditBtn")?.addEventListener("click", () => openZoneEditor(zone.id, false));
  document.getElementById("zoneContextVerticesBtn")?.addEventListener("click", () => startZoneGeometryEdit(zone.id, false));
  document.getElementById("zoneContextAppendBtn")?.addEventListener("click", () => startZoneAppendPoints(zone.id, false));
  document.getElementById("zoneContextMoveBtn")?.addEventListener("click", () => startZoneSingleTransform(zone.id, "move", false));
  document.getElementById("zoneContextScaleBtn")?.addEventListener("click", () => startZoneSingleTransform(zone.id, "scale", false));
  document.getElementById("zoneContextRedrawBtn")?.addEventListener("click", () => startZoneDrawing(zone.groupId || "", zone.id, false));
}

function openZoneEditor(zoneId, returnToManager = true) {
  if (!isZoneOwner() || !isAdmin) return;
  const zone = mapZones.find(item => item.id === zoneId);
  if (!zone) return;
  const previous = { ...zone, points: zone.points.map(point => ({ ...point })) };
  const cancel = returnToManager ? "openZonesManager" : "openZoneContextMenu";
  const form = '<div class="formRow"><label for="zoneEditName">Название участка</label><input class="field" id="zoneEditName" maxlength="100" value="' + esc(zone.name) + '"></div>' +
    '<div class="formRow"><label for="zoneEditDescription">Описание участка</label><textarea class="field" id="zoneEditDescription" rows="3">' + esc(zone.description) + '</textarea></div>' +
    '<div class="formRow"><label for="zoneEditResources">Что добывается именно здесь (по одному на строку)</label><textarea class="field" id="zoneEditResources" rows="3">' + esc((zone.resources || []).join("\n")) + '</textarea></div>' +
    '<div class="formRow"><label for="zoneEditEditorNotes">Заметки редактора (не отображаются на карте)</label><textarea class="field" id="zoneEditEditorNotes" rows="2">' + esc(zone.editorNotes || "") + '</textarea></div>' +
    '<div class="formRow"><label for="zoneEditGroup">Папка зон</label>' + buildZoneGroupSelect("zoneEditGroup", zone.groupId || "") + '</div>' +
    '<div class="formRow"><label for="zoneEditMapCategory">Категория карты</label>' + buildMapZoneCategorySelect("zoneEditMapCategory", getZoneCategoryId(zone), true) + '</div>' +
    '<div class="formRow"><label for="zoneEditColor">Цвет области</label><input id="zoneEditColor" type="color" value="' + esc(getZoneColor(zone)) + '"></div>' +
    '<div class="zoneEditActions"><button class="btn" id="zoneEditSaveBtn" type="button">Сохранить данные</button><button class="btn btn--ghost" id="zoneEditGeometryBtn" type="button">Изменить вершины</button><button class="btn btn--ghost" id="zoneEditAppendBtn" type="button">Дорисовать границу</button><button class="btn btn--ghost" id="zoneEditMoveBtn" type="button">Перенести</button><button class="btn btn--ghost" id="zoneEditScaleBtn" type="button">Изменить размер</button><button class="btn btn--ghost" id="zoneEditRedrawBtn" type="button">Перерисовать заново</button><button class="btn btn--ghost" id="zoneEditCancelBtn" type="button">Назад</button></div>';
  openModal("Изменить участок", form);
  const gs = document.getElementById("zoneEditGroup"), cs = document.getElementById("zoneEditMapCategory"), ci = document.getElementById("zoneEditColor");
  const sync = () => { const g = zoneGroups.find(item => item.id === gs?.value); cs.disabled = !!g; ci.disabled = !!g; if (g) { cs.value = g.categoryId || ""; ci.value = g.color; } };
  gs?.addEventListener("change", sync); sync();
  document.getElementById("zoneEditCancelBtn")?.addEventListener("click", () => {
    if (returnToManager) openZonesManager(); else openZoneContextMenu(zone.id);
  });
  document.getElementById("zoneEditGeometryBtn")?.addEventListener("click", () => startZoneGeometryEdit(zone.id, returnToManager));
  document.getElementById("zoneEditAppendBtn")?.addEventListener("click", () => startZoneAppendPoints(zone.id, returnToManager));
  document.getElementById("zoneEditMoveBtn")?.addEventListener("click", () => startZoneSingleTransform(zone.id, "move", returnToManager));
  document.getElementById("zoneEditScaleBtn")?.addEventListener("click", () => startZoneSingleTransform(zone.id, "scale", returnToManager));
  document.getElementById("zoneEditRedrawBtn")?.addEventListener("click", () => startZoneDrawing(zone.groupId || "", zone.id, returnToManager));
  document.getElementById("zoneEditSaveBtn")?.addEventListener("click", async () => {
    const g = zoneGroups.find(item => item.id === gs?.value) || null;
    const categoryId = g?.categoryId || cs?.value || "";
    if (!g && categoryId && !getMapZoneCategoryOptions().some(c => c.id === categoryId)) { alert("Выберите существующую категорию."); return; }
    Object.assign(zone, {
      name: document.getElementById("zoneEditName")?.value.trim() || zone.name,
      description: document.getElementById("zoneEditDescription")?.value.trim() || "",
      resources: parseZoneResources(document.getElementById("zoneEditResources")?.value || ""),
      editorNotes: document.getElementById("zoneEditEditorNotes")?.value.trim() || "",
      groupId: g?.id || "", categoryId, color: g?.color || ci?.value || zone.color
    });
    try { await saveMapZones(); renderMapZones(); if (returnToManager) openZonesManager(); else openZoneContextMenu(zone.id); }
    catch (error) { Object.assign(zone, previous); renderMapZones(); alert("Не удалось сохранить участок: " + error.message); }
  });
}

function openZonesManager() {
  if (!isZoneOwner() || !isAdmin) return;
  const groupsHtml = zoneGroups.map(group => {
    const zones = mapZones.filter(zone => zone.groupId === group.id);
    const collapsed = collapsedZoneGroupIds.has(group.id);
    const path = group.iconMode === "none" ? "" : (categoryMeta?.[group.categoryId]?.icon || "");
    const iconUrl = path ? (assetCache.get(path) || (path.startsWith("custom-icon:") ? "" : path)) : "";
    const icon = iconUrl ? '<img class="zoneGroupCard__icon" src="' + esc(iconUrl) + '" alt="">' : '<span class="zoneGroupCard__iconFallback">▱</span>';
    const resources = group.resources.length ? '<div class="zoneGroupCard__resources">' + group.resources.map(item => '<span>' + esc(item) + '</span>').join("") + '</div>' : "";
    return '<section class="zoneGroupCard' + (collapsed ? ' is-collapsed' : '') + '"><div class="zoneGroupCard__head"><span class="zoneManager__swatch" style="background:' + esc(group.color) + '"></span>' + icon +
      '<span class="zoneGroupCard__identity"><strong>' + esc(group.name) + '</strong><small>' + esc(getMapZoneCategoryName(group.categoryId)) + ' · ' + zones.length + ' участ.</small></span>' +
      '<button class="btn btn--ghost zoneGroupCard__collapse" type="button" data-zone-group-collapse="' + esc(group.id) + '" aria-expanded="' + (!collapsed) + '">' + (collapsed ? 'Развернуть ▾' : 'Свернуть ▴') + '</button>' +
      '<button class="btn btn--ghost" type="button" data-zone-group-edit="' + esc(group.id) + '">Настройки</button></div>' +
      '<div class="zoneGroupCard__body"' + (collapsed ? ' hidden' : '') + '>' + resources +
      '<div class="zoneGroupCard__actions"><button class="btn btn--ghost" type="button" data-zone-group-add="' + esc(group.id) + '">+ Участок</button>' +
      '<button class="btn btn--ghost" type="button" data-zone-group-move="' + esc(group.id) + '">Переместить всё</button>' +
      '<button class="btn btn--ghost" type="button" data-zone-group-scale="' + esc(group.id) + '">Изменить размер</button>' +
      '<button class="btn btn--ghost" type="button" data-zone-group-delete="' + esc(group.id) + '">Удалить папку</button></div>' +
      '<div class="zoneManager__list">' + (zones.length ? zones.map(renderZoneManagerItem).join("") : '<div class="muted">Папка пока пустая.</div>') + '</div></div></section>';
  }).join("");
  const other = mapZones.filter(zone => !getZoneGroup(zone));
  const otherHtml = other.length ? '<section class="zoneGroupCard"><strong>Без папки</strong><div class="zoneManager__list">' + other.map(renderZoneManagerItem).join("") + '</div></section>' : "";
  const html = '<div class="helpText">Папка объединяет несколько полигонов. Цвет, категория, иконка и описание наследуются всеми участками. На карте нажмите ПКМ по зоне, чтобы изменить контур, добавить точки, переместить или масштабировать её.</div>' +
    '<div class="zoneManager__toolbar"><button class="btn" id="zoneGroupCreateBtn" type="button">+ Создать папку</button><button class="btn btn--ghost" id="zoneCreateBtn" type="button">+ Нарисовать зону</button></div>' +
    '<div class="zoneManager__list">' + (groupsHtml || '<div class="muted">Папок пока нет.</div>') + otherHtml + '</div>';
  openModal("Зоны карты", html);
  document.getElementById("zoneGroupCreateBtn")?.addEventListener("click", () => openZoneGroupEditor());
  document.getElementById("zoneCreateBtn")?.addEventListener("click", () => startZoneDrawing());
  $modalBody?.querySelectorAll("[data-zone-group-collapse]")?.forEach(b => b.addEventListener("click", () => {
    const groupId = b.dataset.zoneGroupCollapse;
    if (collapsedZoneGroupIds.has(groupId)) collapsedZoneGroupIds.delete(groupId);
    else collapsedZoneGroupIds.add(groupId);
    openZonesManager();
  }));
  $modalBody?.querySelectorAll("[data-zone-group-edit]")?.forEach(b => b.addEventListener("click", () => openZoneGroupEditor(b.dataset.zoneGroupEdit)));
  $modalBody?.querySelectorAll("[data-zone-group-add]")?.forEach(b => b.addEventListener("click", () => startZoneDrawing(b.dataset.zoneGroupAdd)));
  $modalBody?.querySelectorAll("[data-zone-group-move]")?.forEach(b => b.addEventListener("click", () => startZoneGroupTransform(b.dataset.zoneGroupMove, "move")));
  $modalBody?.querySelectorAll("[data-zone-group-scale]")?.forEach(b => b.addEventListener("click", () => startZoneGroupTransform(b.dataset.zoneGroupScale, "scale")));
  $modalBody?.querySelectorAll("[data-zone-group-delete]")?.forEach(b => b.addEventListener("click", async () => {
    const group = zoneGroups.find(item => item.id === b.dataset.zoneGroupDelete);
    if (!group || !confirm("Удалить папку «" + group.name + "»? Участки останутся на карте.")) return;
    const oldGroups = zoneGroups.slice(), oldZones = mapZones.map(zone => ({...zone}));
    mapZones.filter(zone => zone.groupId === group.id).forEach(zone => {
      zone.groupId = ""; zone.categoryId = group.categoryId || zone.categoryId || ""; zone.color = group.color || zone.color;
    });
    zoneGroups = zoneGroups.filter(item => item.id !== group.id);
    try { await saveMapZones(); renderMapZones(); openZonesManager(); }
    catch (error) { zoneGroups = oldGroups; mapZones = oldZones; alert("Не удалось удалить папку: " + error.message); }
  }));
  $modalBody?.querySelectorAll("[data-zone-edit]")?.forEach(b => b.addEventListener("click", () => openZoneEditor(b.dataset.zoneEdit, true)));
  $modalBody?.querySelectorAll("[data-zone-delete]")?.forEach(b => b.addEventListener("click", async () => {
    const zone = mapZones.find(item => item.id === b.dataset.zoneDelete);
    if (!zone || !confirm("Удалить участок «" + zone.name + "»?")) return;
    const previous = mapZones.slice(); mapZones = mapZones.filter(item => item.id !== zone.id);
    try { await saveMapZones(); renderMapZones(); openZonesManager(); }
    catch (error) { mapZones = previous; alert("Не удалось удалить участок: " + error.message); }
  }));
}

map.setMaxBounds(bounds);
map.options.maxBoundsViscosity = 1.0;

const $categories = document.getElementById("categories");
const $search = document.getElementById("search");
const $resourceSuggestions = document.getElementById("resourceSuggestions");
const $stats = document.getElementById("stats");
const $sidebar = document.getElementById("sidebar");
const $filtersToggle = document.getElementById("filtersToggle");
const $sidebarClose = document.getElementById("sidebarClose");
const $markerMenu = document.getElementById("markerMenu");
const $markerMenuCategories = document.getElementById("markerMenuCategories");
const $markerMenuSearch = document.getElementById("markerMenuSearch");
const $markerMenuClose = document.getElementById("markerMenuClose");
const $markerMenuTitle = document.getElementById("markerMenuTitle");
const $markerMenuFoot = document.getElementById("markerMenuFoot");
const $pointMenuActions = document.getElementById("pointMenuActions");
const $pointMenuEdit = document.getElementById("pointMenuEdit");
const $pointMenuDelete = document.getElementById("pointMenuDelete");
const $pointMenuSuggestEdit = document.getElementById("pointMenuSuggestEdit");

const $clearCatsBtn = document.getElementById("clearCatsBtn");
const $checkCatsBtn = document.getElementById("checkCatsBtn");
const $presetSelect = document.getElementById("presetSelect");
const $presetNewBtn = document.getElementById("presetNewBtn");
const $presetCollapseBtn = document.getElementById("presetCollapseBtn");
const $presetApplyBtn = document.getElementById("presetApplyBtn");
const $presetSaveBtn = document.getElementById("presetSaveBtn");
const $presetDeleteBtn = document.getElementById("presetDeleteBtn");
const $presetRenameBtn = document.getElementById("presetRenameBtn");
const $presetInfo = document.getElementById("presetInfo");
const $presetPanel = document.getElementById("presetPanel");
const $helpButton = document.getElementById("helpButton");

$clearCatsBtn?.addEventListener("click", disableAllCategories);
$checkCatsBtn?.addEventListener("click", enableAllCategories);

function setFilterPanelOpen(open) {
  $sidebar?.classList.toggle("sidebar--open", !!open);
  $filtersToggle?.setAttribute("aria-expanded", String(!!open));
}
$filtersToggle?.addEventListener("click", () => setFilterPanelOpen(!$sidebar?.classList.contains("sidebar--open")));
$sidebarClose?.addEventListener("click", () => setFilterPanelOpen(false));

const $adminToggle = document.getElementById("adminToggle");
const $authButton = document.getElementById("authButton");
const $supportTicketBtn = document.getElementById("supportTicketBtn");
const $contributorTopBtn = document.getElementById("contributorTopBtn");
const $registrationBell = document.getElementById("registrationBell");
const $registrationBellCount = document.getElementById("registrationBellCount");
const $proposalBell = document.getElementById("proposalBell");
const $proposalBellCount = document.getElementById("proposalBellCount");
const $changeJournalTopBtn = document.getElementById("changeJournalTopBtn");
const $addCategoryBtn = document.getElementById("addCategoryBtn");
const $exportBtn = document.getElementById("exportBtn");
const $uploadMapBtn = document.getElementById("uploadMapBtn");
const $mapImageInput = document.getElementById("mapImageInput");
const $backupExportBtn = document.getElementById("backupExportBtn");
const $backupImportBtn = document.getElementById("backupImportBtn");
const $backupImportInput = document.getElementById("backupImportInput");
const $resetLocalBtn = document.getElementById("resetLocalBtn");
const $addFolderBtn = document.getElementById("addFolderBtn");
const $bulkRenamePointsBtn = document.getElementById("bulkRenamePointsBtn");
const $zonesManagerBtn = document.getElementById("zonesManagerBtn");
const $pointMoveToggle = document.getElementById("pointMoveToggle");
const $zoneDrawToolbar = document.getElementById("zoneDrawToolbar");
const $finishZoneDrawBtn = document.getElementById("finishZoneDrawBtn");
const $cancelZoneDrawBtn = document.getElementById("cancelZoneDrawBtn");
const $folderHelp = document.getElementById("folderHelp");
const $adminBar = document.querySelector(".adminBar");

const $modal = document.getElementById("adminModal");
const $modalBody = document.getElementById("adminModalBody");
const $modalTitle = document.getElementById("adminModalTitle");
const $proposalMoveMode = document.getElementById("proposalMoveMode");
const $proposalMoveModeName = document.getElementById("proposalMoveModeName");
const $proposalMoveCancel = document.getElementById("proposalMoveCancel");
const $layout = document.querySelector(".layout");
const $authGate = document.getElementById("authGate");
const $authGateSignup = document.getElementById("authGateSignup");
const $authGateLogin = document.getElementById("authGateLogin");
const $authGateGuest = document.getElementById("authGateGuest");
const $authGateStatus = document.getElementById("authGateStatus");
const $authGateBenefitsToggle = document.getElementById("authGateBenefitsToggle");
const $authGateBenefits = document.getElementById("authGateBenefits");
const $undoMoveBtn = document.getElementById("undoMoveBtn");
const $imageViewer = document.getElementById("imageViewer");
const $imageViewerImage = document.getElementById("imageViewerImage");
const $imageViewerClose = document.getElementById("imageViewerClose");
const $changeJournalPanel = document.getElementById("changeJournalPanel");
const $changeJournalPanelBody = document.getElementById("changeJournalPanelBody");
const $changeJournalClose = document.getElementById("changeJournalClose");

const STORAGE_POINTS = "admap_points_v1";
const STORAGE_CAT_ORDER = "admap_cat_order_v1";
const STORAGE_CAT_META = "admap_cat_meta_v1";
const STORAGE_CAT_FOLDERS = "buzmap_category_folders_v1";
const STORAGE_CAT_ASSIGNMENTS = "buzmap_category_folder_assignments_v1";
const STORAGE_CAT_FOLDERS_COLLAPSED = "buzmap_category_folders_collapsed_v1";
const STORAGE_PRESETS = "buzmap_category_presets_v1";
const STORAGE_ENABLED_CATEGORIES = "buzmap_enabled_categories_v1";
const STORAGE_CHANGE_LOG = "buzmap_change_log_v1";
const STORAGE_LOOT_CATALOG = "buzmap_loot_catalog_v1";
const STORAGE_PENDING_CATEGORY_CONFIG = "buzmap_pending_category_config_v1";
const STORAGE_LOCAL_CATEGORY_RECOVERY = "buzmap_local_category_recovery_v1";
const STORAGE_GUEST_CONTINUE = "buzmap_guest_continue_v1";

const ASSET_VERSION = "2026-12-16-14";
const POINTS_URL = `points.json?v=${ASSET_VERSION}`;
const CAT_META_URL = `categoryMeta.json?v=${ASSET_VERSION}`;
const CAT_ORDER_URL = `categoryOrder.json?v=${ASSET_VERSION}`;
const CAT_FOLDERS_URL = `categoryFolders.json?v=${ASSET_VERSION}`;
const CAT_ASSIGNMENTS_URL = `categoryAssignments.json?v=${ASSET_VERSION}`;
const MAP_DATA_URL = `map-data.json?v=${ASSET_VERSION}`;
const SUPABASE_URL = window.PUTEVOY_SUPABASE?.url || "";
const SUPABASE_PUBLISHABLE_KEY = window.PUTEVOY_SUPABASE?.publishableKey || "";
const supabaseClient = window.supabase?.createClient && SUPABASE_URL && SUPABASE_PUBLISHABLE_KEY
  ? window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY)
  : null;
const ASSET_BUCKET = "map-assets";
const PROPOSAL_BUCKET = "map-proposal-attachments";
let currentUser = null;
let currentProfile = null;
let profileLoadFailed = false;
let nicknamePromptedUserId = "";
let currentRole = null;
let editorAuthorized = false;
let mapApproved = false;
let mapAccessStatus = "pending";
let guestContinuedThisSession = false;
let guestAccessEnabled = true;
let isAdmin = false;
let cloudReady = false;
let cloudSaveTimer = null;
let mapRevision = 0;
let cloudSyncedPayload = null;
let realtimeMapSyncSequence = 0;
let realtimeRefreshQueued = false;
const STORAGE_MAP_OP_QUEUE = "buzmap_pending_operations_v1";
const STORAGE_CONFLICT_DRAFT = "buzmap_conflict_draft_v1";
function mapOperationQueueStorageKey() { return `${STORAGE_MAP_OP_QUEUE}:${currentUser?.id || "anonymous"}`; }
function mapConflictDraftStorageKey() { return `${STORAGE_CONFLICT_DRAFT}:${currentUser?.id || "anonymous"}`; }
function mapOperationQueueDbKey() { return `pendingOperations:${currentUser?.id || "anonymous"}`; }
function mapCloudBaseDbKey() { return `cloudBase:${currentUser?.id || "anonymous"}`; }
async function readCloudSyncedPayload() {
  const dbKey = mapCloudBaseDbKey();
  try {
    const db = await openMapSyncDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction("state", "readonly");
      const request = tx.objectStore("state").get(dbKey);
      request.onsuccess = () => resolve(request.result && typeof request.result === "object" ? request.result : null);
      request.onerror = () => reject(request.error || new Error("Не удалось прочитать базовую версию карты"));
    });
  } catch (error) {
    console.warn("Не удалось восстановить базовую версию карты из IndexedDB:", error);
    return null;
  }
}
async function writeCloudSyncedPayload(payload, isStillCurrent = null) {
  const dbKey = mapCloudBaseDbKey();
  const snapshot = payload ? JSON.parse(JSON.stringify(payload)) : null;
  if (!snapshot) return false;
  try {
    const db = await openMapSyncDb();
    // A newer Realtime notification may arrive while IndexedDB is opening.
    // Do not let an older async response replace the newer base snapshot.
    if (isStillCurrent && !isStillCurrent()) return false;
    cloudSyncedPayload = snapshot;
    await new Promise((resolve, reject) => {
      const tx = db.transaction("state", "readwrite");
      tx.objectStore("state").put(snapshot, dbKey);
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error || new Error("Не удалось сохранить базовую версию карты"));
      tx.onabort = () => reject(tx.error || new Error("Сохранение базовой версии карты отменено"));
    });
    return true;
  } catch (error) {
    if (!isStillCurrent || isStillCurrent()) cloudSyncedPayload = snapshot;
    console.warn("Не удалось сохранить базовую версию карты в IndexedDB:", error);
    return false;
  }
}
let cloudSaveInFlight = false;
let cloudSaveAgain = false;
const cloudSaveWaiters = [];
let lastCloudSaveError = "";
let realtimeChannel = null;
let realtimeUserId = null;
let pendingRegistrationCount = 0;
let pendingProposalCount = 0;
let activeProposalView = "";
let activePointEditorSession = null;
let proposalRenderGeneration = 0;
let initialMapState = null;
let initialMapBaselineAvailable = false;
const dirtyAssetKeys = new Set();
let supabaseSetupError = false;
let categoryOrder = [];
let categoryMeta = {};
let lootCatalog = [];
let lootCatalogNeedsPersist = false;
let categoryFolders = [];
let categoryFolderAssignments = {};
let collapsedCategoryFolders = new Set();
let pendingPoint = null;
let pendingMarkerId = null;
let markerMenuQuery = "";
let markerMenuMode = "place";
let proposalMoveDraft = null;
let proposalMoveMarker = null;
let categoryPresets = [];
const markerMoveHistory = [];
let changeLog = [];
let pointJournalSnapshot = null;
let imageViewerReturnTarget = null;

function categoryFolderId(category) {
  const assigned = categoryFolderAssignments?.[category];
  return categoryFolders.some(folder => folder.id === assigned) ? assigned : "__unfiled__";
}

function folderTitle(folderId) {
  return categoryFolders.find(folder => folder.id === folderId)?.name || "Разное";
}

function reorderCategoryFolder(folderId, direction) {
  const index = categoryFolders.findIndex(folder => folder.id === folderId);
  const next = index + direction;
  if (index < 0 || next < 0 || next >= categoryFolders.length) return;
  [categoryFolders[index], categoryFolders[next]] = [categoryFolders[next], categoryFolders[index]];
  saveLocalState();
  buildCategories(rawPoints);
}

function moveCategoryFolderBefore(sourceId, targetId) {
  const sourceIndex = categoryFolders.findIndex(folder => folder.id === sourceId);
  const originalTargetIndex = categoryFolders.findIndex(folder => folder.id === targetId);
  if (sourceIndex < 0 || originalTargetIndex < 0 || sourceIndex === originalTargetIndex) return;
  const [folder] = categoryFolders.splice(sourceIndex, 1);
  const targetIndex = categoryFolders.findIndex(item => item.id === targetId);
  categoryFolders.splice(sourceIndex < originalTargetIndex ? targetIndex + 1 : targetIndex, 0, folder);
  saveLocalState();
  buildCategories(rawPoints);
}

function moveCategoryToFolder(category, folderId) {
  if (!categoryOrder.includes(category)) return;
  if (folderId === "__unfiled__") delete categoryFolderAssignments[category];
  else if (categoryFolders.some(folder => folder.id === folderId)) categoryFolderAssignments[category] = folderId;
  else return;
  saveLocalState();
  buildCategories(rawPoints);
}

function syncFolderCheckboxes() {
  $categories?.querySelectorAll("input[data-folder-toggle]").forEach(input => {
    const folderId = input.getAttribute("data-folder-toggle");
    const categories = [...$categories.querySelectorAll("input[type=checkbox][data-cat]")]
      .filter(categoryInput => categoryFolderId(categoryInput.getAttribute("data-cat")) === folderId);
    const checkedCount = categories.filter(categoryInput => enabledCategories.has(categoryInput.getAttribute("data-cat"))).length;
    input.checked = categories.length > 0 && checkedCount === categories.length;
    input.indeterminate = checkedCount > 0 && checkedCount < categories.length;
    input.disabled = categories.length === 0;
  });
}

function createCategoryFolder() {
  const name = prompt("Название папки категорий");
  if (!name?.trim()) return;
  if (name.trim().toLocaleLowerCase("ru") === "разное") {
    alert("«Разное» — системная папка для категорий без папки.");
    return;
  }
  if (categoryFolders.some(folder => folder.name.toLocaleLowerCase("ru") === name.trim().toLocaleLowerCase("ru"))) {
    alert("Папка с таким названием уже есть.");
    return;
  }
  categoryFolders.push({ id: `folder-${crypto.randomUUID()}`, name: name.trim() });
  saveLocalState();
  buildCategories(rawPoints);
}

function renameCategoryFolder(folderId) {
  const folder = categoryFolders.find(item => item.id === folderId);
  if (!folder) return;
  const name = prompt("Новое название папки", folder.name);
  if (!name?.trim()) return;
  if (name.trim().toLocaleLowerCase("ru") === "разное") {
    alert("«Разное» зарезервировано для категорий без папки.");
    return;
  }
  folder.name = name.trim();
  saveLocalState();
  buildCategories(rawPoints);
}

function deleteCategoryFolder(folderId) {
  categoryFolders = categoryFolders.filter(folder => folder.id !== folderId);
  collapsedCategoryFolders.delete(folderId);
  for (const [category, assignedFolder] of Object.entries(categoryFolderAssignments)) {
    if (assignedFolder === folderId) delete categoryFolderAssignments[category];
  }
  saveLocalState();
  buildCategories(rawPoints);
}

$addFolderBtn?.addEventListener("click", () => {
  if (isAdmin) createCategoryFolder();
});
$bulkRenamePointsBtn?.addEventListener("click", openBulkRenameModal);

function renderCategoryPresets() {
  if (!$presetSelect) return;
  const selected = $presetSelect.value;
  $presetSelect.innerHTML = `<option value="">Выберите набор · ${categoryPresets.length}</option>` + categoryPresets.map(preset =>
    `<option value="${esc(preset.id)}">${esc(preset.name)} · ${preset.categories.length} катег.</option>`
  ).join("");
  if (categoryPresets.some(preset => preset.id === selected)) $presetSelect.value = selected;
  const hasSelection = !!$presetSelect.value;
  const selectedPreset = categoryPresets.find(item => item.id === $presetSelect.value);
  if ($presetApplyBtn) $presetApplyBtn.disabled = !hasSelection;
  if ($presetSaveBtn) $presetSaveBtn.disabled = !hasSelection;
  if ($presetDeleteBtn) $presetDeleteBtn.disabled = !hasSelection;
  if ($presetRenameBtn) $presetRenameBtn.disabled = !hasSelection;
  if ($presetInfo) $presetInfo.textContent = selectedPreset ? `${selectedPreset.categories.length} категорий в наборе` : categoryPresets.length ? "Выберите набор, чтобы применить или изменить его." : "Пока нет наборов. Нажмите +, чтобы создать первый.";
}
function saveCategoryPresets() {
  localStorage.setItem(STORAGE_PRESETS, JSON.stringify(categoryPresets));
}

function currentEnabledCategoryIds() {
  return [...enabledCategories].filter(category => category !== "other");
}
 
function saveEnabledCategorySelection() {
  try {
    localStorage.setItem(STORAGE_ENABLED_CATEGORIES, JSON.stringify(currentEnabledCategoryIds()));
  } catch (error) {
    console.warn("Не удалось сохранить выбор категорий:", error);
  }
}

function restoreEnabledCategorySelection() {
  let saved = null;
  try {
    const raw = localStorage.getItem(STORAGE_ENABLED_CATEGORIES);
    if (raw !== null) saved = safeJsonParse(raw, []);
  } catch {}
  if (!Array.isArray(saved)) return false;
  const valid = new Set([...categoryOrder, ...Object.keys(categoryMeta || {}), ...rawPoints.map(point => point.category)].filter(Boolean));
  enabledCategories.clear();
  for (const category of saved) if (typeof category === "string" && category !== "other" && valid.has(category)) enabledCategories.add(category);
  userForcedNone = true;
  return true;
}


function applyCategoryPreset(id) {
  if (!currentUser) return;
  const preset = categoryPresets.find(item => item.id === id);
  if (!preset) return;
  enabledCategories.clear();
  const valid = new Set([...categoryOrder, ...Object.keys(categoryMeta), ...rawPoints.map(point => point.category)]);
  for (const category of preset.categories) if (category !== "other" && valid.has(category)) enabledCategories.add(category);
  userForcedNone = enabledCategories.size === 0;
  $categories.querySelectorAll("input[type=checkbox][data-cat]").forEach(input => {
    input.checked = enabledCategories.has(input.getAttribute("data-cat"));
  });
  syncFolderCheckboxes();
  saveEnabledCategorySelection();
  applyFiltersAndRender();
}

$presetSelect?.addEventListener("change", renderCategoryPresets);
$presetApplyBtn?.addEventListener("click", () => applyCategoryPreset($presetSelect?.value));
$presetCollapseBtn?.addEventListener("click", () => {
  const collapsed = $presetPanel?.classList.toggle("presetPanel--collapsed");
  $presetCollapseBtn.setAttribute("aria-expanded", String(!collapsed));
  $presetCollapseBtn.textContent = collapsed ? "⌄" : "⌃";
});

$presetNewBtn?.addEventListener("click", () => {
  if (!currentUser) return openAuthModal("signup");
  const name = prompt("Название пресета");
  if (!name?.trim()) return;
  const preset = { id: crypto.randomUUID(), name: name.trim(), categories: currentEnabledCategoryIds() };
  categoryPresets.push(preset);
  saveCategoryPresets();
  renderCategoryPresets();
  $presetSelect.value = preset.id;
  renderCategoryPresets();
});
$presetRenameBtn?.addEventListener("click", () => {
  if (!currentUser) return openAuthModal("signup");
  const preset = categoryPresets.find(item => item.id === $presetSelect?.value);
  if (!preset) return;
  const name = prompt("Новое название набора", preset.name);
  if (!name?.trim()) return;
  preset.name = name.trim().slice(0, 48);
  saveCategoryPresets();
  renderCategoryPresets();
  $presetSelect.value = preset.id;
  renderCategoryPresets();
});
$presetSaveBtn?.addEventListener("click", () => {
  if (!currentUser) return openAuthModal("signup");
  const preset = categoryPresets.find(item => item.id === $presetSelect.value);
  if (!preset) return;
  preset.categories = currentEnabledCategoryIds();
  saveCategoryPresets();
  renderCategoryPresets();
});
$presetDeleteBtn?.addEventListener("click", () => {
  if (!currentUser) return openAuthModal("signup");
  const id = $presetSelect?.value;
  if (!id) return;
  categoryPresets = categoryPresets.filter(preset => preset.id !== id);
  saveCategoryPresets();
  renderCategoryPresets();
});

const ASSET_DB_NAME = "admap_user_assets_v1";
const ASSET_STORE_NAME = "assets";
const ASSET_LOCAL_PREFIX = "admap_asset_v1:";
let assetDbPromise = null;
const assetCache = new Map();

function openAssetDb() {
  if (!assetDbPromise) {
    assetDbPromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(ASSET_DB_NAME, 1);
      request.onupgradeneeded = () => request.result.createObjectStore(ASSET_STORE_NAME, { keyPath: "key" });
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }
  return assetDbPromise;
}

async function saveAsset(key, value) {
  localStorage.removeItem(`buzmap_asset_synced_v1:${key}`);
  if (String(value).startsWith("data:")) {
    const blob = imageDataUrlToBlob(value);
    const allowedTypes = new Set(["image/png", "image/jpeg", "image/webp", "image/gif", "image/avif"]);
    if (!allowedTypes.has(blob.type)) throw new Error("Поддерживаются PNG, JPG, WEBP, GIF и AVIF.");
    if (blob.size > 15 * 1024 * 1024) throw new Error("Размер изображения должен быть не больше 15 МБ.");
  }
  try {
    const db = await openAssetDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(ASSET_STORE_NAME, "readwrite");
      tx.objectStore(ASSET_STORE_NAME).put({ key, value });
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
  } catch (error) {
    try {
      localStorage.setItem(ASSET_LOCAL_PREFIX + key, value);
    } catch {
      throw new Error("Браузер не смог сохранить изображение. Попробуйте файл меньшего размера.");
    }
  }
  assetCache.set(key, value);
  dirtyAssetKeys.add(key);
}

async function readAllAssets() {
  let entries = [];
  try {
    const db = await openAssetDb();
    entries = await new Promise((resolve, reject) => {
      const request = db.transaction(ASSET_STORE_NAME, "readonly").objectStore(ASSET_STORE_NAME).getAll();
      request.onsuccess = () => resolve(request.result || []);
      request.onerror = () => reject(request.error);
    });
  } catch (error) {
    console.warn("IndexedDB недоступна, читаю локальные копии изображений:", error);
  }
  for (let index = 0; index < localStorage.length; index++) {
    const storageKey = localStorage.key(index);
    if (storageKey?.startsWith(ASSET_LOCAL_PREFIX)) {
      entries.push({ key: storageKey.slice(ASSET_LOCAL_PREFIX.length), value: localStorage.getItem(storageKey) });
    }
  }
  return entries;
}

async function clearSavedAssets() {
  try {
    const db = await openAssetDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(ASSET_STORE_NAME, "readwrite");
      tx.objectStore(ASSET_STORE_NAME).clear();
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
  } catch (error) {
    console.warn("IndexedDB недоступна при сбросе картинок:", error);
  }
  for (let index = localStorage.length - 1; index >= 0; index--) {
    const storageKey = localStorage.key(index);
    if (storageKey?.startsWith(ASSET_LOCAL_PREFIX)) localStorage.removeItem(storageKey);
  }
  assetCache.clear();
  dirtyAssetKeys.clear();
}

async function removeSavedAsset(key) {
  try {
    const db = await openAssetDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(ASSET_STORE_NAME, "readwrite");
      tx.objectStore(ASSET_STORE_NAME).delete(key);
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
  } catch (error) {
    console.warn(`Не удалось удалить локальный ресурс ${key}:`, error);
  }
  localStorage.removeItem(ASSET_LOCAL_PREFIX + key);
  assetCache.delete(key);
  dirtyAssetKeys.delete(key);
}

function readImageFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error || new Error("Не удалось прочитать изображение"));
    reader.readAsDataURL(file);
  });
}

async function readOptimizedImageFile(file) {
  if (!file || !file.type?.startsWith("image/")) throw new Error("Выберите файл изображения");
  if (typeof createImageBitmap !== "function") return readImageFile(file);
  const bitmap = await createImageBitmap(file);
  try {
    const maxSide = 1600;
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d");
    if (!context) return readImageFile(file);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const optimized = canvas.toDataURL("image/webp", 0.82);
    return optimized.startsWith("data:image/webp") ? optimized : readImageFile(file);
  } finally {
    bitmap.close?.();
  }
}
function getImageSize(src) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve({ width: image.naturalWidth, height: image.naturalHeight });
    image.onerror = () => reject(new Error("Не удалось открыть изображение"));
    image.src = src;
  });
}

function setMapImage(src, width, height, remapPoints = false) {
  // Replacing a background during Realtime hydration must not reset the editor's viewport.
  const previousView = mapOverlay ? { center: map.getCenter(), zoom: map.getZoom() } : null;
  const oldWidth = IMG_W;
  const oldHeight = IMG_H;
  if (remapPoints && oldWidth > 0 && oldHeight > 0) {
    rawPoints.forEach(point => {
      point.x = Number((point.x * width / oldWidth).toFixed(2));
      point.y = Number((point.y * height / oldHeight).toFixed(2));
    });
  }
  IMG_W = width;
  IMG_H = height;
  bounds = [[0, 0], [IMG_H, IMG_W]];
  if (mapOverlay) map.removeLayer(mapOverlay);
  mapOverlay = L.imageOverlay(src, bounds, { interactive: false }).addTo(map);
  if (previousView && !remapPoints) map.setView(previousView.center, previousView.zoom, { animate: false });
  else map.fitBounds(bounds);
  map.setMaxBounds(bounds);
  map.options.maxBoundsViscosity = 1.0;
}

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, m => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[m]));
}
function norm(s) {
  return String(s ?? "").toLocaleLowerCase("ru-RU").replace(/ё/g, "е").trim();
}
function inBounds(p) {
  const x = Number(p.x);
  const y = Number(p.y);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
  return x >= 0 && x <= IMG_W && y >= 0 && y <= IMG_H;
}
function hashColor(str) {
  let h = 0;
  for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) >>> 0;
  const hue = h % 360;
  return `hsl(${hue} 70% 55%)`;
}

function setAllCategoryCheckboxes(checked) {
  $categories?.querySelectorAll("input[type=checkbox][data-cat]").forEach(cb => {
    cb.checked = !!checked;
  });
}

function disableAllCategories() {
  userForcedNone = true;
  enabledCategories.clear();
  setAllCategoryCheckboxes(false);
  syncFolderCheckboxes();
  saveEnabledCategorySelection();
  applyFiltersAndRender();
}

function enableAllCategories() {
  userForcedNone = false;
  enabledCategories.clear();
  $categories?.querySelectorAll("input[type=checkbox][data-cat]").forEach(cb => {
    const c = cb.getAttribute("data-cat");
    if (c) enabledCategories.add(c);
    cb.checked = true;
  });
  syncFolderCheckboxes();
  saveEnabledCategorySelection();
  applyFiltersAndRender();
}

function safeJsonParse(text, fallback) {
  try {
    return JSON.parse(text);
  } catch {
    return fallback;
  }
}

async function loadRemoteCategoryConfig() {
  try {
    const [metaR, orderR, foldersR, assignmentsR] = await Promise.all([
      fetch(CAT_META_URL, { cache: "no-store" }),
      fetch(CAT_ORDER_URL, { cache: "no-store" }),
      fetch(CAT_FOLDERS_URL, { cache: "no-store" }),
      fetch(CAT_ASSIGNMENTS_URL, { cache: "no-store" })
    ]);
    if (metaR.ok) {
      const meta = await metaR.json();
      if (meta && typeof meta === "object") categoryMeta = meta;
    }
    if (orderR.ok) {
      const ord = await orderR.json();
      if (Array.isArray(ord)) categoryOrder = ord;
    }
    if (foldersR.ok) {
      const folders = await foldersR.json();
      if (Array.isArray(folders)) categoryFolders = folders;
    }
    if (assignmentsR.ok) {
      const assignments = await assignmentsR.json();
      if (assignments && typeof assignments === "object") categoryFolderAssignments = assignments;
    }
  } catch (e) {
    console.warn("Category config load failed (using defaults/local):", e);
  }
  delete categoryMeta.other;
  categoryOrder = categoryOrder.filter(category => category !== "other");
}

function loadLocalState() {
  const localOrder = safeJsonParse(localStorage.getItem(STORAGE_CAT_ORDER) || "[]", []);
  const localMeta = safeJsonParse(localStorage.getItem(STORAGE_CAT_META) || "{}", {});
  const localLootCatalog = safeJsonParse(localStorage.getItem(STORAGE_LOOT_CATALOG) || "[]", []);
  const hasLocalFolders = localStorage.getItem(STORAGE_CAT_FOLDERS) !== null;
  const hasLocalAssignments = localStorage.getItem(STORAGE_CAT_ASSIGNMENTS) !== null;
  const savedCollapsedFolders = safeJsonParse(localStorage.getItem(STORAGE_CAT_FOLDERS_COLLAPSED) || "[]", []);
  const localFolders = safeJsonParse(localStorage.getItem(STORAGE_CAT_FOLDERS) || "[]", []);
  const localAssignments = safeJsonParse(localStorage.getItem(STORAGE_CAT_ASSIGNMENTS) || "{}", {});
  const savedPresets = safeJsonParse(localStorage.getItem(STORAGE_PRESETS) || "[]", []);
  const savedChangeLog = safeJsonParse(localStorage.getItem(STORAGE_CHANGE_LOG) || "[]", []);
  categoryPresets = Array.isArray(savedPresets) ? savedPresets.filter(p => p && typeof p.name === "string" && Array.isArray(p.categories)).map(p => ({ id: String(p.id || crypto.randomUUID()), name: p.name, categories: p.categories.filter(c => typeof c === "string" && c !== "other") })) : [];
  changeLog = Array.isArray(savedChangeLog) ? savedChangeLog.filter(entry => entry && typeof entry.id === "string" && typeof entry.label === "string").slice(0, 100) : [];

  if (Array.isArray(localOrder) && localOrder.length) categoryOrder = localOrder;
  if (Array.isArray(localLootCatalog)) lootCatalog = localLootCatalog;
  if (hasLocalFolders && Array.isArray(localFolders)) categoryFolders = localFolders.filter(folder => folder && typeof folder.id === "string" && typeof folder.name === "string");
  if (hasLocalAssignments && localAssignments && typeof localAssignments === "object" && !Array.isArray(localAssignments)) categoryFolderAssignments = localAssignments;
  if (Array.isArray(savedCollapsedFolders)) collapsedCategoryFolders = new Set(savedCollapsedFolders.filter(id => typeof id === "string"));

  if (localMeta && typeof localMeta === "object" && Object.keys(localMeta).length) {
    const packagedMeta = { ...(categoryMeta || {}) };
    categoryMeta = { ...(categoryMeta || {}), ...localMeta };
    // Replace legacy bundled icon paths with the current packaged category art.
    // User-uploaded icons use the custom-icon:* asset key and remain untouched.
    for (const [category, defaults] of Object.entries(packagedMeta)) {
      const localIcon = localMeta?.[category]?.icon;
      if (defaults?.icon && typeof localIcon === "string" && localIcon.startsWith("icons/")) {
        categoryMeta[category] = { ...categoryMeta[category], icon: defaults.icon };
      }
    }
  }
  delete categoryMeta.other;
  categoryOrder = categoryOrder.filter(category => category !== "other");
  renderCategoryPresets();
}

function snapshotPointList(points = rawPoints) {
  return new Map((Array.isArray(points) ? points : []).map((point, index) => [
    point.id,
    { point: JSON.parse(JSON.stringify(point)), index }
  ]));
}

function sameValue(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}

function createPointChange(beforeEntry, afterEntry) {
  const before = beforeEntry?.point || null;
  const after = afterEntry?.point || null;
  const point = after || before;
  const fields = [...new Set([...Object.keys(before || {}), ...Object.keys(after || {})])]
    .filter(key => !sameValue(before?.[key], after?.[key]));
  const positionOnly = fields.length > 0 && fields.every(key => key === "x" || key === "y");
  const type = !before ? "add" : !after ? "delete" : positionOnly ? "move" : "edit";
  const title = point?.name || getCategoryTitle(point?.category) || point?.category || "метка";
  const fieldLabels = { name: "название", desc: "описание", category: "категория", descriptionImage: "картинка описания", markerIcon: "индивидуальная иконка", loot: "добываемые предметы", x: "координата X", y: "координата Y" };
  const shortValue = value => {
    const text = String(value || "").trim();
    if (!text) return "пусто";
    return `«${text.length > 48 ? `${text.slice(0, 45)}…` : text}»`;
  };
  let label = "";
  let details = "";
  if (type === "add") {
    label = `Добавлена метка «${title}»`;
    details = `Категория: ${getCategoryTitle(after.category) || after.category}; X ${after.x}, Y ${after.y}`;
  } else if (type === "delete") {
    label = `Удалена метка «${title}»`;
    details = `Категория: ${getCategoryTitle(before.category) || before.category}; X ${before.x}, Y ${before.y}`;
  } else if (type === "move") {
    label = `Перемещена метка «${title}»`;
    details = `X ${before.x}, Y ${before.y} → X ${after.x}, Y ${after.y}`;
  } else {
    label = `Изменена метка «${title}»`;
    details = fields.map(key => {
      if (key === "name") return `Название: ${shortValue(before.name)} → ${shortValue(after.name)}`;
      if (key === "desc") return `Описание: ${shortValue(before.desc)} → ${shortValue(after.desc)}`;
      if (key === "category") return `Категория: ${getCategoryTitle(before.category) || before.category} → ${getCategoryTitle(after.category) || after.category}`;
      if (key === "descriptionImage") return `Картинка: ${!before.descriptionImage ? "добавлена" : !after.descriptionImage ? "удалена" : "заменена"}`;
      if (key === "markerIcon") return `Индивидуальная иконка: ${!before.markerIcon ? "добавлена" : !after.markerIcon ? "удалена, используется иконка категории" : "заменена"}`;
      if (key === "loot") return `Что добывается: ${shortValue((before.loot || []).join(", "))} → ${shortValue((after.loot || []).join(", "))}`;
      return fieldLabels[key] || key;
    }).join(" · ");
  }
  return {
    id: crypto.randomUUID(),
    at: new Date().toISOString(),
    actor: currentRole === "owner" ? "Владелец" : "Редактор",
    type,
    pointId: point.id,
    label,
    details,
    fields,
    categories: [...new Set([before?.category, after?.category].filter(category => typeof category === "string" && category))],
    before,
    after,
    beforeIndex: beforeEntry?.index ?? null,
    afterIndex: afterEntry?.index ?? null,
    undoneAt: null,
    undoneBy: null
  };
}

function capturePointJournalBaseline() {
  pointJournalSnapshot = snapshotPointList();
}

function recordPointChanges() {
  const current = snapshotPointList();
  if (!pointJournalSnapshot) {
    pointJournalSnapshot = current;
    return;
  }
  const changes = [];
  for (const [id, beforeEntry] of pointJournalSnapshot) {
    const afterEntry = current.get(id);
    if (!afterEntry || !sameValue(beforeEntry.point, afterEntry.point)) {
      changes.push(createPointChange(beforeEntry, afterEntry));
    }
  }
  for (const [id, afterEntry] of current) {
    if (!pointJournalSnapshot.has(id)) changes.push(createPointChange(null, afterEntry));
  }
  if (changes.length) {
    changeLog = [...changes.reverse(), ...changeLog].slice(0, 100);
    if ($changeJournalPanel?.classList.contains("journalDrawer--open")) renderChangeJournalPanel();
  }
  pointJournalSnapshot = current;
}

function saveLocalState({ recordChanges = true, syncCloud = true } = {}) {
  if (recordChanges) recordPointChanges();
  else capturePointJournalBaseline();
  localStorage.setItem(STORAGE_CAT_ORDER, JSON.stringify(categoryOrder));
  localStorage.setItem(STORAGE_CAT_META, JSON.stringify(categoryMeta));
  localStorage.setItem(STORAGE_CAT_FOLDERS, JSON.stringify(categoryFolders));
  localStorage.setItem(STORAGE_CAT_ASSIGNMENTS, JSON.stringify(categoryFolderAssignments));
  localStorage.setItem(STORAGE_CAT_FOLDERS_COLLAPSED, JSON.stringify([...collapsedCategoryFolders]));
  localStorage.setItem(STORAGE_POINTS, JSON.stringify(rawPoints));
  localStorage.setItem(STORAGE_CHANGE_LOG, JSON.stringify(changeLog));
  localStorage.setItem(STORAGE_LOOT_CATALOG, JSON.stringify(lootCatalog));
  persistPendingCategoryConfig();
  if (syncCloud) scheduleCloudSave();
}

let globalSaveProgressTimer = null;
let globalSaveProgressValue = 0;
let globalSaveProgressHideTimer = null;
function showGlobalSaveProgress(state = "working", message = "Сохраняем изменения…") {
  let panel = document.getElementById("globalSaveProgress");
  if (!panel) {
    panel = document.createElement("div");
    panel.id = "globalSaveProgress";
    panel.className = "globalSaveProgress";
    panel.setAttribute("role", "status");
    panel.setAttribute("aria-live", "polite");
    panel.innerHTML = '<div class="globalSaveProgress__top"><span class="globalSaveProgress__message"></span><span class="globalSaveProgress__result"><span class="globalSaveProgress__check" aria-hidden="true" hidden>✓</span><b class="globalSaveProgress__percent">0%</b></span></div><div class="globalSaveProgress__track"><span></span></div><button class="globalSaveProgress__retry" type="button" hidden>Повторить сохранение</button>';
    document.body.appendChild(panel);
    panel.querySelector(".globalSaveProgress__retry").addEventListener("click", async () => {
      const retry = panel.querySelector(".globalSaveProgress__retry");
      retry.hidden = true;
      showGlobalSaveProgress("working", "Повторно сохраняем изменения…");
      const ok = await saveCloudState();
      finishGlobalSaveProgress(ok);
    });
  }
  clearTimeout(globalSaveProgressHideTimer);
  globalSaveProgressHideTimer = null;
  panel.classList.add("globalSaveProgress--visible");
  panel.classList.toggle("globalSaveProgress--error", state === "error");
  panel.classList.toggle("globalSaveProgress--success", state === "success");
  panel.querySelector(".globalSaveProgress__message").textContent = message;
  panel.querySelector(".globalSaveProgress__percent").textContent = `${Math.round(globalSaveProgressValue)}%`;
  panel.querySelector(".globalSaveProgress__track span").style.width = `${globalSaveProgressValue}%`;
  panel.querySelector(".globalSaveProgress__retry").hidden = state !== "error";
  panel.querySelector(".globalSaveProgress__check").hidden = state !== "success";
  if (state === "working" && !globalSaveProgressTimer) {
    globalSaveProgressTimer = setInterval(() => {
      globalSaveProgressValue = Math.min(92, globalSaveProgressValue + (globalSaveProgressValue < 60 ? 3 : globalSaveProgressValue < 82 ? 1.2 : 0.25));
      const percent = panel.querySelector(".globalSaveProgress__percent");
      const fill = panel.querySelector(".globalSaveProgress__track span");
      if (percent) percent.textContent = `${Math.round(globalSaveProgressValue)}%`;
      if (fill) fill.style.width = `${globalSaveProgressValue}%`;
    }, 180);
  }
}
function finishGlobalSaveProgress(success) {
  clearInterval(globalSaveProgressTimer);
  globalSaveProgressTimer = null;
  globalSaveProgressValue = 100;
  const panel = document.getElementById("globalSaveProgress");
  if (!panel) return;
  panel.classList.toggle("globalSaveProgress--error", !success);
  panel.classList.toggle("globalSaveProgress--success", !!success);
  panel.querySelector(".globalSaveProgress__message").textContent = success ? "Сохранение прошло успешно" : `Не удалось сохранить: ${lastCloudSaveError || "проверьте подключение"}`;
  panel.querySelector(".globalSaveProgress__percent").textContent = "100%";
  panel.querySelector(".globalSaveProgress__track span").style.width = "100%";
  panel.querySelector(".globalSaveProgress__retry").hidden = !!success || lastCloudSaveError.includes("Карту уже изменил другой редактор");
  if (success) {
    globalSaveProgressHideTimer = setTimeout(() => {
      panel.classList.remove("globalSaveProgress--visible");
      globalSaveProgressHideTimer = null;
    }, 3500);
  }
}
function refreshMapConflictButton() {
  const status = document.getElementById("syncStatus");
  const parent = status?.parentElement;
  if (!parent) return;
  let button = document.getElementById("mapConflictResolveBtn");
  const hasDraft = !!localStorage.getItem(mapConflictDraftStorageKey());
  if (!hasDraft) { button?.remove(); return; }
  if (!button) {
    button = document.createElement("button");
    button.id = "mapConflictResolveBtn";
    button.type = "button";
    button.className = "btn btn--ghost";
    button.style.cssText = "font-size:12px;padding:4px 8px;margin-left:8px;";
    button.textContent = "Разрешить конфликт";
    button.addEventListener("click", () => { void openMapConflictResolver(); });
    parent.appendChild(button);
  }
}
function setSyncStatus(message, failed = false) {
  const status = document.getElementById("syncStatus");
  if (!status) return;
  status.textContent = message;
  status.classList.toggle("hint--error", !!failed);
  refreshMapConflictButton();
}

function setPointImageUploadStatus(message, state = "working") {
  for (const id of ["pDescriptionImageStatus", "pMarkerIconStatus"]) {
    const status = document.getElementById(id);
    const progress = document.getElementById(id + "Progress");
    if (status) {
      status.textContent = message;
      status.classList.toggle("fileHelp--error", state === "error");
      status.classList.toggle("fileHelp--success", state === "done");
    }
    if (progress) {
      progress.hidden = state === "idle";
      progress.classList.toggle("imageUploadProgress--done", state === "done");
      progress.classList.toggle("imageUploadProgress--error", state === "error");
      progress.setAttribute("aria-label", state === "done" ? "Загрузка завершена" : state === "error" ? "Ошибка загрузки" : "Идёт загрузка");
    }
  }
}

function currentMapPayload() {
  return {
    format: "putevoy-atlas-state-v1",
    points: rawPoints,
    categoryOrder,
    categoryMeta,
    lootCatalog,
    categoryFolders,
    categoryFolderAssignments,
    mapBackground: assetCache.has("mapBackground") ? "mapBackground" : null,
    changeLog
  };
}

function persistPendingCategoryConfig() {
  const nextPayload = currentMapPayload();
  const basePayload = cloudSyncedPayload
    || (initialMapBaselineAvailable && initialMapState ? initialMapState : null);
  // saveLocalState is also used for local-only UI actions (for example,
  // collapsing a category folder). Do not turn those actions into a pending
  // cloud category save that runs later during an auth refresh or page reload.
  if (basePayload && !hasPendingCategoryConfigChanges(basePayload, nextPayload)) {
    localStorage.removeItem(STORAGE_PENDING_CATEGORY_CONFIG);
    return;
  }
  localStorage.setItem(STORAGE_PENDING_CATEGORY_CONFIG, JSON.stringify({
    id: crypto.randomUUID(),
    categoryOrder,
    categoryMeta,
    lootCatalog,
    categoryFolders,
    categoryFolderAssignments
  }));
}

function readPendingCategoryConfig() {
  const pending = safeJsonParse(localStorage.getItem(STORAGE_PENDING_CATEGORY_CONFIG) || "null", null);
  if (!pending || typeof pending.id !== "string") return null;
  if (!Array.isArray(pending.categoryOrder) || !pending.categoryMeta || typeof pending.categoryMeta !== "object"
    || !Array.isArray(pending.categoryFolders) || !pending.categoryFolderAssignments
    || typeof pending.categoryFolderAssignments !== "object") return null;
  return pending;
}

function applyPendingCategoryConfig(pending) {
  if (!pending) return;
  categoryOrder = pending.categoryOrder.filter(category => typeof category === "string" && category !== "other");
  categoryMeta = { ...pending.categoryMeta };
  delete categoryMeta.other;
  if (Array.isArray(pending.lootCatalog)) lootCatalog = normalizeLootCatalog(pending.lootCatalog);
  categoryFolders = pending.categoryFolders.filter(folder => folder && typeof folder.id === "string" && typeof folder.name === "string");
  categoryFolderAssignments = { ...pending.categoryFolderAssignments };
  normalizeLootData();
}

function captureLegacyLocalCategoryConfig() {
  const localMeta = safeJsonParse(localStorage.getItem(STORAGE_CAT_META) || "{}", {});
  const localFolders = safeJsonParse(localStorage.getItem(STORAGE_CAT_FOLDERS) || "[]", []);
  const localAssignments = safeJsonParse(localStorage.getItem(STORAGE_CAT_ASSIGNMENTS) || "{}", {});
  return {
    hasLocalMeta: localStorage.getItem(STORAGE_CAT_META) !== null,
    meta: localMeta && typeof localMeta === "object" && !Array.isArray(localMeta) ? localMeta : {},
    folders: Array.isArray(localFolders) ? localFolders : [],
    assignments: localAssignments && typeof localAssignments === "object" && !Array.isArray(localAssignments) ? localAssignments : {}
  };
}

function restoreLegacyLocalCategoryConfig(localConfig) {
  if (!localConfig) return false;
  let restored = false;

  // Recover category artwork uploaded by an earlier version if the cloud save did not finish.
  if (localConfig.hasLocalMeta) {
    for (const [category, localMeta] of Object.entries(localConfig.meta)) {
      const localIcon = localMeta?.icon;
      if (typeof localIcon !== "string" || !localIcon.startsWith("custom-icon:") || !assetCache.has(localIcon)) continue;
      if (categoryMeta?.[category]?.icon === localIcon) continue;
      categoryMeta[category] = { ...(categoryMeta[category] || {}), ...(localMeta || {}), icon: localIcon };
      restored = true;
    }
  }

  const existingFolderIds = new Set(categoryFolders.map(folder => folder.id));
  const localOnlyFolders = localConfig.folders.filter(folder => folder && typeof folder.id === "string"
    && typeof folder.name === "string" && !existingFolderIds.has(folder.id));
  if (localOnlyFolders.length) {
    categoryFolders = [...categoryFolders, ...localOnlyFolders];
    const restoredFolderIds = new Set(localOnlyFolders.map(folder => folder.id));
    for (const [category, folderId] of Object.entries(localConfig.assignments)) {
      if (restoredFolderIds.has(folderId)) categoryFolderAssignments[category] = folderId;
    }
    restored = true;
  }

  if (restored) persistPendingCategoryConfig();
  return restored;
}

function cloudAssetPath(key) {
  if (key === "mapBackground") return "maps/main";
  if (key.startsWith("custom-icon:")) return `icons/${key.slice("custom-icon:".length)}`;
  if (key.startsWith("custom-description:")) return `descriptions/${key.slice("custom-description:".length)}`;
  return "";
}

function imageDataUrlToBlob(dataUrl) {
  const match = /^data:([^;,]+);base64,(.+)$/.exec(String(dataUrl || ""));
  if (!match) throw new Error("Изображение не удалось прочитать для загрузки");
  const binary = atob(match[2]);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
  return new Blob([bytes], { type: match[1] });
}

function hasPendingCloudAssets() {
  const payload = currentMapPayload();
  const referenced = new Set();
  if (payload.mapBackground) referenced.add(payload.mapBackground);
  for (const meta of Object.values(payload.categoryMeta || {})) {
    if (typeof meta?.icon === "string" && cloudAssetPath(meta.icon)) referenced.add(meta.icon);
  }
  for (const point of payload.points || []) {
    if (typeof point?.descriptionImage === "string" && cloudAssetPath(point.descriptionImage)) referenced.add(point.descriptionImage);
    if (typeof point?.markerIcon === "string" && cloudAssetPath(point.markerIcon)) referenced.add(point.markerIcon);
  }
  return [...referenced].some(key => {
    const value = assetCache.get(key);
    if (typeof value !== "string" || !value.startsWith("data:")) return false;
    try { return localStorage.getItem(`buzmap_asset_synced_v1:${key}`) !== "1"; }
    catch { return true; }
  });
}
async function uploadPendingAssets() {
  const payload = currentMapPayload();
  const referenced = new Set();
  if (payload.mapBackground) referenced.add(payload.mapBackground);
  for (const meta of Object.values(payload.categoryMeta || {})) {
    if (typeof meta?.icon === "string" && cloudAssetPath(meta.icon)) referenced.add(meta.icon);
  }
  for (const point of payload.points || []) {
    if (typeof point?.descriptionImage === "string" && cloudAssetPath(point.descriptionImage)) referenced.add(point.descriptionImage);
    if (typeof point?.markerIcon === "string" && cloudAssetPath(point.markerIcon)) referenced.add(point.markerIcon);
  }
  for (const key of referenced) {
    if (String(assetCache.get(key) || "").startsWith("data:") && localStorage.getItem(`buzmap_asset_synced_v1:${key}`) !== "1") {
      dirtyAssetKeys.add(key);
    }
  }
  for (const key of [...dirtyAssetKeys]) {
    if (!referenced.has(key)) {
      dirtyAssetKeys.delete(key);
      continue;
    }
    const dataUrl = assetCache.get(key);
    const path = cloudAssetPath(key);
    if (!dataUrl || !path || !String(dataUrl).startsWith("data:")) continue;
    const blob = imageDataUrlToBlob(dataUrl);
    const { error } = await supabaseClient.storage.from(ASSET_BUCKET).upload(path, blob, {
      upsert: true,
      contentType: blob.type
    });
    if (error) throw error;
    localStorage.setItem(`buzmap_asset_synced_v1:${key}`, "1");
    dirtyAssetKeys.delete(key);
  }
}

const MAP_SYNC_DB_NAME = "buzmap-sync-v1";
let mapSyncDbPromise = null;
function openMapSyncDb() {
  if (!("indexedDB" in window)) return Promise.reject(new Error("IndexedDB недоступна"));
  if (!mapSyncDbPromise) mapSyncDbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(MAP_SYNC_DB_NAME, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains("state")) db.createObjectStore("state");
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("Не удалось открыть IndexedDB"));
  });
  return mapSyncDbPromise;
}
function normalizeMapOperationQueueRecord(value) {
  if (Array.isArray(value)) return { format: "buzmap-operation-queue-v1", version: 0, queue: value, legacy: true };
  if (!value || value.format !== "buzmap-operation-queue-v1" || !Array.isArray(value.queue)) return null;
  return {
    format: "buzmap-operation-queue-v1",
    version: Math.max(0, Number(value.version) || 0),
    queue: value.queue,
    legacy: false
  };
}
function selectMapOperationQueueRecord(localValue, indexedValue) {
  const localRecord = normalizeMapOperationQueueRecord(localValue);
  const indexedRecord = normalizeMapOperationQueueRecord(indexedValue);
  if (!localRecord) return indexedRecord;
  if (!indexedRecord) return localRecord;
  if (localRecord.version !== indexedRecord.version) {
    return localRecord.version > indexedRecord.version ? localRecord : indexedRecord;
  }
  if (localRecord.version > 0) {
    // IndexedDB is the coordinated primary store. Equal-version disagreement
    // can only arise from simultaneous writers; prefer its serialized record.
    return indexedRecord;
  }
  // Merge only legacy unversioned queues from pre-migration clients.
  const merged = new Map([...localRecord.queue, ...indexedRecord.queue].map(operation => [operation.operation_id, operation]));
  return { format: "buzmap-operation-queue-v1", version: 0, queue: [...merged.values()], legacy: true };
}
function readLocalMapOperationQueueRecord(localKey = mapOperationQueueStorageKey()) {
  try {
    return normalizeMapOperationQueueRecord(JSON.parse(localStorage.getItem(localKey) || "null"));
  } catch {
    return null;
  }
}
function readMapOperationQueue() {
  return readLocalMapOperationQueueRecord()?.queue || [];
}
async function readIndexedDbMapOperationQueueRecord(db, dbKey) {
  return await new Promise((resolve, reject) => {
    const tx = db.transaction("state", "readonly");
    const request = tx.objectStore("state").get(dbKey);
    request.onsuccess = () => resolve(normalizeMapOperationQueueRecord(request.result));
    request.onerror = () => reject(request.error || new Error("Не удалось прочитать очередь из IndexedDB"));
  });
}
async function writeMapOperationQueueRecordToDb(db, dbKey, record) {
  await new Promise((resolve, reject) => {
    const tx = db.transaction("state", "readwrite");
    tx.objectStore("state").put(record, dbKey);
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error || new Error("Не удалось записать очередь в IndexedDB"));
    tx.onabort = () => reject(tx.error || new Error("Запись очереди в IndexedDB отменена"));
  });
}
async function writeMapOperationQueue(queue) {
  const localKey = mapOperationQueueStorageKey();
  const dbKey = mapOperationQueueDbKey();
  const localRecord = readLocalMapOperationQueueRecord(localKey);
  let record = null;
  let indexedSaved = false;
  let localSaved = false;

  // IndexedDB read/write transaction serializes version allocation across tabs.
  try {
    const db = await openMapSyncDb();
    record = await new Promise((resolve, reject) => {
      const tx = db.transaction("state", "readwrite");
      const store = tx.objectStore("state");
      const request = store.get(dbKey);
      let nextRecord = null;
      request.onsuccess = () => {
        const indexedRecord = normalizeMapOperationQueueRecord(request.result);
        const version = Math.max(localRecord?.version || 0, indexedRecord?.version || 0) + 1;
        nextRecord = {
          format: "buzmap-operation-queue-v1",
          version,
          queue,
          updatedAt: new Date().toISOString()
        };
        store.put(nextRecord, dbKey);
      };
      request.onerror = () => reject(request.error || new Error("Не удалось прочитать текущую очередь"));
      tx.oncomplete = () => resolve(nextRecord);
      tx.onerror = () => reject(tx.error || new Error("Не удалось обновить очередь в IndexedDB"));
      tx.onabort = () => reject(tx.error || new Error("Обновление очереди в IndexedDB отменено"));
    });
    indexedSaved = true;
  } catch (error) {
    console.warn("Не удалось записать очередь в IndexedDB:", error);
  }

  // If IndexedDB is unavailable, the local record's incremented version acts
  // as a tombstone-aware fallback. A later stale IndexedDB copy has lower version.
  if (!record) {
    record = {
      format: "buzmap-operation-queue-v1",
      version: (localRecord?.version || 0) + 1,
      queue,
      updatedAt: new Date().toISOString()
    };
  }
  try {
    localStorage.setItem(localKey, JSON.stringify(record));
    localSaved = true;
  } catch (error) {
    console.warn("Не удалось обновить резервную очередь в localStorage:", error);
  }
  if (!indexedSaved && !localSaved) {
    throw new Error("Не удалось сохранить очередь изменений ни в IndexedDB, ни в localStorage.");
  }
}
async function hydrateMapOperationQueue() {
  const localKey = mapOperationQueueStorageKey();
  const dbKey = mapOperationQueueDbKey();
  const localRecord = readLocalMapOperationQueueRecord(localKey);
  let indexedRecord = null;
  let db = null;
  try {
    db = await openMapSyncDb();
    indexedRecord = await readIndexedDbMapOperationQueueRecord(db, dbKey);
  } catch (error) {
    console.warn("Не удалось прочитать очередь из IndexedDB:", error);
  }

  const selected = selectMapOperationQueueRecord(localRecord, indexedRecord);
  if (!selected) return [];

  // Upgrade old array-only queues and synchronize the winning version to both
  // stores. Empty queues are persisted records too, so older non-empty copies
  // cannot be merged back after a successful clear.
  const record = selected.legacy
    ? { format: "buzmap-operation-queue-v1", version: Math.max(1, selected.version + 1), queue: selected.queue, updatedAt: new Date().toISOString() }
    : selected;
  try { localStorage.setItem(localKey, JSON.stringify(record)); } catch {}
  if (db) {
    try { await writeMapOperationQueueRecordToDb(db, dbKey, record); } catch (error) {
      console.warn("Не удалось синхронизировать версию очереди в IndexedDB:", error);
    }
  }
  return record.queue;
}
function applyMapOperationsToPayload(base, operations) {
  const payload = JSON.parse(JSON.stringify(base || {}));
  payload.points = Array.isArray(payload.points) ? payload.points : [];
  payload.categoryMeta = payload.categoryMeta && typeof payload.categoryMeta === "object" ? payload.categoryMeta : {};
  payload.categoryFolderAssignments = payload.categoryFolderAssignments && typeof payload.categoryFolderAssignments === "object" ? payload.categoryFolderAssignments : {};
  payload.categoryFolders = Array.isArray(payload.categoryFolders) ? payload.categoryFolders : [];
  payload.categoryOrder = Array.isArray(payload.categoryOrder) ? payload.categoryOrder : [];
  payload.lootCatalog = Array.isArray(payload.lootCatalog) ? payload.lootCatalog : [];
  payload.changeLog = Array.isArray(payload.changeLog) ? payload.changeLog : [];
  for (const operation of operations || []) {
    if (operation.type === "point_add") {
      const id = operation.point?.id;
      if (id && !payload.points.some(point => point.id === id)) payload.points.push(operation.point);
    } else if (operation.type === "point_patch") {
      const point = payload.points.find(item => item.id === operation.point_id);
      if (!point) continue;
      for (const [key, value] of Object.entries(operation.changes || {})) {
        if ((operation.remove || []).includes(key)) delete point[key];
        else point[key] = value;
      }
    } else if (operation.type === "point_delete") {
      payload.points = payload.points.filter(point => point.id !== operation.point_id);
    } else if (operation.type === "category_meta_patch") {
      const entry = { ...(payload.categoryMeta[operation.category_id] || {}) };
      for (const [key, value] of Object.entries(operation.changes || {})) {
        if ((operation.remove || []).includes(key)) delete entry[key];
        else entry[key] = value;
      }
      payload.categoryMeta[operation.category_id] = entry;
    } else if (operation.type === "category_meta_delete") {
      delete payload.categoryMeta[operation.category_id];
    } else if (operation.type === "folder_assignment") {
      if (operation.action === "remove") delete payload.categoryFolderAssignments[operation.category_id];
      else payload.categoryFolderAssignments[operation.category_id] = operation.folder_id;
    } else if (operation.type === "category_folder_upsert") {
      const index = payload.categoryFolders.findIndex(folder => folder.id === operation.folder.id);
      if (index >= 0) payload.categoryFolders[index] = operation.folder;
      else payload.categoryFolders.splice(Math.max(0, Math.min(operation.position ?? payload.categoryFolders.length, payload.categoryFolders.length)), 0, operation.folder);
    } else if (operation.type === "category_folder_delete") {
      payload.categoryFolders = payload.categoryFolders.filter(folder => folder.id !== operation.folder_id);
      for (const [categoryId, folderId] of Object.entries(payload.categoryFolderAssignments)) {
        if (folderId === operation.folder_id) delete payload.categoryFolderAssignments[categoryId];
      }
    } else if (operation.type === "category_folder_reorder") {
      const rank = new Map((operation.order || []).map((id, index) => [id, index]));
      const known = payload.categoryFolders.filter(folder => rank.has(folder.id)).sort((a, b) => rank.get(a.id) - rank.get(b.id));
      const unknown = payload.categoryFolders.filter(folder => !rank.has(folder.id));
      payload.categoryFolders = [...known, ...unknown];
    } else if (operation.type === "loot_catalog_item") {
      const exists = payload.lootCatalog.includes(operation.label);
      if (operation.action === "remove") payload.lootCatalog = payload.lootCatalog.filter(item => item !== operation.label);
      else if (!exists) payload.lootCatalog.push(operation.label);
    } else if (operation.type === "category_order_item") {
      if (operation.action === "remove") payload.categoryOrder = payload.categoryOrder.filter(id => id !== operation.category_id);
      else if (operation.action === "add" && !payload.categoryOrder.includes(operation.category_id)) {
        payload.categoryOrder.splice(Math.max(0, Math.min(operation.position ?? payload.categoryOrder.length, payload.categoryOrder.length)), 0, operation.category_id);
      }
    } else if (operation.type === "category_order_reorder") {
      const rank = new Map((operation.order || []).map((id, index) => [id, index]));
      const known = payload.categoryOrder.filter(id => rank.has(id)).sort((a, b) => rank.get(a) - rank.get(b));
      const unknown = payload.categoryOrder.filter(id => !rank.has(id));
      payload.categoryOrder = [...known, ...unknown];
    } else if (operation.type === "change_log_add") {
      if (!payload.changeLog.some(entry => entry.id === operation.entry.id)) {
        payload.changeLog.unshift(operation.entry);
        payload.changeLog = payload.changeLog.slice(0, 100);
      }
    } else if (operation.type === "payload_patch") {
      for (const [key, value] of Object.entries(operation.changes || {})) {
        if ((operation.remove || []).includes(key)) delete payload[key];
        else payload[key] = value;
      }
    }
  }
  return payload;
}
function rebaseQueuedMapOperations(remotePayload, operations) {
  let projected = JSON.parse(JSON.stringify(remotePayload || {}));
  const rebased = [];
  const pointIdRemap = new Map();
  for (const original of operations || []) {
    const operation = JSON.parse(JSON.stringify(original));
    if (operation.point_id && pointIdRemap.has(operation.point_id)) {
      operation.point_id = pointIdRemap.get(operation.point_id);
      if (operation.base_point) operation.base_point.id = operation.point_id;
    }
    // Explicit conflict resolution is a new intent. Give it a new id so an
    // earlier successful partial batch cannot cause the chosen override to be
    // mistaken for an already-applied request by the idempotency ledger.
    operation.operation_id = crypto.randomUUID();
    if (operation.type === "point_patch") {
      const point = (projected.points || []).find(item => item.id === operation.point_id);
      if (!point) {
        if (!operation.base_point || typeof operation.base_point !== "object") continue;
        const restoredPoint = JSON.parse(JSON.stringify(operation.base_point));
        restoredPoint.id = operation.point_id;
        for (const [key, value] of Object.entries(operation.changes || {})) {
          if ((operation.remove || []).includes(key)) delete restoredPoint[key];
          else restoredPoint[key] = value;
        }
        operation.type = "point_add";
        operation.point = restoredPoint;
        delete operation.point_id;
        delete operation.base;
        delete operation.base_present;
        delete operation.remove;
      } else {
        operation.base = {};
        operation.base_present = [];
      for (const key of Object.keys(operation.changes || {})) {
        const present = Object.prototype.hasOwnProperty.call(point, key);
        if (present) {
          operation.base_present.push(key);
          operation.base[key] = point[key];
        }
      }
      }
    } else if (operation.type === "point_delete") {
      const point = (projected.points || []).find(item => item.id === operation.point_id);
      if (!point) continue;
      operation.base_point = point;
    } else if (operation.type === "point_add") {
      const originalPointId = operation.point?.id;
      const existing = (projected.points || []).find(item => item.id === originalPointId);
      if (existing && JSON.stringify(existing) === JSON.stringify(operation.point)) continue;
      if (existing) {
        const replacementPointId = crypto.randomUUID();
        pointIdRemap.set(originalPointId, replacementPointId);
        operation.point.id = replacementPointId;
      }
    } else if (operation.type === "category_meta_patch") {
      const entry = projected.categoryMeta?.[operation.category_id] || {};
      operation.base_values = {};
      operation.base_present = [];
      for (const key of Object.keys(operation.changes || {})) {
        if (Object.prototype.hasOwnProperty.call(entry, key)) {
          operation.base_present.push(key);
          operation.base_values[key] = entry[key];
        }
      }
    } else if (operation.type === "category_meta_delete") {
      const entry = projected.categoryMeta?.[operation.category_id];
      if (entry === undefined) continue;
      operation.base_value = entry;
    } else if (operation.type === "folder_assignment") {
      const assignments = projected.categoryFolderAssignments || {};
      if (operation.action === "set" && !(projected.categoryFolders || []).some(folder => folder.id === operation.folder_id)) {
        const snapshot = operation.folder_snapshot;
        if (!snapshot) continue;
        const restoreFolder = {
          operation_id: crypto.randomUUID(),
          type: "category_folder_upsert",
          folder: snapshot,
          base_exists: false,
          position: (projected.categoryFolders || []).length
        };
        rebased.push(restoreFolder);
        projected = applyMapOperationsToPayload(projected, [restoreFolder]);
      }
      operation.base_present = Object.prototype.hasOwnProperty.call(assignments, operation.category_id);
      operation.base_value = operation.base_present ? assignments[operation.category_id] : null;
      if (operation.action === "remove" && !operation.base_present) continue;
      if (operation.action === "set" && operation.base_present && operation.base_value === operation.folder_id) continue;
    } else if (operation.type === "category_folder_upsert") {
      const folder = (projected.categoryFolders || []).find(item => item.id === operation.folder?.id);
      operation.base_exists = !!folder;
      if (folder) operation.base_folder = folder;
      else delete operation.base_folder;
      if (folder && JSON.stringify(folder) === JSON.stringify(operation.folder)) continue;
    } else if (operation.type === "category_folder_delete") {
      const folder = (projected.categoryFolders || []).find(item => item.id === operation.folder_id);
      if (!folder) continue;
      operation.base_folder = folder;
    } else if (operation.type === "category_folder_reorder") {
      const currentIds = (projected.categoryFolders || []).map(item => item.id);
      const relevant = new Set(operation.base_order || []);
      operation.base_order = currentIds.filter(id => relevant.has(id));
      operation.order = (operation.order || []).filter(id => currentIds.includes(id));
      if (operation.base_order.join("|") === operation.order.join("|")) continue;
    } else if (operation.type === "loot_catalog_item") {
      const exists = (projected.lootCatalog || []).includes(operation.label);
      if ((operation.action === "add" && exists) || (operation.action === "remove" && !exists)) continue;
    } else if (operation.type === "category_order_item") {
      const exists = (projected.categoryOrder || []).includes(operation.category_id);
      if ((operation.action === "add" && exists) || (operation.action === "remove" && !exists)) continue;
    } else if (operation.type === "category_order_reorder") {
      const current = projected.categoryOrder || [];
      const relevant = new Set(operation.base_order || []);
      operation.base_order = current.filter(id => relevant.has(id));
      operation.order = (operation.order || []).filter(id => current.includes(id));
      if (operation.base_order.join("|") === operation.order.join("|")) continue;
    } else if (operation.type === "change_log_add") {
      if ((projected.changeLog || []).some(entry => entry.id === operation.entry?.id)) continue;
    } else if (operation.type === "payload_patch") {
      operation.base = {};
      operation.base_present = [];
      for (const key of Object.keys(operation.changes || {})) {
        if (Object.prototype.hasOwnProperty.call(projected, key)) {
          operation.base_present.push(key);
          operation.base[key] = projected[key];
        }
      }
    }
    rebased.push(operation);
    projected = applyMapOperationsToPayload(projected, [operation]);
  }
  return rebased;
}

function collectUnqueuedLocalChanges(base, pendingOperations, localPayload) {
  if (!base || !localPayload) return [...(pendingOperations || [])];
  const projected = applyMapOperationsToPayload(base, pendingOperations || []);
  const unsaved = buildMapOperations(projected, localPayload);
  return [...(pendingOperations || []), ...unsaved];
}
function buildMapOperations(base, next) {
  const operations = [];
  if (!base || !next) return operations;
  // Only compare fields supported by the point-patch RPC. Loaded points are normalized
  // for rendering (defaults, parsed loot, legacy properties); comparing whole objects
  // turns those harmless shape differences into hundreds of fake edits.
  const pointFields = ["name", "desc", "category", "descriptionImage", "markerIcon", "loot", "x", "y"];
  const beforePoints = new Map((base.points || []).map(point => [point.id, point]));
  const afterPoints = new Map((next.points || []).map(point => [point.id, point]));
  for (const [id, point] of afterPoints) {
    const previous = beforePoints.get(id);
    if (!previous) { operations.push({ operation_id: crypto.randomUUID(), type: "point_add", point }); continue; }
    const changes = {}, baseFields = {}, basePresent = [], remove = [];
    for (const key of pointFields) {
      const normalizeValue = value => {
        if (key === "name" || key === "desc") return String(value ?? "");
        if (key === "category") return !value || value === "other" ? "building" : String(value);
        if (key === "descriptionImage" || key === "markerIcon") return value ?? null;
        if (key === "x" || key === "y") return Number(value);
        if (key === "loot") {
          const entries = Array.isArray(value) ? value : String(value || "").split(/[,;\\n]+/);
          return [...new Set(entries.map(item => String(item).trim()).filter(Boolean))].sort((left, right) => left.localeCompare(right, "ru"));
        }
        return value;
      };
      if (JSON.stringify(normalizeValue(previous[key])) === JSON.stringify(normalizeValue(point[key]))) continue;
      const hasNext = Object.prototype.hasOwnProperty.call(point, key);
      const hadBase = Object.prototype.hasOwnProperty.call(previous, key);
      changes[key] = hasNext ? point[key] : null;
      if (hadBase) basePresent.push(key);
      if (!hasNext) remove.push(key);
      if (hadBase) baseFields[key] = previous[key];
    }
    if (Object.keys(changes).length) operations.push({ operation_id: crypto.randomUUID(), type: "point_patch", point_id: id, base_point: previous, base: baseFields, base_present: basePresent, remove, changes });
  }
  for (const [id, point] of beforePoints) if (!afterPoints.has(id)) operations.push({ operation_id: crypto.randomUUID(), type: "point_delete", point_id: id, base_point: point });

  // Category metadata is patched property-by-property so concurrent edits to
  // separate properties of the same category can be applied independently.
  const beforeMeta = base.categoryMeta || {}, afterMeta = next.categoryMeta || {};
  for (const categoryId of new Set([...Object.keys(beforeMeta), ...Object.keys(afterMeta)])) {
    const before = beforeMeta[categoryId], after = afterMeta[categoryId];
    if (JSON.stringify(before) === JSON.stringify(after)) continue;
    if (after === undefined) {
      operations.push({ operation_id: crypto.randomUUID(), type: "category_meta_delete", category_id: categoryId, base_value: before });
      continue;
    }
    const changes = {}, baseValues = {}, basePresent = [], remove = [];
    for (const key of new Set([...Object.keys(before || {}), ...Object.keys(after || {})])) {
      if (JSON.stringify(before?.[key]) === JSON.stringify(after?.[key])
          && Object.prototype.hasOwnProperty.call(before || {}, key) === Object.prototype.hasOwnProperty.call(after || {}, key)) continue;
      const had = Object.prototype.hasOwnProperty.call(before || {}, key);
      const has = Object.prototype.hasOwnProperty.call(after || {}, key);
      changes[key] = has ? after[key] : null;
      if (had) { basePresent.push(key); baseValues[key] = before[key]; }
      if (!has) remove.push(key);
    }
    operations.push({ operation_id: crypto.randomUUID(), type: "category_meta_patch", category_id: categoryId,
      base_exists: before !== undefined, base_value: before || {}, base_values: baseValues,
      base_present: basePresent, remove, changes });
  }

  const beforeFolders = new Map((base.categoryFolders || []).map(folder => [folder.id, folder]));
  const afterFolders = new Map((next.categoryFolders || []).map(folder => [folder.id, folder]));
  for (const [id, folder] of afterFolders) {
    const previous = beforeFolders.get(id);
    if (!previous) operations.push({ operation_id: crypto.randomUUID(), type: "category_folder_upsert", folder, base_exists: false, position: (next.categoryFolders || []).findIndex(item => item.id === id) });
    else if (JSON.stringify(previous) !== JSON.stringify(folder)) operations.push({ operation_id: crypto.randomUUID(), type: "category_folder_upsert", folder, base_exists: true, base_folder: previous });
  }
  for (const [id, folder] of beforeFolders) if (!afterFolders.has(id)) operations.push({ operation_id: crypto.randomUUID(), type: "category_folder_delete", folder_id: id, base_folder: folder });
  const baseFolderOrder = (base.categoryFolders || []).map(folder => folder.id);
  const nextFolderOrder = (next.categoryFolders || []).map(folder => folder.id);
  const expectedFolderOrder = baseFolderOrder.filter(id => nextFolderOrder.includes(id));
  for (const [position, id] of nextFolderOrder.entries()) {
    if (!baseFolderOrder.includes(id)) expectedFolderOrder.splice(Math.min(position, expectedFolderOrder.length), 0, id);
  }
  if (expectedFolderOrder.join("|") !== nextFolderOrder.join("|")) {
    operations.push({ operation_id: crypto.randomUUID(), type: "category_folder_reorder", base_order: expectedFolderOrder, order: nextFolderOrder });
  }

  // Create/update folders before assignments that may reference newly-created ones.
  const beforeAssignments = base.categoryFolderAssignments || {}, afterAssignments = next.categoryFolderAssignments || {};
  for (const categoryId of new Set([...Object.keys(beforeAssignments), ...Object.keys(afterAssignments)])) {
    const had = Object.prototype.hasOwnProperty.call(beforeAssignments, categoryId);
    const has = Object.prototype.hasOwnProperty.call(afterAssignments, categoryId);
    if (had === has && beforeAssignments[categoryId] === afterAssignments[categoryId]) continue;
    const folderId = has ? afterAssignments[categoryId] : null;
    const folderSnapshot = has ? (next.categoryFolders || []).find(folder => folder.id === folderId) : null;
    operations.push({ operation_id: crypto.randomUUID(), type: "folder_assignment", category_id: categoryId,
      base_present: had, base_value: had ? beforeAssignments[categoryId] : null,
      action: has ? "set" : "remove", folder_id: folderId,
      folder_snapshot: folderSnapshot || null });
  }

  const beforeLoot = new Set(base.lootCatalog || []), afterLoot = new Set(next.lootCatalog || []);
  for (const label of afterLoot) if (!beforeLoot.has(label)) operations.push({ operation_id: crypto.randomUUID(), type: "loot_catalog_item", action: "add", label });
  for (const label of beforeLoot) if (!afterLoot.has(label)) operations.push({ operation_id: crypto.randomUUID(), type: "loot_catalog_item", action: "remove", label });

  const beforeOrder = base.categoryOrder || [], afterOrder = next.categoryOrder || [];
  for (const categoryId of beforeOrder) if (!afterOrder.includes(categoryId)) operations.push({ operation_id: crypto.randomUUID(), type: "category_order_item", action: "remove", category_id: categoryId });
  for (const [position, categoryId] of afterOrder.entries()) if (!beforeOrder.includes(categoryId)) operations.push({ operation_id: crypto.randomUUID(), type: "category_order_item", action: "add", category_id: categoryId, position });
  const expectedCategoryOrder = beforeOrder.filter(id => afterOrder.includes(id));
  for (const [position, id] of afterOrder.entries()) {
    if (!beforeOrder.includes(id)) expectedCategoryOrder.splice(Math.min(position, expectedCategoryOrder.length), 0, id);
  }
  if (expectedCategoryOrder.join("|") !== afterOrder.join("|")) {
    operations.push({ operation_id: crypto.randomUUID(), type: "category_order_reorder", base_order: expectedCategoryOrder, order: afterOrder });
  }

  const beforeLog = new Map((base.changeLog || []).map(entry => [entry.id, entry]));
  for (const entry of [...(next.changeLog || [])].reverse()) if (entry?.id && !beforeLog.has(entry.id)) {
    operations.push({ operation_id: crypto.randomUUID(), type: "change_log_add", entry });
  }

  const changes = {}, baseFields = {}, basePresent = [], remove = [];
  const hasBaseBackground = Object.prototype.hasOwnProperty.call(base, "mapBackground");
  const hasNextBackground = Object.prototype.hasOwnProperty.call(next, "mapBackground");
  if (hasBaseBackground !== hasNextBackground || JSON.stringify(base.mapBackground) !== JSON.stringify(next.mapBackground)) {
    changes.mapBackground = hasNextBackground ? next.mapBackground : null;
    if (hasBaseBackground) {
      baseFields.mapBackground = base.mapBackground;
      basePresent.push("mapBackground");
    }
    if (!hasNextBackground) remove.push("mapBackground");
  }
  if (Object.keys(changes).length) operations.push({
    operation_id: crypto.randomUUID(), type: "payload_patch",
    base: baseFields, base_present: basePresent, remove, changes
  });
  return operations;
}
function mergePointEditorDraft(latestPoint, initialPoint, draft) {
  if (!latestPoint || !initialPoint || !draft) return { point: latestPoint, changedFields: [], conflicts: [] };
  const point = { ...latestPoint };
  const changedFields = [];
  const conflicts = [];
  for (const field of ["name", "desc", "category", "descriptionImage", "markerIcon", "loot"]) {
    const initialValue = initialPoint[field] ?? (field === "loot" ? [] : null);
    const latestValue = latestPoint[field] ?? (field === "loot" ? [] : null);
    const draftValue = draft[field] ?? (field === "loot" ? [] : null);
    const localChanged = JSON.stringify(initialValue) !== JSON.stringify(draftValue);
    const remoteChanged = JSON.stringify(initialValue) !== JSON.stringify(latestValue);
    if (!localChanged) continue;
    if (remoteChanged && JSON.stringify(latestValue) !== JSON.stringify(draftValue)) {
      conflicts.push(field);
      continue;
    }
    point[field] = field === "loot" ? [...draftValue] : draftValue;
    changedFields.push(field);
  }
  return { point, changedFields, conflicts };
}

function resolveEditorMode(previousUserId, nextUserId, wasAdmin, editorAuthorized, enterEditor) {
  if (!editorAuthorized) return false;
  if (enterEditor) return true;
  return !!(wasAdmin && previousUserId && previousUserId === nextUserId);
}
function hasPendingCategoryConfigChanges(basePayload, nextPayload) {
  if (!basePayload || !nextPayload) return true;
  const defaults = {
    categoryOrder: [],
    categoryMeta: {},
    lootCatalog: [],
    categoryFolders: [],
    categoryFolderAssignments: {}
  };
  return Object.keys(defaults).some(field => JSON.stringify(basePayload[field] ?? defaults[field])
    !== JSON.stringify(nextPayload[field] ?? defaults[field]));
}
function hasPendingMapSyncChanges(basePayload, nextPayload, queuedOperations = []) {
  if (Array.isArray(queuedOperations) && queuedOperations.length) return true;
  // Until a trustworthy acknowledged baseline is available, be conservative:
  // let the normal save path recover it instead of dropping a possible edit.
  if (!basePayload || !nextPayload) return true;
  return buildMapOperations(basePayload, nextPayload).length > 0;
}
function scheduleCloudSave() {
  if (!supabaseClient || !cloudReady || !currentUser || !editorAuthorized) return;
  const basePayload = cloudSyncedPayload || (initialMapBaselineAvailable ? initialMapState : null);
  if (!hasPendingMapSyncChanges(basePayload, currentMapPayload(), readMapOperationQueue())) return;
  setSyncStatus("Есть несохранённые изменения…");
  clearTimeout(cloudSaveTimer);
  cloudSaveTimer = setTimeout(() => {
    cloudSaveTimer = null;
    globalSaveProgressValue = 0;
    showGlobalSaveProgress("working", "Сохраняем изменения карты…");
    void saveCloudState().then(finishGlobalSaveProgress);
  }, 300);
}

async function saveCloudState() {
  if (!supabaseClient || !cloudReady || !currentUser || !editorAuthorized) return false;
  if (cloudSaveInFlight) {
    cloudSaveAgain = true;
    return new Promise(resolve => cloudSaveWaiters.push(resolve));
  }
  cloudSaveInFlight = true;
  let finalResult = false;
  try {
    do {
      cloudSaveAgain = false;
      // A newer save request may arrive while this pass is uploading assets or
      // waiting for the RPC. Always drain that request, even if the earlier
      // pass failed transiently; otherwise the later editor's save is discarded.
      finalResult = await saveCloudStateOnce();
    } while (cloudSaveAgain);
    return finalResult;
  } finally {
    cloudSaveInFlight = false;
    for (const resolve of cloudSaveWaiters.splice(0)) resolve(finalResult);
    if (realtimeRefreshQueued) {
      realtimeRefreshQueued = false;
      Promise.resolve().then(() => { void receiveRealtimeMapState(); });
    }
  }
}

async function saveCloudStateOnce() {
  try {
    lastCloudSaveError = "";
    // Queue map edits before any network-dependent asset upload. If the editor
    // goes offline while uploading an image, the map operations are already
    // durable and will be replayed after reconnect/reload.
    await hydrateMapOperationQueue();
    const nextPayload = currentMapPayload();
    if (!cloudSyncedPayload) {
      cloudSyncedPayload = await readCloudSyncedPayload();
      if (!cloudSyncedPayload) {
        const latest = await fetchCloudMapState();
        cloudSyncedPayload = latest || (initialMapBaselineAvailable && initialMapState ? JSON.parse(JSON.stringify(initialMapState)) : null);
        if (!cloudSyncedPayload) throw new Error("Не удалось восстановить базовую версию карты.");
        await writeCloudSyncedPayload(cloudSyncedPayload);
      }
    }
    const pending = readMapOperationQueue();
    // Diff against the local projection of already queued operations. This prevents
    // every retry/autosave from generating duplicate operations for the same edits.
    const projectedPayload = applyMapOperationsToPayload(cloudSyncedPayload, pending);
    const fresh = buildMapOperations(projectedPayload, nextPayload);
    if (fresh.length) pending.push(...fresh);
    if (pending.length) await writeMapOperationQueue(pending);
    // Assets must be available in Storage before operations containing their
    // references are submitted. An upload failure leaves the operation queue intact.
    await uploadPendingAssets();
    if (!pending.length) { setSyncStatus("Нет новых изменений"); return true; }
    setSyncStatus("Отправляю " + pending.length + " отдельных изменений…");
    for (let offset = 0; offset < pending.length; offset += 200) {
      const batch = pending.slice(offset, offset + 200);
      const result = await supabaseClient.rpc("apply_map_operations", { p_operations: batch });
      if (result.error) throw result.error;
      if (!result.data || !result.data.ok) throw new Error("Сервер не подтвердил изменения.");
      mapRevision = Number(result.data.revision) || mapRevision;
    }
    await writeMapOperationQueue([]);
    await writeCloudSyncedPayload(applyMapOperationsToPayload(cloudSyncedPayload, pending));
    localStorage.removeItem(STORAGE_PENDING_CATEGORY_CONFIG);
    lootCatalogNeedsPersist = false;
    localStorage.removeItem(mapConflictDraftStorageKey());
    setSyncStatus("Изменения сохранены");
    return true;
  } catch (error) {
    console.error("Не удалось сохранить изменения общей карты:", error);
    lastCloudSaveError = String(error && error.message || error || "Неизвестная ошибка");
    if (["MAP_FIELD_CONFLICT", "MAP_SECTION_CONFLICT", "MAP_DELETE_CONFLICT", "MAP_POINT_ADD_CONFLICT",
      "MAP_POINT_MISSING_CONFLICT", "MAP_CATEGORY_FIELD_CONFLICT", "MAP_CATEGORY_DELETE_CONFLICT", "MAP_FOLDER_ASSIGNMENT_CONFLICT",
      "MAP_FOLDER_CONFLICT", "MAP_FOLDER_ADD_CONFLICT", "MAP_FOLDER_DELETE_CONFLICT",
      "MAP_FOLDER_ORDER_CONFLICT", "MAP_CATEGORY_ORDER_CONFLICT"].some(code => lastCloudSaveError.includes(code))) {
      localStorage.setItem(mapConflictDraftStorageKey(), JSON.stringify({
        operations: readMapOperationQueue(),
        error: lastCloudSaveError,
        savedAt: new Date().toISOString()
      }));
      lastCloudSaveError = "Конфликт одного поля. Изменения остались в локальной очереди.";
    }
    setPointImageUploadStatus("Ошибка сохранения: " + lastCloudSaveError, "error");
    setSyncStatus("Ошибка сохранения: " + lastCloudSaveError, true);
    return false;
  }
}

async function fetchCloudMapState() {
  if (!supabaseClient) return null;
  const { data, error } = await supabaseClient.from("map_state").select("payload,revision").eq("id", "main").maybeSingle();
  if (error) {
    supabaseSetupError = !!currentUser;
    console.warn("Не удалось загрузить общую карту из Supabase:", error.message);
    return null;
  }
  supabaseSetupError = false;
  mapRevision = Number(data?.revision) || 0;
  const payload = data?.payload && typeof data.payload === "object" ? data.payload : null;
  return payload;
}

function receiveRealtimeChangeLog(payload) {
  if (!Array.isArray(payload?.changeLog)) return;
  const incoming = payload.changeLog.filter(entry => entry && typeof entry.id === "string" && typeof entry.label === "string");
  const pendingLocalSave = !!cloudSaveTimer || cloudSaveInFlight || cloudSaveAgain;
  if (!pendingLocalSave) {
    changeLog = incoming.slice(0, 100);
  } else {
    const merged = new Map(incoming.map(entry => [entry.id, entry]));
    for (const entry of changeLog) if (!merged.has(entry.id)) merged.set(entry.id, entry);
    changeLog = [...merged.values()]
      .sort((a, b) => String(b.at || "").localeCompare(String(a.at || "")))
      .slice(0, 100);
  }
  localStorage.setItem(STORAGE_CHANGE_LOG, JSON.stringify(changeLog));
  if ($changeJournalPanel?.classList.contains("journalDrawer--open")) renderChangeJournalPanel();
}

function updatePointEditorRemoteNotice() {
  const notice = document.getElementById("pointEditorRemoteNotice");
  const session = activePointEditorSession;
  if (!notice || !session) return;

  const latest = rawPoints.find(point => point.id === session.pointId);
  if (!latest) {
    notice.hidden = false;
    notice.textContent = "Эту метку удалили из общей карты, пока окно было открыто. Закройте форму и обновите карту.";
    return;
  }

  const fields = [
    ["name", "название"],
    ["desc", "описание"],
    ["category", "категорию"],
    ["descriptionImage", "картинку описания"],
    ["markerIcon", "иконку"],
    ["loot", "список ресурсов"],
    ["x", "положение на карте"],
    ["y", "положение на карте"]
  ];
  const valueOf = (point, field) => {
    const value = point[field];
    if (field === "loot") return JSON.stringify(Array.isArray(value) ? value : []);
    if (field === "x" || field === "y") return Number(value || 0);
    return String(value ?? "");
  };
  const changed = [...new Set(fields
    .filter(([field]) => valueOf(latest, field) !== valueOf(session.initialPoint, field))
    .map(([, label]) => label))];

  if (!changed.length) {
    notice.hidden = true;
    notice.textContent = "";
    return;
  }
  notice.hidden = false;
  notice.textContent = "Общая версия этой метки обновилась, пока форма открыта (" + changed.join(", ") + "). Независимые поля сохранятся; конфликт в одинаковом поле потребует отдельного решения.";
}

async function receiveRealtimeMapState() {
  if (!mapApproved || !cloudReady) return;
  // Do not replay an in-flight batch over a newer Realtime snapshot. Wait for
  // its RPC acknowledgement, then fetch the latest state with the queue cleared
  // (or preserved on failure).
  if (cloudSaveInFlight) {
    realtimeRefreshQueued = true;
    return;
  }
  const syncSequence = ++realtimeMapSyncSequence;
  // Capture the last acknowledged base before fetching. If it is not in
  // memory yet (for example, first Realtime event after an offline startup),
  // restore it from IndexedDB or use the known published baseline.
  // fetchCloudMapState must never advance this base implicitly: doing so would
  // turn a real concurrent same-field edit into a conflict-free patch.
  let previousBase = cloudSyncedPayload ? JSON.parse(JSON.stringify(cloudSyncedPayload)) : await readCloudSyncedPayload();
  if (!previousBase && initialMapBaselineAvailable && initialMapState) {
    previousBase = JSON.parse(JSON.stringify(initialMapState));
  }
  if (previousBase && !cloudSyncedPayload) cloudSyncedPayload = JSON.parse(JSON.stringify(previousBase));
  const localPayload = currentMapPayload();
  const payload = await fetchCloudMapState();
  if (!payload || syncSequence !== realtimeMapSyncSequence) return;

  // Preserve the editor's working copy and pending queue while advancing the
  // shared base to the newest server snapshot. Local operations are replayed
  // over that snapshot; true same-field conflicts remain in the queue and are
  // rejected by the server's base-value checks rather than silently overwritten.
  let pending = await hydrateMapOperationQueue();
  if (syncSequence !== realtimeMapSyncSequence) return;
  if (previousBase) {
    const projected = applyMapOperationsToPayload(previousBase, pending);
    const unsaved = buildMapOperations(projected, localPayload);
    if (unsaved.length) {
      pending = [...pending, ...unsaved];
      await writeMapOperationQueue(pending);
    }
  } else if (pending.length === 0) {
    // First synchronization has no known base: remote is authoritative.
    applyCloudMapPayload(payload);
    updatePointEditorRemoteNotice();
    await hydrateCloudAssets(payload);
    persistCloudPayloadLocally();
    return;
  }

  if (!await writeCloudSyncedPayload(payload, () => syncSequence === realtimeMapSyncSequence)) return;
  const rebased = applyMapOperationsToPayload(payload, pending);
  await hydrateCloudAssets(rebased);
  if (syncSequence !== realtimeMapSyncSequence) return;

  // The user may continue editing while network/assets are loading. Capture
  // those edits too, instead of replacing them with an older async snapshot.
  const latestLocalPayload = currentMapPayload();
  const duringRebase = buildMapOperations(localPayload, latestLocalPayload);
  if (duringRebase.length) {
    pending = [...pending, ...duringRebase];
    await writeMapOperationQueue(pending);
  }
  const finalLocalView = applyMapOperationsToPayload(rebased, duringRebase);
  applyCloudMapPayload(finalLocalView);
  persistCloudPayloadLocally();
  updatePointEditorRemoteNotice();
  if (pending.length) scheduleCloudSave();
}
function persistCloudPayloadLocally() {
  localStorage.setItem(STORAGE_POINTS, JSON.stringify(rawPoints));
  localStorage.setItem(STORAGE_CAT_ORDER, JSON.stringify(categoryOrder));
  localStorage.setItem(STORAGE_CAT_META, JSON.stringify(categoryMeta));
  localStorage.setItem(STORAGE_CAT_FOLDERS, JSON.stringify(categoryFolders));
  localStorage.setItem(STORAGE_CAT_ASSIGNMENTS, JSON.stringify(categoryFolderAssignments));
  localStorage.setItem(STORAGE_LOOT_CATALOG, JSON.stringify(lootCatalog));
  localStorage.setItem(STORAGE_CHANGE_LOG, JSON.stringify(changeLog));
  localStorage.setItem(STORAGE_LOOT_CATALOG, JSON.stringify(lootCatalog));
  capturePointJournalBaseline();
  buildCategories(rawPoints);
  applyFiltersAndRender();
}

function syncRealtimeSubscriptions() {
  if (!supabaseClient || !currentUser || realtimeUserId === currentUser.id && realtimeChannel) return;
  if (realtimeChannel) void supabaseClient.removeChannel(realtimeChannel);
  realtimeChannel = null;
  realtimeUserId = currentUser.id;

  const accessChanges = {
    event: "*",
    schema: "public",
    table: "map_access_requests"
  };
  if (currentRole !== "owner") accessChanges.filter = `user_id=eq.${currentUser.id}`;

  const proposalChanges = {
    event: "*",
    schema: "public",
    table: "map_proposals"
  };
  if (currentRole !== "owner") proposalChanges.filter = `user_id=eq.${currentUser.id}`;

  const subscribedUserId = currentUser.id;
  realtimeChannel = supabaseClient.channel(`map-live-${subscribedUserId}`)
    .on("system", "*", event => {
      // SUBSCRIBED confirms the WebSocket join, not that the backend CDC
      // listener is ready. Reconcile once postgres_changes confirms readiness
      // so updates made during the startup/reconnect gap are not missed.
      if (event?.extension !== "postgres_changes" || event?.status !== "ok") return;
      if (currentUser?.id !== subscribedUserId || !mapApproved || !cloudReady) return;
      void receiveRealtimeMapState();
    })
    .on("postgres_changes", {
      event: "*",
      schema: "public",
      table: "map_state",
      filter: "id=eq.main"
    }, event => {
      if (!mapApproved) return;
      receiveRealtimeChangeLog(event.new?.payload);
      void receiveRealtimeMapState();
    })
    .on("postgres_changes", accessChanges, () => {
      if (currentRole === "owner") void refreshPendingRegistrationCount();
      else if (currentUser) void refreshCurrentUser(currentUser, false);
    })
    .on("postgres_changes", proposalChanges, () => {
      if (currentRole === "owner") void refreshPendingProposalCount();
      if (activeProposalView && $modal?.getAttribute("aria-hidden") === "false") {
        void renderProposalModal(activeProposalView);
      }
    })
    .on("postgres_changes", {
      event: "*",
      schema: "public",
      table: "map_editors",
      filter: `user_id=eq.${currentUser.id}`
    }, () => {
      if (currentUser) void refreshCurrentUser(currentUser, false);
    })
    .subscribe(status => {
      if (status === "SUBSCRIBED") {
        // A successful join after a reconnect is not enough: reconcile the
        // latest server snapshot so writes made during the disconnect are seen.
        if (currentUser?.id === subscribedUserId && mapApproved && cloudReady) {
          void receiveRealtimeMapState();
        }
      } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
        console.warn("Realtime для журнала и доступа временно недоступен:", status);
        if (currentUser?.id === subscribedUserId && mapApproved && cloudReady && !navigator.onLine) {
          setSyncStatus("Нет подключения к сети. Локальные изменения сохранены.", true);
        }
      }
    });
}

function renderRegistrationBellCount() {
  const count = Math.max(0, pendingRegistrationCount);
  if ($registrationBellCount) {
    $registrationBellCount.textContent = count > 99 ? "99+" : String(count);
    $registrationBellCount.hidden = count === 0;
  }
  if ($registrationBell) {
    $registrationBell.title = count
      ? `Ожидают подтверждения: ${count}`
      : "Новых регистраций нет";
    $registrationBell.setAttribute("aria-label", count
      ? `Ожидают подтверждения регистрации: ${count}`
      : "Новых регистраций нет");
  }
}

function renderProposalBellCount() {
  const count = Math.max(0, pendingProposalCount);
  if ($proposalBellCount) {
    $proposalBellCount.textContent = count > 99 ? "99+" : String(count);
    $proposalBellCount.hidden = count === 0;
  }
  if ($proposalBell) {
    $proposalBell.title = count ? `Новых предложений: ${count}` : "Новых предложений нет";
    $proposalBell.setAttribute("aria-label", count ? `Предложения игроков: ${count}` : "Предложения игроков");
  }
}

async function refreshPendingProposalCount() {
  if (!supabaseClient || !currentUser || currentRole !== "owner") {
    pendingProposalCount = 0;
    renderProposalBellCount();
    return;
  }
  const { data, error } = await supabaseClient.rpc("count_pending_map_proposals");
  if (error) {
    console.warn("Не удалось обновить число предложений:", error.message);
    return;
  }
  pendingProposalCount = Number(data) || 0;
  renderProposalBellCount();
}

async function refreshPendingRegistrationCount() {
  if (!supabaseClient || !currentUser || currentRole !== "owner") {
    pendingRegistrationCount = 0;
    renderRegistrationBellCount();
    return;
  }
  const { data, error } = await supabaseClient.rpc("count_pending_map_access_requests");
  if (error) {
    console.warn("Не удалось обновить число ожидающих регистраций:", error.message);
    return;
  }
  pendingRegistrationCount = Number(data) || 0;
  renderRegistrationBellCount();
}

async function loadApprovedMapState() {
  if (!mapApproved || !cloudReady) return;
  try {
    // Auth/approval refreshes can happen while an editor has unsaved local work.
    // Reuse the same rebase path as Realtime instead of replacing that work.
    if (readMapOperationQueue().length || cloudSaveTimer || cloudSaveInFlight || cloudSaveAgain) {
      await receiveRealtimeMapState();
      return;
    }
    const payload = await fetchCloudMapState();
    // An edit may have started while the authorization refresh was fetching.
    // Re-enter the rebase path before applying the fetched snapshot.
    if (readMapOperationQueue().length || cloudSaveTimer || cloudSaveInFlight || cloudSaveAgain) {
      await receiveRealtimeMapState();
      return;
    }
    if (payload) {
      if (readMapOperationQueue().length === 0) await writeCloudSyncedPayload(payload);
      const pendingConfig = readPendingCategoryConfig();
      const needsLegacyRecovery = !pendingConfig && localStorage.getItem(STORAGE_LOCAL_CATEGORY_RECOVERY) !== "1";
      const legacyLocalConfig = needsLegacyRecovery ? captureLegacyLocalCategoryConfig() : null;
      applyCloudMapPayload(payload);
      const recoveredLegacyConfig = pendingConfig ? false : restoreLegacyLocalCategoryConfig(legacyLocalConfig);
      if (pendingConfig) applyPendingCategoryConfig(pendingConfig);
      localStorage.setItem(STORAGE_LOCAL_CATEGORY_RECOVERY, "1");
      await hydrateCloudAssets(currentMapPayload());
      localStorage.setItem(STORAGE_CHANGE_LOG, JSON.stringify(changeLog));
      buildCategories(rawPoints);
      applyFiltersAndRender();
      localStorage.setItem(STORAGE_LOOT_CATALOG, JSON.stringify(lootCatalog));
      if (editorAuthorized && (pendingConfig || recoveredLegacyConfig || lootCatalogNeedsPersist || hasPendingCloudAssets())) await saveCloudState();
      else setSyncStatus("Общая карта загружена");
    } else if (editorAuthorized && readPendingCategoryConfig()) {
      await saveCloudState();
    }
  } catch (error) {
    console.warn("Не удалось загрузить общую карту:", error);
    setSyncStatus(`Не удалось загрузить общую карту: ${error.message}`, true);
  }
}

function applyCloudMapPayload(payload) {
  lootCatalogNeedsPersist = false;
  if (Array.isArray(payload.points)) rawPoints = preparePoints(payload.points);
  if (Array.isArray(payload.changeLog)) {
    changeLog = payload.changeLog.filter(entry => entry && typeof entry.id === "string" && typeof entry.label === "string").slice(0, 100);
  }
  if (Array.isArray(payload.categoryOrder)) categoryOrder = payload.categoryOrder.filter(category => category !== "other");
  if (payload.categoryMeta && typeof payload.categoryMeta === "object") categoryMeta = { ...payload.categoryMeta };
  if (Array.isArray(payload.categoryFolders)) categoryFolders = payload.categoryFolders;
  if (payload.categoryFolderAssignments && typeof payload.categoryFolderAssignments === "object") {
    categoryFolderAssignments = payload.categoryFolderAssignments;
  }
  lootCatalog = Array.isArray(payload.lootCatalog) ? normalizeLootCatalog(payload.lootCatalog) : [];
  delete categoryMeta.other;
  normalizeLootData({ markForPersist: !Array.isArray(payload.lootCatalog) });
}

async function hydrateCloudAssets(payload) {
  // Realtime can hydrate assets after every acknowledged save. Preserve the
  // user's viewport across the entire async hydration, not just individual
  // overlay replacements (which may happen after image-size lookup).
  const previousView = mapOverlay ? { center: map.getCenter(), zoom: map.getZoom() } : null;
  if (payload.mapBackground !== "mapBackground") {
    assetCache.delete("mapBackground");
    setMapImage("map.webp", 3734, 5600);
  }
  const refs = new Set();
  if (payload.mapBackground === "mapBackground") refs.add("mapBackground");
  for (const category of Object.values(payload.categoryMeta || {})) {
    if (typeof category?.icon === "string" && cloudAssetPath(category.icon)) refs.add(category.icon);
  }
  for (const point of payload.points || []) {
    if (typeof point?.descriptionImage === "string" && cloudAssetPath(point.descriptionImage)) refs.add(point.descriptionImage);
    if (typeof point?.markerIcon === "string" && cloudAssetPath(point.markerIcon)) refs.add(point.markerIcon);
  }
  for (const key of refs) {
    if (String(assetCache.get(key) || "").startsWith("data:")) continue;
    const path = cloudAssetPath(key);
    const { data } = supabaseClient.storage.from(ASSET_BUCKET).getPublicUrl(path);
    if (data?.publicUrl) assetCache.set(key, data.publicUrl);
  }
  const mapUrl = assetCache.get("mapBackground");
  if (mapUrl) {
    const { width, height } = await getImageSize(mapUrl);
    setMapImage(mapUrl, width, height);
  }
  // Final restoration wins over any intermediate fitBounds from map/image
  // replacement and protects against a save-triggered Realtime refresh.
  if (previousView && mapOverlay) {
    map.setView(previousView.center, previousView.zoom, { animate: false });
  }
}

function clearLocalState() {
  localStorage.removeItem(STORAGE_POINTS);
  localStorage.removeItem(STORAGE_CAT_ORDER);
  localStorage.removeItem(STORAGE_CAT_META);
  localStorage.removeItem(STORAGE_LOOT_CATALOG);
  localStorage.removeItem(STORAGE_CAT_FOLDERS);
  localStorage.removeItem(STORAGE_CAT_ASSIGNMENTS);
  localStorage.removeItem(STORAGE_CAT_FOLDERS_COLLAPSED);
  localStorage.removeItem(STORAGE_PENDING_CATEGORY_CONFIG);
  localStorage.removeItem(STORAGE_LOCAL_CATEGORY_RECOVERY);
}

let rawPoints = [];
let visiblePoints = [];
let droppedOutOfBounds = 0;

let userForcedNone = false;

const enabledCategories = new Set();
let searchQuery = "";

const iconCache = new Map();
function getLeafletIcon(iconPath) {
  if (!iconPath) return null;
  if (iconCache.has(iconPath)) return iconCache.get(iconPath);

  const icon = L.icon({
    iconUrl: assetCache.get(iconPath) || iconPath,
    iconSize: [39, 39],
    iconAnchor: [20, 20],
    popupAnchor: [0, -18]
  });

  iconCache.set(iconPath, icon);
  return icon;
}

function getCategoryTitle(cat) {
  return (categoryMeta?.[cat]?.title) || cat;
}

function getPointDescription(point) {
  const personal = String(point?.desc || "").trim();
  return personal || String(categoryMeta?.[point?.category]?.description || "").trim();
}

const PREFERRED_LOOT_ORDER = [
  "кровь", "кости", "кости животного", "кости зверя", "кость", "кость животного", "кость зверя",
  "шкура", "шкура животного", "жир", "мясо", "рога", "кожа", "шерсть", "перья"
];

function lootKey(value) {
  return norm(value).replace(/\s+/g, " ");
}

function canonicalLootLabel(value) {
  const clean = String(value || "").trim().replace(/\s+/g, " ");
  if (!clean) return "";
  const lower = clean.toLocaleLowerCase("ru-RU");
  return lower.charAt(0).toLocaleUpperCase("ru-RU") + lower.slice(1);
}

function compareLootNames(a, b) {
  const keyA = lootKey(a);
  const keyB = lootKey(b);
  const rankA = PREFERRED_LOOT_ORDER.indexOf(keyA);
  const rankB = PREFERRED_LOOT_ORDER.indexOf(keyB);
  if (rankA !== rankB) {
    if (rankA < 0) return 1;
    if (rankB < 0) return -1;
    return rankA - rankB;
  }
  return String(a).localeCompare(String(b), "ru");
}

function normalizeLootCatalog(values) {
  const unique = new Map();
  for (const value of Array.isArray(values) ? values : []) {
    const label = canonicalLootLabel(value);
    const key = lootKey(label);
    if (key && !unique.has(key)) unique.set(key, label);
  }
  return [...unique.values()].sort(compareLootNames);
}

function registerLootItem(value) {
  const label = canonicalLootLabel(value);
  const key = lootKey(label);
  if (!key) return "";
  const existing = lootCatalog.find(item => lootKey(item) === key);
  if (existing) return existing;
  lootCatalog = normalizeLootCatalog([...lootCatalog, label]);
  return lootCatalog.find(item => lootKey(item) === key) || label;
}

function sortLootItems(items) {
  const unique = new Map();
  for (const value of items) {
    const label = registerLootItem(value);
    const key = lootKey(label);
    if (key && !unique.has(key)) unique.set(key, label);
  }
  return [...unique.values()].sort(compareLootNames);
}

function parseLootItems(value) {
  const entries = Array.isArray(value) ? value : String(value || "").split(/[,;\n]+/);
  return sortLootItems(entries);
}

function normalizeLootData({ markForPersist = false } = {}) {
  const before = JSON.stringify({ catalog: lootCatalog, categories: categoryMeta, points: rawPoints.map(point => point.loot) });
  lootCatalog = normalizeLootCatalog(lootCatalog);
  const orderedCategories = [...new Set([...(categoryOrder || []), ...Object.keys(categoryMeta || {}).sort((a, b) => a.localeCompare(b, "ru"))])];
  for (const category of orderedCategories) {
    if (categoryMeta?.[category]?.loot) categoryMeta[category].loot = parseLootItems(categoryMeta[category].loot);
  }
  for (const point of rawPoints) point.loot = parseLootItems(point.loot);
  lootCatalog = normalizeLootCatalog(lootCatalog);
  const after = JSON.stringify({ catalog: lootCatalog, categories: categoryMeta, points: rawPoints.map(point => point.loot) });
  if (markForPersist || before !== after) lootCatalogNeedsPersist = true;
}

function getPointLoot(point) {
  return parseLootItems([
    ...parseLootItems(categoryMeta?.[point?.category]?.loot),
    ...parseLootItems(point?.loot)
  ]);
}

function findLootSearchSuggestions(query) {
  if (!query) return [];
  const matches = new Map();
  for (const point of rawPoints) {
    const category = point.category || "building";
    for (const item of getPointLoot(point)) {
      const key = lootKey(item);
      if (!key.includes(query)) continue;
      if (!matches.has(key)) matches.set(key, { name: item, categories: new Set(), points: 0 });
      const match = matches.get(key);
      match.categories.add(getCategoryTitle(category));
      match.points++;
    }
  }
  return [...matches.values()].sort((a, b) => compareLootNames(a.name, b.name));
}

function getLootUsageIndex() {
  const usage = new Map();
  const getEntry = item => {
    const key = lootKey(item);
    if (!usage.has(key)) usage.set(key, { name: item, categories: new Set(), points: 0 });
    return usage.get(key);
  };
  for (const [category, meta] of Object.entries(categoryMeta || {})) {
    for (const item of parseLootItems(meta?.loot)) getEntry(item).categories.add(getCategoryTitle(category));
  }
  for (const point of rawPoints) {
    for (const item of getPointLoot(point)) {
      const entry = getEntry(item);
      entry.categories.add(getCategoryTitle(point.category));
      entry.points++;
    }
  }
  return usage;
}

function mountLootPicker({ listId, inputId, suggestionsId, addButtonId, initialItems = [] }) {
  const $list = document.getElementById(listId);
  const $input = document.getElementById(inputId);
  const $suggestions = document.getElementById(suggestionsId);
  const $addButton = document.getElementById(addButtonId);
  let items = parseLootItems(initialItems);
  const usage = getLootUsageIndex();
  let currentSuggestions = [];

  const hideSuggestions = () => {
    if (!$suggestions) return;
    $suggestions.hidden = true;
    $suggestions.innerHTML = "";
    $input?.setAttribute("aria-expanded", "false");
  };

  const renderItems = () => {
    if (!$list) return;
    $list.innerHTML = items.length ? items.map((item, index) => `
      <span class="lootChip">
        <b>${esc(item)}</b>
        <button class="lootChip__remove" type="button" data-loot-remove="${index}" aria-label="Убрать ${esc(item)}" title="Убрать">−</button>
      </span>`).join("") : `<span class="lootPickerEmpty">Пока ничего не добавлено</span>`;
  };

  const renderSuggestions = () => {
    if (!$suggestions || !$input) return;
    const query = lootKey($input.value);
    if (!query) {
      hideSuggestions();
      return;
    }
    currentSuggestions = lootCatalog
      .filter(item => lootKey(item).includes(query) && !items.some(selected => lootKey(selected) === lootKey(item)))
      .slice(0, 7);
    if (!currentSuggestions.length) {
      hideSuggestions();
      return;
    }
    $suggestions.innerHTML = currentSuggestions.map((item, index) =>
      `<button class="lootEntrySuggestion" type="button" role="option" data-loot-pick="${index}"><b>${esc(item)}</b></button>`
    ).join("");
    $suggestions.hidden = false;
    $input.setAttribute("aria-expanded", "true");
  };

  const addItem = value => {
    const item = registerLootItem(value);
    if (!item) return;
    if (!items.some(selected => lootKey(selected) === lootKey(item))) items = parseLootItems([...items, item]);
    $input.value = "";
    hideSuggestions();
    renderItems();
    $input.focus();
  };

  $list?.addEventListener("click", event => {
    const button = event.target.closest("[data-loot-remove]");
    if (!button) return;
    items.splice(Number(button.dataset.lootRemove), 1);
    renderItems();
  });
  $input?.addEventListener("input", renderSuggestions);
  $input?.addEventListener("keydown", event => {
    if (event.key === "Enter") {
      event.preventDefault();
      addItem($input.value);
    } else if (event.key === "Escape") {
      hideSuggestions();
    }
  });
  $input?.addEventListener("blur", () => setTimeout(hideSuggestions, 120));
  $suggestions?.addEventListener("mousedown", event => event.preventDefault());
  $suggestions?.addEventListener("click", event => {
    const button = event.target.closest("[data-loot-pick]");
    if (!button) return;
    const item = currentSuggestions[Number(button.dataset.lootPick)];
    addItem(item);
  });
  $addButton?.addEventListener("click", () => addItem($input?.value || ""));
  renderItems();
  return { getItems: () => [...items] };
}

function getDotDivIcon(color) {
  return L.divIcon({
    className: "",
    html: `<div class="marker" style="background:${color}"></div>`,
    iconSize: [14, 14],
    iconAnchor: [7, 7],
    popupAnchor: [0, -10]
  });
}

const pointCanvas = L.DomUtil.create("canvas", "buzmapPointCanvas", map.getPane("markerPane"));
pointCanvas.setAttribute("aria-hidden", "true");
L.DomUtil.addClass(pointCanvas, markerZoomAnimationEnabled ? "leaflet-zoom-animated" : "leaflet-zoom-hide");
Object.assign(pointCanvas.style, {
  position: "absolute",
  left: "0",
  top: "0",
  pointerEvents: "none"
});
const pointCanvasContext = pointCanvas.getContext("2d");
const pointCanvasIconCache = new Map();
let canvasVisiblePoints = [];
let canvasClusters = [];
let markerRenderFrame = 0;
let markerFiltersDirty = true;
let pointCanvasDrawFrame = 0;
let pointCanvasDrag = null;
let suppressPointCanvasClick = false;
let activePointPopup = null;

map.on("zoomanim", event => {
  if (!markerZoomAnimationEnabled) return;
  const viewportTopLeft = map.containerPointToLatLng([0, 0]);
  const position = map._latLngToNewLayerPoint(viewportTopLeft, event.zoom, event.center);
  L.DomUtil.setTransform(pointCanvas, position, map.getZoomScale(event.zoom));
});

const pointPopup = L.popup({
  maxWidth: Math.min(540, Math.floor(window.innerWidth * 0.82)),
  minWidth: 140,
  autoPan: true,
  keepInView: true
});

function bindPointPopupActions() {
  if (!activePointPopup) return;
  const popupElement = pointPopup.getElement();
  const image = popupElement?.querySelector(".popupDescriptionImage");
  if (image) {
    image.tabIndex = 0;
    image.setAttribute("role", "button");
    image.setAttribute("aria-label", `Увеличить изображение: ${image.alt || "картинка к метке"}`);
    image.title = "Открыть в крупном размере";
    if (!image.complete) image.addEventListener("load", () => pointPopup.update(), { once: true });
  }
  const editButton = popupElement?.querySelector("button[data-edit-point]");
  if (editButton) editButton.onclick = clickEvent => {
    clickEvent.preventDefault();
    openPointEditor(activePointPopup.id);
  };
}

pointPopup.on("popupopen", event => {
  if (event.popup === pointPopup) bindPointPopupActions();
});

function schedulePointCanvasDraw() {
  if (pointCanvasDrawFrame) return;
  pointCanvasDrawFrame = requestAnimationFrame(() => {
    pointCanvasDrawFrame = 0;
    drawPointCanvas();
  });
}

function getPointCanvasIcon(point) {
  const iconPath = point.markerIcon || categoryMeta?.[point.category]?.icon || "";
  return iconPath ? (assetCache.get(iconPath) || iconPath) : "";
}

function drawPointCanvas() {
  const size = map.getSize();
  if (!size.x || !size.y || !pointCanvasContext) return;
  const pixelRatio = Math.min(window.devicePixelRatio || 1, 1.25);
  const pixelWidth = Math.round(size.x * pixelRatio);
  const pixelHeight = Math.round(size.y * pixelRatio);
  if (pointCanvas.width !== pixelWidth) pointCanvas.width = pixelWidth;
  if (pointCanvas.height !== pixelHeight) pointCanvas.height = pixelHeight;
  pointCanvas.style.width = `${size.x}px`;
  pointCanvas.style.height = `${size.y}px`;
  pointCanvas.style.pointerEvents = isAdmin && pointMoveEnabled ? "auto" : "none";

  const topLeft = map.containerPointToLayerPoint([0, 0]);
  L.DomUtil.setPosition(pointCanvas, topLeft);
  pointCanvasContext.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
  pointCanvasContext.clearRect(0, 0, size.x, size.y);

  canvasClusters = markerClusteringEnabled ? buildPointClusters() : [];
  const clusteredPointIds = new Set(canvasClusters.flatMap(cluster => cluster.points.map(point => point.id)));

  const drawIcon = (point, x, y, iconSize = 39) => {
    const iconUrl = getPointCanvasIcon(point);
    let image = null;
    if (iconUrl) {
      image = pointCanvasIconCache.get(iconUrl);
      if (!image) {
        image = new Image();
        pointCanvasIconCache.set(iconUrl, image);
        image.onload = schedulePointCanvasDraw;
        image.src = iconUrl;
      }
    }
    if (image?.complete && image.naturalWidth) {
      pointCanvasContext.drawImage(image, x - iconSize / 2, y - iconSize / 2, iconSize, iconSize);
      return;
    }
    pointCanvasContext.beginPath();
    pointCanvasContext.arc(x, y, iconSize * 0.19, 0, Math.PI * 2);
    pointCanvasContext.fillStyle = hashColor(point.category || "building");
    pointCanvasContext.fill();
    pointCanvasContext.lineWidth = 2;
    pointCanvasContext.strokeStyle = "rgba(255,255,255,.9)";
    pointCanvasContext.stroke();
  };

  for (const point of canvasVisiblePoints) {
    if (clusteredPointIds.has(point.id)) continue;
    const screenPoint = map.latLngToContainerPoint([point.y, point.x]);
    const x = screenPoint.x, y = screenPoint.y;
    if (x < -24 || y < -24 || x > size.x + 24 || y > size.y + 24) continue;
    drawIcon(point, x, y, 39);
  }

  for (const cluster of canvasClusters) {
    const { x, y, points } = cluster;
    if (x < -32 || y < -32 || x > size.x + 32 || y > size.y + 32) continue;
    drawIcon(points[0], x, y, 43);
    const badgeX = x + 17, badgeY = y - 17;
    const label = String(points.length);
    pointCanvasContext.beginPath();
    pointCanvasContext.arc(badgeX, badgeY, label.length > 2 ? 13 : 11, 0, Math.PI * 2);
    pointCanvasContext.fillStyle = "#17111f";
    pointCanvasContext.fill();
    pointCanvasContext.lineWidth = 2.5;
    pointCanvasContext.strokeStyle = "#fff1e8";
    pointCanvasContext.stroke();
    pointCanvasContext.fillStyle = "#fff";
    pointCanvasContext.font = "800 10px system-ui, sans-serif";
    pointCanvasContext.textAlign = "center";
    pointCanvasContext.textBaseline = "middle";
    pointCanvasContext.fillText(label, badgeX, badgeY + .5);
  }
}

function buildPointClusters() {
  const zoom = map.getZoom();
  // На приближении метки раскрываются: кластеризация остаётся только на общем виде.
  if (zoom >= 1) return [];
  const radius = zoom <= -2 ? 54 : zoom === -1 ? 30 : 14;
  const buckets = new Map();
  const screenPoints = canvasVisiblePoints.map(point => ({
    point,
    screen: map.latLngToContainerPoint([point.y, point.x]),
    category: point.category || "building"
  }));
  const parent = screenPoints.map((_, index) => index);
  const find = index => { while (parent[index] !== index) { parent[index] = parent[parent[index]]; index = parent[index]; } return index; };
  const join = (a, b) => { const rootA = find(a), rootB = find(b); if (rootA !== rootB) parent[rootB] = rootA; };
  for (let i = 0; i < screenPoints.length; i++) {
    const item = screenPoints[i];
    const cellX = Math.floor(item.screen.x / radius), cellY = Math.floor(item.screen.y / radius);
    for (let ox = -1; ox <= 1; ox++) for (let oy = -1; oy <= 1; oy++) {
      const key = item.category + "|" + (cellX + ox) + "|" + (cellY + oy);
      for (const otherIndex of buckets.get(key) || []) {
        const other = screenPoints[otherIndex];
        if (Math.hypot(item.screen.x - other.screen.x, item.screen.y - other.screen.y) <= radius) join(i, otherIndex);
      }
    }
    const ownKey = item.category + "|" + cellX + "|" + cellY;
    if (!buckets.has(ownKey)) buckets.set(ownKey, []);
    buckets.get(ownKey).push(i);
  }
  const groups = new Map();
  for (let i = 0; i < screenPoints.length; i++) {
    const root = find(i);
    if (!groups.has(root)) groups.set(root, []);
    groups.get(root).push(screenPoints[i]);
  }
  return [...groups.values()].filter(group => group.length > 1).map(group => ({
    points: group.map(item => item.point),
    x: group.reduce((sum, item) => sum + item.screen.x, 0) / group.length,
    y: group.reduce((sum, item) => sum + item.screen.y, 0) / group.length
  }));
}

function findClusterAtCanvasPoint(containerPoint) {
  for (let index = canvasClusters.length - 1; index >= 0; index--) {
    const cluster = canvasClusters[index];
    const dx = cluster.x - containerPoint.x, dy = cluster.y - containerPoint.y;
    if (dx * dx + dy * dy <= 27 * 27) return cluster;
  }
  return null;
}

function openCluster(cluster) {
  const center = cluster.points.reduce((sum, point) => ({ x: sum.x + point.x / cluster.points.length, y: sum.y + point.y / cluster.points.length }), { x: 0, y: 0 });
  if (map.getZoom() < map.getMaxZoom()) {
    map.setView([center.y, center.x], Math.min(map.getMaxZoom(), map.getZoom() + 1), { animate: markerZoomAnimationEnabled });
    return;
  }
  const categoryName = getCategoryTitle(cluster.points[0].category || "building");
  const names = cluster.points.slice(0, 30).map(point => esc(point.name || categoryName)).join("<br>");
  pointPopup.setLatLng([center.y, center.x]);
  pointPopup.setContent(`<b>${esc(categoryName)} · ${cluster.points.length}</b><div class="popupDescription">${names}${cluster.points.length > 30 ? "<br>…" : ""}</div>`);
  map.openPopup(pointPopup);
}

function findPointAtCanvasPoint(containerPoint) {
  let nearest = null;
  let nearestDistance = Infinity;
  for (let index = canvasVisiblePoints.length - 1; index >= 0; index--) {
    const point = canvasVisiblePoints[index];
    const markerPoint = map.latLngToContainerPoint([point.y, point.x]);
    const dx = markerPoint.x - containerPoint.x;
    const dy = markerPoint.y - containerPoint.y;
    const distance = dx * dx + dy * dy;
    const radius = getPointCanvasIcon(point) ? 21 : 10;
    if (distance <= radius * radius && distance < nearestDistance) {
      nearest = point;
      nearestDistance = distance;
    }
  }
  return nearest;
}

pointCanvas.addEventListener("mousedown", event => {
  if (!isAdmin || !pointMoveEnabled || event.button !== 0 || pointCanvasDrag) return;
  const rect = map.getContainer().getBoundingClientRect();
  const containerPoint = L.point(event.clientX - rect.left, event.clientY - rect.top);
  const point = findPointAtCanvasPoint(containerPoint);
  if (!point) return;

  event.preventDefault();
  event.stopPropagation();
  const mapDraggingWasEnabled = !!map.dragging?.enabled();
  if (mapDraggingWasEnabled) map.dragging.disable();
  pointCanvasDrag = {
    point,
    startClientX: event.clientX,
    startClientY: event.clientY,
    originalX: Number(point.x),
    originalY: Number(point.y),
    moved: false,
    mapDraggingWasEnabled
  };
});

document.addEventListener("mousemove", event => {
  if (!pointCanvasDrag) return;
  const drag = pointCanvasDrag;
  if (!drag.moved && Math.hypot(event.clientX - drag.startClientX, event.clientY - drag.startClientY) < 3) return;
  drag.moved = true;
  event.preventDefault();
  const rect = map.getContainer().getBoundingClientRect();
  const latlng = map.containerPointToLatLng(L.point(event.clientX - rect.left, event.clientY - rect.top));
  drag.point.x = Number(Math.max(0, Math.min(IMG_W, latlng.lng)).toFixed(2));
  drag.point.y = Number(Math.max(0, Math.min(IMG_H, latlng.lat)).toFixed(2));
  schedulePointCanvasDraw();
});

document.addEventListener("mouseup", () => {
  if (!pointCanvasDrag) return;
  const drag = pointCanvasDrag;
  pointCanvasDrag = null;
  if (drag.mapDraggingWasEnabled) map.dragging.enable();
  if (!drag.moved || (drag.originalX === drag.point.x && drag.originalY === drag.point.y)) return;

  markerMoveHistory.push({ pointId: drag.point.id, x: drag.originalX, y: drag.originalY });
  if (markerMoveHistory.length > 30) markerMoveHistory.shift();
  suppressPointCanvasClick = true;
  setTimeout(() => { suppressPointCanvasClick = false; }, 0);
  if (activePointPopup?.id === drag.point.id) {
    map.closePopup(pointPopup);
    activePointPopup = null;
  }
  saveLocalState();
  updateMoveUndoButton();
  applyFiltersAndRender();
});

pointCanvas.addEventListener("click", event => {
  if (!suppressPointCanvasClick) return;
  event.preventDefault();
  event.stopPropagation();
  suppressPointCanvasClick = false;
});

function preparePoints(points) {
  droppedOutOfBounds = 0;

  const iconVotes = new Map();
  for (const point of points) {
    const category = !point.category || point.category === "other" ? "building" : point.category;
    if (!point.icon) continue;
    if (!iconVotes.has(category)) iconVotes.set(category, new Map());
    const votes = iconVotes.get(category);
    votes.set(point.icon, (votes.get(point.icon) || 0) + 1);
  }
  for (const [category, votes] of iconVotes) {
    if (categoryMeta?.[category]?.icon) continue;
    const defaultIcon = [...votes.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
    if (defaultIcon) categoryMeta[category] = { ...(categoryMeta[category] || {}), icon: defaultIcon };
  }

  const cleaned = [];
  for (const p of points) {
    if (!inBounds(p)) {
      droppedOutOfBounds++;
      continue;
    }
    cleaned.push({
      id: p.id ?? crypto.randomUUID(),
      name: p.name ?? "",
      desc: p.desc ?? "",
      category: !p.category || p.category === "other" ? "building" : p.category,
      descriptionImage: p.descriptionImage ?? null,
      markerIcon: p.markerIcon ?? null,
      loot: parseLootItems(p.loot),
      x: Number(p.x),
      y: Number(p.y)
    });
  }
  return cleaned;
}

function buildCategories(points) {
  delete categoryMeta.other;
  categoryOrder = categoryOrder.filter(category => category !== "other");
  const counts = new Map();
  for (const p of points) {
    const c = p.category || "building";
    counts.set(c, (counts.get(c) || 0) + 1);
  }

  if (enabledCategories.size === 0 && !userForcedNone) {
    for (const c of counts.keys()) enabledCategories.add(c);
  }

  const catsNow = [...new Set([
    ...counts.keys(),
    ...(Array.isArray(categoryOrder) ? categoryOrder : []),
    ...Object.keys(categoryMeta || {})
  ])];
  if (!Array.isArray(categoryOrder) || categoryOrder.length === 0) {
    categoryOrder = [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([c]) => c);
  } else {
    for (const c of catsNow) if (!categoryOrder.includes(c)) categoryOrder.push(c);
    categoryOrder = categoryOrder.filter(c => catsNow.includes(c));
  }

  $categories.innerHTML = "";
  const groups = [
    ...categoryFolders.map(folder => ({ id: folder.id, name: folder.name, removable: true })),
    { id: "__unfiled__", name: "Разное", removable: false }
  ];
  const folderToolbar = document.createElement("div");
  folderToolbar.className = "categoryFolderToolbar";
  folderToolbar.innerHTML = '<span class="categoryFolderToolbar__label">Папки и категории</span><div class="categoryFolderToolbar__actions"><button type="button" class="btn btn--ghost" data-folders-collapse>Свернуть все</button><button type="button" class="btn btn--ghost" data-folders-expand>Развернуть все</button></div>';
  folderToolbar.querySelector("[data-folders-collapse]").addEventListener("click", () => {
    for (const group of groups) collapsedCategoryFolders.add(group.id);
    saveLocalState();
    buildCategories(rawPoints);
  });
  folderToolbar.querySelector("[data-folders-expand]").addEventListener("click", () => {
    collapsedCategoryFolders.clear();
    saveLocalState();
    buildCategories(rawPoints);
  });
  $categories.appendChild(folderToolbar);

  for (const group of groups) {
    const folderIndex = categoryFolders.findIndex(folder => folder.id === group.id);
    const categories = categoryOrder.filter(category => categoryFolderId(category) === group.id);
    if (!categories.length && !group.removable) continue;
    const folderSection = document.createElement("section");
    folderSection.className = "catFolder" + (collapsedCategoryFolders.has(group.id) ? " catFolder--collapsed" : "");
    const enabledCount = categories.filter(category => enabledCategories.has(category)).length;
    folderSection.innerHTML = `
      <div class="catFolder__head">
        <label class="catFolder__toggle" title="Показать или скрыть все категории в папке">
          <input type="checkbox" data-folder-toggle="${esc(group.id)}" ${categories.length && enabledCount === categories.length ? "checked" : ""} ${categories.length ? "" : "disabled"}/>
        </label>
        ${isAdmin && group.removable ? `<span class="catFolder__drag" draggable="true" title="Перетащите папку, чтобы изменить порядок">⠿</span>` : ""}
        <span class="catFolder__glyph" aria-hidden="true">▰</span>
        <strong class="catFolder__name">${esc(group.name)}</strong>
        <span class="catFolder__count">${categories.length}</span>
        <button class="iconBtn catFolder__collapse" type="button" data-folder-collapse="${esc(group.id)}" aria-expanded="${!collapsedCategoryFolders.has(group.id)}" aria-label="${collapsedCategoryFolders.has(group.id) ? "Развернуть" : "Свернуть"} папку ${esc(group.name)}" title="Свернуть или развернуть">${collapsedCategoryFolders.has(group.id) ? "⌄" : "⌃"}</button>
        ${isAdmin && group.removable ? `<div class="catFolder__actions"><button class="iconBtn" type="button" data-folder-act="up" title="Поднять папку выше" ${folderIndex === 0 ? "disabled" : ""}>↑</button><button class="iconBtn" type="button" data-folder-act="down" title="Опустить папку ниже" ${folderIndex === categoryFolders.length - 1 ? "disabled" : ""}>↓</button><button class="iconBtn" type="button" data-folder-act="rename" title="Переименовать папку">✎</button><button class="iconBtn iconBtn--danger" type="button" data-folder-act="delete" title="Удалить папку">🗑</button></div>` : ""}
      </div>
    `;
    const header = folderSection.querySelector(".catFolder__head");
    if (isAdmin && group.removable) {
      header.querySelector(".catFolder__drag")?.addEventListener("dragstart", event => {
        event.dataTransfer.setData("application/x-buzmap-folder", group.id);
        event.dataTransfer.effectAllowed = "move";
      });
      header.querySelector(".catFolder__drag")?.addEventListener("dragend", () => folderSection.classList.remove("catFolder--drop-target"));
      header.querySelector('[data-folder-act="up"]')?.addEventListener("click", () => reorderCategoryFolder(group.id, -1));
      header.querySelector('[data-folder-act="down"]')?.addEventListener("click", () => reorderCategoryFolder(group.id, 1));
      header.querySelector('[data-folder-act="rename"]')?.addEventListener("click", () => renameCategoryFolder(group.id));
      header.querySelector('[data-folder-act="delete"]')?.addEventListener("click", () => deleteCategoryFolder(group.id));
      header.addEventListener("dragover", event => {
        const types = [...(event.dataTransfer?.types || [])];
        if (types.includes("application/x-buzmap-category") || types.includes("application/x-buzmap-folder")) {
          event.preventDefault();
          event.dataTransfer.dropEffect = "move";
          folderSection.classList.add("catFolder--drop-target");
        }
      });
      header.addEventListener("dragleave", event => {
        if (!header.contains(event.relatedTarget)) folderSection.classList.remove("catFolder--drop-target");
      });
      header.addEventListener("drop", event => {
        event.preventDefault();
        folderSection.classList.remove("catFolder--drop-target");
        const category = event.dataTransfer.getData("application/x-buzmap-category");
        const sourceFolder = event.dataTransfer.getData("application/x-buzmap-folder");
        if (category) moveCategoryToFolder(category, group.id);
        else if (sourceFolder && group.removable) moveCategoryFolderBefore(sourceFolder, group.id);
      });
    }
    if (isAdmin && !group.removable) {
      header.addEventListener("dragover", event => {
        if ([...(event.dataTransfer?.types || [])].includes("application/x-buzmap-category")) {
          event.preventDefault();
          event.dataTransfer.dropEffect = "move";
          folderSection.classList.add("catFolder--drop-target");
        }
      });
      header.addEventListener("dragleave", event => {
        if (!header.contains(event.relatedTarget)) folderSection.classList.remove("catFolder--drop-target");
      });
      header.addEventListener("drop", event => {
        const category = event.dataTransfer.getData("application/x-buzmap-category");
        if (!category) return;
        event.preventDefault();
        folderSection.classList.remove("catFolder--drop-target");
        moveCategoryToFolder(category, "__unfiled__");
      });
    }
    header.querySelector(".catFolder__collapse")?.addEventListener("click", () => {
      if (collapsedCategoryFolders.has(group.id)) collapsedCategoryFolders.delete(group.id);
      else collapsedCategoryFolders.add(group.id);
      saveLocalState();
      folderSection.classList.toggle("catFolder--collapsed", collapsedCategoryFolders.has(group.id));
      const button = header.querySelector(".catFolder__collapse");
      const expanded = !collapsedCategoryFolders.has(group.id);
      button.setAttribute("aria-expanded", String(expanded));
      button.setAttribute("aria-label", `${expanded ? "Свернуть" : "Развернуть"} папку ${group.name}`);
      button.textContent = expanded ? "⌃" : "⌄";
    });

    for (const cat of categories) {
      const count = counts.get(cat) || 0;
      const color = hashColor(cat);
      const row = document.createElement("div");
      row.className = "cat" + (isAdmin ? " cat--draggable" : "");
      row.setAttribute("data-cat", cat);
      row.draggable = !!isAdmin;
      row.innerHTML = `
        ${isAdmin ? `<div class="cat__drag" title="Перетащите в папку или для сортировки">⠿</div>` : ""}
        <div class="cat__left"><div class="dot" style="background:${color}"></div><div class="cat__name">${esc(getCategoryTitle(cat))}</div></div>
        <div class="cat__count">${count}</div>
        <label class="cat__toggle" title="Показать/скрыть категорию"><input type="checkbox" data-cat="${esc(cat)}" ${enabledCategories.has(cat) ? "checked" : ""}/></label>
        ${isAdmin ? `<div class="cat__actions"><button class="iconBtn" type="button" data-act="edit" title="Настроить категорию">✎</button><button class="iconBtn iconBtn--danger" type="button" data-act="del" title="Удалить категорию">🗑</button></div>` : ""}
      `;
      if (isAdmin) {
        row.addEventListener("dragstart", e => { row.classList.add("cat--dragging"); e.dataTransfer.setData("text/plain", cat); e.dataTransfer.setData("application/x-buzmap-category", cat); e.dataTransfer.effectAllowed = "move"; });
        row.addEventListener("dragend", () => row.classList.remove("cat--dragging"));
        row.addEventListener("dragover", e => e.preventDefault());
        row.addEventListener("drop", e => {
          e.preventDefault();
          const from = e.dataTransfer.getData("text/plain");
          const a = categoryOrder.indexOf(from), b = categoryOrder.indexOf(cat);
          if (!from || from === cat || a < 0 || b < 0) return;
          categoryOrder.splice(a, 1); categoryOrder.splice(b, 0, from);
          saveLocalState(); buildCategories(rawPoints);
        });
        row.querySelector('[data-act="edit"]')?.addEventListener("click", e => { e.stopPropagation(); openCategoryEditor(cat); });
        row.querySelector('[data-act="del"]')?.addEventListener("click", e => { e.stopPropagation(); deleteCategory(cat); });
      }
      folderSection.appendChild(row);
    }
    $categories.appendChild(folderSection);
  }

  $categories.querySelectorAll("input[type=checkbox][data-folder-toggle]").forEach(input => {
    input.addEventListener("change", () => {
      const folderId = input.getAttribute("data-folder-toggle");
      for (const category of categoryOrder.filter(item => categoryFolderId(item) === folderId)) {
        if (input.checked) enabledCategories.add(category);
        else enabledCategories.delete(category);
      }
      userForcedNone = enabledCategories.size === 0;
      $categories.querySelectorAll("input[type=checkbox][data-cat]").forEach(categoryInput => {
        categoryInput.checked = enabledCategories.has(categoryInput.getAttribute("data-cat"));
      });
      syncFolderCheckboxes();
      saveEnabledCategorySelection();
      applyFiltersAndRender();
    });
  });

  $categories.querySelectorAll("input[type=checkbox][data-cat]").forEach(cb => {
    cb.addEventListener("change", (e) => {
      const c = e.target.getAttribute("data-cat");
      if (!c) return;
      if (e.target.checked) enabledCategories.add(c);
      else enabledCategories.delete(c);
      userForcedNone = enabledCategories.size === 0;
      syncFolderCheckboxes();
      saveEnabledCategorySelection();
      applyFiltersAndRender();
    });
  });
  syncFolderCheckboxes();
  renderCategoryPresets();
}

let markerMenuTypes = [];
function getExistingMarkerTypes() {
  const types = new Map();
  for (const point of rawPoints) {
    const category = point.category || "building";
    if (category === "other") continue;
    const name = String(point.name || getCategoryTitle(category)).trim();
    const key = JSON.stringify([category, norm(name)]);
    const icon = point.markerIcon || categoryMeta?.[category]?.icon || "";
    const loot = getPointLoot(point);
    if (!types.has(key)) types.set(key, { category, name, icon, loot: [], count: 0, iconVotes: new Map() });
    const type = types.get(key);
    type.count++;
    if (icon) type.iconVotes.set(icon, (type.iconVotes.get(icon) || 0) + 1);
    for (const item of loot) {
      const itemKey = lootKey(item);
      if (!type.loot.some(existing => lootKey(existing) === itemKey)) type.loot.push(item);
    }
  }
  return [...types.values()].map(type => {
    const preferredIcon = [...type.iconVotes.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
    return { ...type, icon: preferredIcon || type.icon || "", loot: type.loot.sort((a, b) => a.localeCompare(b, "ru")) };
  }).sort((a, b) =>
    getCategoryTitle(a.category).localeCompare(getCategoryTitle(b.category), "ru") ||
    a.name.localeCompare(b.name, "ru")
  );
}
function renderMarkerMenuCategories() {
  if (!$markerMenuCategories) return;
  markerMenuTypes = getExistingMarkerTypes();
  const query = markerMenuQuery;
  const filtered = markerMenuTypes.filter(type =>
    !query || norm(type.name).includes(query) || norm(getCategoryTitle(type.category)).includes(query) ||
    norm(type.category).includes(query) || type.loot.some(item => norm(item).includes(query))
  );
  $markerMenuCategories.innerHTML = filtered.map(type => {
    const iconUrl = type.icon ? (assetCache.get(type.icon) || type.icon) : "";
    const markerIcon = iconUrl
      ? `<span class="markerChoice__icon"><img src="${esc(iconUrl)}" alt=""></span>`
      : `<span class="markerChoice__dot" style="--marker-color:${hashColor(type.category)}"></span>`;
    const lootText = type.loot.length ? type.loot.join(", ") : "Добыча не указана";
    return `<button class="markerChoice" type="button" role="menuitem" data-place-type="${markerMenuTypes.indexOf(type)}">
      ${markerIcon}<span class="markerChoice__copy"><b>${esc(type.name)}</b><small>${esc(getCategoryTitle(type.category))} · ${type.count} шт. · ${esc(lootText)}</small></span><span class="markerChoice__plus">${markerMenuMode === "place" ? "+" : "→"}</span>
    </button>`;
  }).join("") || `<div class="markerMenu__empty">Типы меток не найдены</div>`;
}

function positionMarkerMenu(event) {
  const nativeEvent = event.originalEvent;
  const x = nativeEvent?.clientX ?? 12;
  const y = nativeEvent?.clientY ?? 12;
  $markerMenu.style.left = `${x}px`;
  $markerMenu.style.top = `${y}px`;
  $markerMenu.classList.add("markerMenu--open");
  $markerMenu.setAttribute("aria-hidden", "false");
  const rect = $markerMenu.getBoundingClientRect();
  const left = Math.max(12, Math.min(x, window.innerWidth - rect.width - 12));
  const top = Math.max(12, Math.min(y, window.innerHeight - rect.height - 12));
  $markerMenu.style.left = `${left}px`;
  $markerMenu.style.top = `${top}px`;
}

function openMarkerMenu(event) {
  if (proposalMoveDraft) {
    event.originalEvent?.preventDefault();
    closeMarkerMenu();
    return;
  }
  const canPropose = !!(currentUser && mapApproved && !editorAuthorized);
  if (!((editorAuthorized && isAdmin) || canPropose) || !$markerMenu) {
    event.originalEvent?.preventDefault();
    return;
  }
  const hitPoint = findPointAtCanvasPoint(event.containerPoint);
  if (hitPoint) return openPointActionsMenu(event, hitPoint);
  event.originalEvent?.preventDefault();
  pendingMarkerId = null;
  pendingPoint = { x: event.latlng.lng, y: event.latlng.lat };
  markerMenuMode = isAdmin ? "place" : "propose";
  markerMenuQuery = "";
  if ( $markerMenuTitle) $markerMenuTitle.textContent = markerMenuMode === "place" ? "Выберите тип метки" : "Предложить новую метку";
  if ( $markerMenuFoot) $markerMenuFoot.textContent = markerMenuMode === "place"
    ? "Ищите по названию метки, категории или добыче"
    : "Метка появится на карте только после одобрения владельцем";
  if ($markerMenuSearch) {
    $markerMenuSearch.hidden = false;
    $markerMenuSearch.value = "";
  }
  if ($markerMenuCategories) $markerMenuCategories.hidden = false;
  if ($pointMenuActions) $pointMenuActions.hidden = true;
  renderMarkerMenuCategories();
  positionMarkerMenu(event);
  $markerMenuSearch?.focus();
}

function openPointActionsMenu(event, point) {
  const canPropose = !!(currentUser && mapApproved && !editorAuthorized);
  if (!((editorAuthorized && isAdmin) || canPropose) || !$markerMenu) {
    event.originalEvent?.preventDefault();
    return;
  }
  event.originalEvent?.preventDefault();
  event.originalEvent?.stopPropagation();
  pendingPoint = null;
  pendingMarkerId = point.id;
  if ($markerMenuTitle) $markerMenuTitle.textContent = point.name || getCategoryTitle(point.category);
  if ($markerMenuFoot) $markerMenuFoot.textContent = isAdmin
    ? "Действие применится к выбранной метке"
    : "Выберите, что отправить владельцу на рассмотрение";
  if ($markerMenuSearch) $markerMenuSearch.hidden = true;
  if ($markerMenuCategories) $markerMenuCategories.hidden = true;
  if ($pointMenuActions) $pointMenuActions.hidden = false;
  if ($pointMenuEdit) $pointMenuEdit.hidden = !isAdmin;
  if ($pointMenuDelete) $pointMenuDelete.hidden = !isAdmin;
  if ($pointMenuSuggestEdit) $pointMenuSuggestEdit.hidden = isAdmin;
  positionMarkerMenu(event);
}

function closeMarkerMenu() {
  $markerMenu?.classList.remove("markerMenu--open");
  $markerMenu?.setAttribute("aria-hidden", "true");
  pendingPoint = null;
  pendingMarkerId = null;
}

function pointMatches(p) {
  if (!searchQuery) return enabledCategories.has(p.category);

  const q = searchQuery;
  if (getPointLoot(p).some(item => norm(item).includes(q))) return true;
  if (!enabledCategories.has(p.category)) return false;
  return (
    norm(p.name).includes(q) ||
    norm(getPointDescription(p)).includes(q) ||
    norm(p.category).includes(q) ||
    norm(getCategoryTitle(p.category)).includes(q)
  );
}

function renderResourceSuggestions() {
  if (!$resourceSuggestions) return;
  const suggestions = findLootSearchSuggestions(searchQuery);
  if (!suggestions.length) {
    $resourceSuggestions.hidden = true;
    $resourceSuggestions.innerHTML = "";
    $search?.setAttribute("aria-expanded", "false");
    return;
  }
  $resourceSuggestions.innerHTML = suggestions.slice(0, 8).map(item => {
    const categories = [...item.categories].sort((a, b) => a.localeCompare(b, "ru")).join(", ");
    return `<button class="resourceSuggestion" type="button" role="option" data-loot-query="${esc(item.name)}"><b>${esc(item.name)}</b><small>Добывается в категориях: ${esc(categories)} · ${item.points} меток</small></button>`;
  }).join("") + `<div class="resourceSuggestionNote">Поиск предмета объединяет совпадения между категориями, даже если их фильтры выключены.</div>`;
  $resourceSuggestions.hidden = false;
  $search?.setAttribute("aria-expanded", "true");
}

function closeResourceSuggestions() {
  if (!$resourceSuggestions) return;
  $resourceSuggestions.hidden = true;
  $search?.setAttribute("aria-expanded", "false");
}

function updateMoveUndoButton() {
  if (!$undoMoveBtn) return;
  const lastMove = markerMoveHistory.at(-1);
  const point = lastMove && rawPoints.find(item => item.id === lastMove.pointId);
  $undoMoveBtn.hidden = !isAdmin || !point;
  if (point) {
    const title = point.name || getCategoryTitle(point.category) || point.category;
    $undoMoveBtn.title = `Отменить перемещение: ${title}`;
  }
}

function undoLastMarkerMove() {
  if (!isAdmin || !markerMoveHistory.length) return;
  const previous = markerMoveHistory.pop();
  const point = rawPoints.find(item => item.id === previous.pointId);
  if (!point) {
    updateMoveUndoButton();
    return;
  }
  point.x = previous.x;
  point.y = previous.y;
  saveLocalState();
  applyFiltersAndRender();
}

function applyFiltersAndRender() {
  markerFiltersDirty = true;
  syncMapZoneCategoryVisibility();
  scheduleMarkerRender();
}

function scheduleMarkerRender() {
  if (markerRenderFrame) return;
  markerRenderFrame = requestAnimationFrame(renderFilteredMarkers);
}

function getPointPopupHtml(point) {
  const category = point.category || "building";
  const title = point.name || getCategoryTitle(category) || category;
  const description = getPointDescription(point).split(/\r?\n/).map(esc).join("<br>");
  const loot = getPointLoot(point);
  const lootHtml = loot.length ? `<section class="pointCard__loot"><div class="pointCard__sectionTitle">ДОБЫВАЕТСЯ</div><div class="pointCard__chips">${loot.map(item => `<span class="pointCard__chip">${esc(item)}</span>`).join("")}</div></section>` : "";
  const descriptionImage = point.descriptionImage ? (assetCache.get(point.descriptionImage) || point.descriptionImage) : "";
  const hasDescriptionOrImage = !!(description || descriptionImage);
  const updatedRaw = point.updatedAt || point.updated_at || point.modifiedAt || point.createdAt || point.created_at || "";
  const updatedDate = updatedRaw ? new Date(updatedRaw) : null;
  const updatedLabel = updatedDate && !Number.isNaN(updatedDate.getTime()) ? new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "short", year: "numeric" }).format(updatedDate) : "";
  return `
    <article class="pointCard">
      <header class="pointCard__header${hasDescriptionOrImage ? " pointCard__header--divider" : ""}"><h3 class="pointCard__title">${esc(title)}</h3></header>
      ${descriptionImage ? `<img class="popupDescriptionImage pointCard__image" src="${esc(descriptionImage)}" alt="${esc(title)}">` : ""}
      ${description ? `<section class="pointCard__description">${description}</section>` : ""}
      ${lootHtml}
      ${updatedLabel ? `<footer class="pointCard__meta">Обновлено: ${esc(updatedLabel)}</footer>` : ""}
      ${isAdmin ? `<div class="pointPopupAdminActions"><button data-edit-point="${esc(point.id)}" class="btn" type="button">Редактировать точку</button></div>` : ""}
    </article>
  `;
}
function openPointPopup(latlng, point) {
  activePointPopup = point;
  pointPopup.setLatLng(latlng);
  pointPopup.setContent(getPointPopupHtml(point));
  map.openPopup(pointPopup);
  bindPointPopupActions();
}

function renderFilteredMarkers() {
  markerRenderFrame = 0;
  if (markerFiltersDirty) {
    markerFiltersDirty = false;
    visiblePoints = rawPoints.filter(pointMatches);

    const total = rawPoints.length;
    const visible = visiblePoints.length;
    $stats.textContent =
      `Точек: ${total}. Видимо: ${visible}` +
      (droppedOutOfBounds ? `. Отброшено вне карты: ${droppedOutOfBounds}` : "");
  }

  let markerViewport;
  try {
    markerViewport = map.getBounds().pad(0.12);
  } catch {
    markerViewport = L.latLngBounds(bounds);
  }
  canvasVisiblePoints = visiblePoints.filter(point => markerViewport.contains([point.y, point.x]));
  drawPointCanvas();

  if (activePointPopup && !canvasVisiblePoints.some(point => point.id === activePointPopup.id)) {
    map.closePopup(pointPopup);
    activePointPopup = null;
  }
  updateMoveUndoButton();
}

map.on("click", event => {
  if (zoneAppendMode && zoneEditingId) {
    const zone = mapZones.find(item => item.id === zoneEditingId);
    if (zone) {
      const candidate = { x: Number(event.latlng.lng.toFixed(2)), y: Number(event.latlng.lat.toFixed(2)) };
      const insertedIndex = insertZoneVertex(zone, candidate);
      if (insertedIndex >= 0) {
        zoneAppendAddedCount += 1;
        renderMapZones();
        L.circleMarker([candidate.y, candidate.x], {
          radius: 5, color: "#fff", weight: 2, fillColor: "#e5a944", fillOpacity: 1, interactive: false
        }).addTo(zoneEditHandlesLayer);
        const label = $zoneDrawToolbar?.querySelector("span");
        if (label) label.textContent = "Добавлено точек: " + zoneAppendAddedCount + ". Продолжайте щёлкать по границе или сохраните контур.";
      }
    }
    return;
  }
  if (zoneDrawMode) {
    zoneDraftPoints.push({ x: Number(event.latlng.lng.toFixed(2)), y: Number(event.latlng.lat.toFixed(2)) });
    redrawZoneDraft();
    return;
  }
  const cluster = markerClusteringEnabled ? findClusterAtCanvasPoint(event.containerPoint) : null;
  if (cluster) { openCluster(cluster); return; }
  const point = findPointAtCanvasPoint(event.containerPoint);
  if (point) openPointPopup([point.y, point.x], point);
});
map.on("zoomend resize", scheduleMarkerRender);
map.on("moveend", scheduleMarkerRender);

async function init() {
  await refreshGuestAccessSetting();
  await initializeAuth();
  await loadRemoteCategoryConfig();
  let pendingCategoryConfig = null;
  let legacyLocalCategoryConfig = null;
  let needsLegacyCategoryRecovery = false;
  let recoveredLegacyCategoryConfig = false;
  if ((!categoryMeta || !Object.keys(categoryMeta).length) && window.AD_MAP_DATA?.categoryMeta) {
    categoryMeta = window.AD_MAP_DATA.categoryMeta;
  }
  if ((!Array.isArray(categoryOrder) || !categoryOrder.length) && Array.isArray(window.AD_MAP_DATA?.categoryOrder)) {
    categoryOrder = window.AD_MAP_DATA.categoryOrder;
  }
  if ((!Array.isArray(categoryFolders) || !categoryFolders.length) && Array.isArray(window.AD_MAP_DATA?.categoryFolders)) {
    categoryFolders = window.AD_MAP_DATA.categoryFolders;
  }
  if ((!categoryFolderAssignments || !Object.keys(categoryFolderAssignments).length) && window.AD_MAP_DATA?.categoryFolderAssignments) {
    categoryFolderAssignments = window.AD_MAP_DATA.categoryFolderAssignments;
  }
  try {
    let data = window.AD_MAP_DATA;
    if (location.protocol !== "file:") {
      try {
        const publishedResponse = await fetch(MAP_DATA_URL, { cache: "no-store" });
        if (publishedResponse.ok) {
          const published = await publishedResponse.json();
          if (published.format === "ad-map-backup-v1" && Array.isArray(published.points)) {
            data = published;
            for (const [key, value] of Object.entries(published.assets || {})) {
              if (typeof value === "string" && (key === "mapBackground" || key.startsWith("custom-icon:") || key.startsWith("custom-description:"))) {
                assetCache.set(key, value);
              }
            }
          }
        }
      } catch (error) {
        console.warn("Опубликованная копия карты не найдена или повреждена:", error);
      }
    }
    if (!data) {
      const r = await fetch(POINTS_URL, { cache: "no-store" });
      data = await r.json();
    }
    const points = Array.isArray(data) ? data : (data.points || []);
    if (Array.isArray(data.categoryOrder)) categoryOrder = data.categoryOrder.filter(category => category !== "other");
    if (data.categoryMeta && typeof data.categoryMeta === "object") categoryMeta = { ...data.categoryMeta };
    if (Array.isArray(data.lootCatalog)) lootCatalog = normalizeLootCatalog(data.lootCatalog);
    if (Array.isArray(data.categoryFolders)) categoryFolders = data.categoryFolders;
    if (data.categoryFolderAssignments && typeof data.categoryFolderAssignments === "object") categoryFolderAssignments = data.categoryFolderAssignments;
    rawPoints = preparePoints(points);
    const publishedMap = assetCache.get("mapBackground");
    if (publishedMap) {
      const { width, height } = await getImageSize(publishedMap);
      setMapImage(publishedMap, width, height);
    }
    initialMapState = JSON.parse(JSON.stringify(currentMapPayload()));
    initialMapBaselineAvailable = true;
    loadLocalState();
    const savedPoints = localStorage.getItem(STORAGE_POINTS);
    if (savedPoints) {
      const localPoints = safeJsonParse(savedPoints, []);
      rawPoints = preparePoints(Array.isArray(localPoints) ? localPoints : (localPoints.points || []));
    }
    const localAssets = await readAllAssets();
    for (const asset of localAssets) assetCache.set(asset.key, asset.value);
    pendingCategoryConfig = readPendingCategoryConfig();
    needsLegacyCategoryRecovery = !pendingCategoryConfig && localStorage.getItem(STORAGE_LOCAL_CATEGORY_RECOVERY) !== "1";
    legacyLocalCategoryConfig = needsLegacyCategoryRecovery ? captureLegacyLocalCategoryConfig() : null;
    const savedMap = assetCache.get("mapBackground");
    if (savedMap) {
      const { width, height } = await getImageSize(savedMap);
      setMapImage(savedMap, width, height);
    }
    normalizeLootData();
  } catch (err) {
    console.error("Points load error", err);
    $stats.textContent = "Ошибка загрузки points.json";
    if (!initialMapBaselineAvailable) {
      rawPoints = [];
      initialMapState = null;
    }
  }

  let cloudPayload = null;
  let restoredOperationQueue = [];
  try {
    restoredOperationQueue = await hydrateMapOperationQueue();
    const storedCloudBase = await readCloudSyncedPayload();
    cloudPayload = await fetchCloudMapState();

    // On startup, compare the browser's persisted map with its last acknowledged
    // cloud base. This recovers edits saved locally before an offline/failed
    // upload could create the operation queue.
    const recoveryBase = storedCloudBase || (initialMapBaselineAvailable ? initialMapState : null);
    if (recoveryBase) {
      const recoveredQueue = collectUnqueuedLocalChanges(recoveryBase, restoredOperationQueue, currentMapPayload());
      if (recoveredQueue.length !== restoredOperationQueue.length) {
        restoredOperationQueue = recoveredQueue;
        await writeMapOperationQueue(restoredOperationQueue);
      }
    }

    if (cloudPayload) {
      await writeCloudSyncedPayload(cloudPayload);
      const startupPayload = applyMapOperationsToPayload(cloudPayload, restoredOperationQueue);
      applyCloudMapPayload(startupPayload);
      recoveredLegacyCategoryConfig = pendingCategoryConfig
        ? false
        : restoreLegacyLocalCategoryConfig(legacyLocalCategoryConfig);
      if (pendingCategoryConfig) applyPendingCategoryConfig(pendingCategoryConfig);
      localStorage.setItem(STORAGE_LOCAL_CATEGORY_RECOVERY, "1");
      await hydrateCloudAssets(currentMapPayload());
      persistCloudPayloadLocally();
      setSyncStatus(restoredOperationQueue.length
        ? "Восстановлены несохранённые изменения — отправляю очередь…"
        : "Общая карта загружена");
    } else {
      // Keep the last acknowledged base (or the published baseline on first
      // visit) available so the same local edits can be queued after reconnect.
      if (recoveryBase) await writeCloudSyncedPayload(recoveryBase);
    }
  } catch (error) {
    console.warn("Не удалось загрузить общую карту или её изображения:", error);
    setSyncStatus(`Не удалось загрузить общую карту: ${error.message}`, true);
  }

  cloudReady = true;
  await loadMapZones();
  capturePointJournalBaseline();
  localStorage.setItem(STORAGE_CHANGE_LOG, JSON.stringify(changeLog));
  localStorage.setItem(STORAGE_LOOT_CATALOG, JSON.stringify(lootCatalog));
  updateAccountUI();
  restoreEnabledCategorySelection();
  buildCategories(rawPoints);
  applyFiltersAndRender();
  if (editorAuthorized && (!cloudPayload || restoredOperationQueue.length || pendingCategoryConfig || recoveredLegacyCategoryConfig || lootCatalogNeedsPersist || hasPendingCloudAssets())) {
    await saveCloudState();
  }
}

$search?.addEventListener("input", (e) => {
  searchQuery = norm(e.target.value);
  renderResourceSuggestions();
  applyFiltersAndRender();
});
$search?.addEventListener("focus", renderResourceSuggestions);
$search?.addEventListener("keydown", event => {
  if (event.key === "Escape") closeResourceSuggestions();
});
$resourceSuggestions?.addEventListener("click", event => {
  const button = event.target.closest("button[data-loot-query]");
  if (!button) return;
  const value = button.getAttribute("data-loot-query") || "";
  if ($search) $search.value = value;
  searchQuery = norm(value);
  closeResourceSuggestions();
  applyFiltersAndRender();
});
document.addEventListener("click", event => {
  if ($resourceSuggestions && !$resourceSuggestions.contains(event.target) && !$search?.contains(event.target)) {
    closeResourceSuggestions();
  }
});

function describeMapOperation(operation) {
  if (operation.type === "point_patch") return `Метка ${operation.point_id}: ${Object.keys(operation.changes || {}).join(", ")}`;
  if (operation.type === "point_add") return `Добавление метки «${operation.point?.name || operation.point?.id}»`;
  if (operation.type === "point_delete") return `Удаление метки ${operation.point_id}`;
  if (operation.type.startsWith("category_meta")) return `Категория «${operation.category_id}»: ${operation.type === "category_meta_delete" ? "удаление" : Object.keys(operation.changes || {}).join(", ")}`;
  if (operation.type === "folder_assignment") return `Папка категории ${operation.category_id}`;
  if (operation.type.startsWith("category_folder")) return `Папка «${operation.folder?.name || operation.folder_id || "порядок папок"}»`;
  if (operation.type === "loot_catalog_item") return `Ресурс «${operation.label}»`;
  if (operation.type.startsWith("category_order")) return "Порядок категорий";
  if (operation.type === "change_log_add") return "Запись журнала изменений";
  return operation.type;
}
async function openMapConflictResolver() {
  let draft;
  try { draft = JSON.parse(localStorage.getItem(mapConflictDraftStorageKey()) || "null"); } catch { draft = null; }
  const operations = Array.isArray(draft?.operations) ? draft.operations : [];
  if (!operations.length) {
    alert("Локальная очередь конфликтов не найдена. Изменения на этом устройстве не затронуты.");
    refreshMapConflictButton();
    return;
  }
  const summary = operations.slice(0, 40).map(operation => `<li>${esc(describeMapOperation(operation))}</li>`).join("");
  openModal("Конфликт синхронизации", `
    <div class="helpText">Другой редактор изменил общую карту одновременно с вами. Найдено ${operations.length} ожидающих операций. Выберите, какую версию оставить.</div>
    <ul class="mapConflictList">${summary}${operations.length > 40 ? "<li>…и другие изменения</li>" : ""}</ul>
    <div class="formActions">
      <button class="btn" type="button" id="mapConflictKeepLocalBtn">Оставить мои изменения</button>
      <button class="btn btn--ghost" type="button" id="mapConflictUseRemoteBtn">Принять общую версию</button>
      <button class="btn btn--ghost" type="button" data-close>Пока не решать</button>
    </div>
    <div class="helpText">«Оставить мои изменения» применит локальную очередь поверх актуальной версии сервера. Это может заменить изменения другого редактора в тех же полях.</div>
  `);
  document.getElementById("mapConflictKeepLocalBtn")?.addEventListener("click", async event => {
    const button = event.currentTarget;
    button.disabled = true;
    try {
      const latest = await fetchCloudMapState();
      if (!latest) throw new Error("Не удалось получить общую версию карты.");
      const storedQueue = await hydrateMapOperationQueue();
      // Conflict draft is a second recovery copy. Fall back to it if browser
      // storage retained the draft but the operation queue itself was lost.
      const queued = storedQueue.length ? storedQueue : operations;
      // Preserve any edits made while the user was choosing a resolution and
      // the latest server snapshot was being fetched.
      const latestLocalPayload = currentMapPayload();
      const queuedWithConcurrentEdits = collectUnqueuedLocalChanges(latest, queued, latestLocalPayload);
      const rebased = rebaseQueuedMapOperations(latest, queuedWithConcurrentEdits);
      await writeMapOperationQueue(rebased);
      await writeCloudSyncedPayload(latest);
      const localView = applyMapOperationsToPayload(latest, rebased);
      applyCloudMapPayload(localView);
      await hydrateCloudAssets(localView);
      persistCloudPayloadLocally();
      localStorage.removeItem(mapConflictDraftStorageKey());
      closeModal();
      refreshMapConflictButton();
      setSyncStatus("Локальные изменения объединены с общей картой. Сохраняю…");
      scheduleCloudSave();
    } catch (error) {
      button.disabled = false;
      setSyncStatus("Не удалось разрешить конфликт: " + (error.message || error), true);
    }
  });
  document.getElementById("mapConflictUseRemoteBtn")?.addEventListener("click", async event => {
    const button = event.currentTarget;
    button.disabled = true;
    try {
      const latest = await fetchCloudMapState();
      if (!latest) throw new Error("Не удалось получить общую версию карты.");
      await writeMapOperationQueue([]);
      localStorage.removeItem(STORAGE_PENDING_CATEGORY_CONFIG);
      lootCatalogNeedsPersist = false;
      await writeCloudSyncedPayload(latest);
      applyCloudMapPayload(latest);
      await hydrateCloudAssets(latest);
      persistCloudPayloadLocally();
      localStorage.removeItem(mapConflictDraftStorageKey());
      closeModal();
      refreshMapConflictButton();
      setSyncStatus("Принята общая версия карты");
    } catch (error) {
      button.disabled = false;
      setSyncStatus("Не удалось загрузить общую версию: " + (error.message || error), true);
    }
  });
}
function openModal(title, html) {
  if (!$modal || !$modalBody || !$modalTitle) return;
  proposalRenderGeneration++;
  activeProposalView = "";
  $modalTitle.textContent = title;
  $modalBody.innerHTML = html;
  $modal.setAttribute("aria-hidden", "false");
}


function openBulkRenameModal() {
  if (!editorAuthorized || !isAdmin) return;

  const groups = new Map();
  for (const point of rawPoints) {
    const name = String(point.name || "").trim();
    if (!name) continue;
    if (!groups.has(name)) groups.set(name, []);
    groups.get(name).push(point);
  }

  const entries = [...groups.entries()].sort((a, b) => a[0].localeCompare(b[0], "ru"));
  if (!entries.length) {
    alert("На карте пока нет точек с названиями.");
    return;
  }

  const options = entries.map(([name, points], index) =>
    `<option value="${index}">${esc(name)} — ${points.length} ${points.length === 1 ? "точка" : points.length < 5 ? "точки" : "точек"}</option>`
  ).join("");

  openModal("Массовое переименование точек", `
    <div class="formRow">
      <label for="bulkRenameSource">Какое название переименовать?</label>
      <select class="field" id="bulkRenameSource">${options}</select>
      <div class="helpText">Список объединяет все точки с одинаковым названием во всех категориях.</div>
    </div>
    <div class="formRow">
      <label for="bulkRenameTarget">Новое название</label>
      <input class="field" id="bulkRenameTarget" maxlength="120" placeholder="Например: Уголёк" />
    </div>
    <div class="formRow">
      <div class="helpText" id="bulkRenamePreview" aria-live="polite"></div>
    </div>
    <div class="formActions">
      <button class="btn" type="button" id="bulkRenameApply">Переименовать все</button>
      <button class="btn btn--ghost" type="button" data-close>Отмена</button>
    </div>
  `);

  const $source = document.getElementById("bulkRenameSource");
  const $target = document.getElementById("bulkRenameTarget");
  const $preview = document.getElementById("bulkRenamePreview");
  const updatePreview = () => {
    const entry = entries[Number($source?.value) || 0];
    if (!entry || !$preview) return;
    const [name, points] = entry;
    const categoryCounts = new Map();
    for (const point of points) {
      const title = getCategoryTitle(point.category);
      categoryCounts.set(title, (categoryCounts.get(title) || 0) + 1);
    }
    const categoryText = [...categoryCounts.entries()]
      .sort((a, b) => a[0].localeCompare(b[0], "ru"))
      .map(([title, count]) => `${title}: ${count}`)
      .join(" · ");
    $preview.textContent = `Будет изменено: ${points.length} точек. Категории: ${categoryText || "не указаны"}. Текущее название: «${name}».`;
    if ($target && !$target.value) $target.placeholder = name;
  };
  $source?.addEventListener("change", () => {
    if ($target) $target.value = "";
    updatePreview();
  });
  updatePreview();

  document.getElementById("bulkRenameApply")?.addEventListener("click", () => {
    if (!editorAuthorized || !isAdmin) return;
    const entry = entries[Number($source?.value) || 0];
    const nextName = String($target?.value || "").trim();
    if (!entry) return;
    if (!nextName) {
      alert("Укажи новое название.");
      $target?.focus();
      return;
    }
    const [oldName, points] = entry;
    if (nextName === oldName) {
      alert("Новое название совпадает с текущим.");
      return;
    }
    if (!confirm(`Переименовать все ${points.length} точек «${oldName}» в «${nextName}»? Координаты, категории и остальные свойства останутся без изменений.`)) return;

    for (const point of points) {
      if (point.name === oldName) point.name = nextName;
    }
    saveLocalState();
    applyFiltersAndRender();
    closeModal();
    setSyncStatus(`Переименовано точек: ${points.length}. Сохранение…`);
  });
}

function openUsageGuide() {
  openModal("Как пользоваться картой", `
    <div class="usageGuide">
      <section><h3>Навигация и просмотр меток</h3><ul>
        <li>Перетаскивайте карту мышью, приближайте и отдаляйте её колёсиком.</li>
        <li>Используйте поиск, чтобы найти место, объект, ресурс или предмет из списка добычи.</li>
        <li>Включайте и выключайте папки и отдельные категории на панели слева.</li>
        <li><b>ЛКМ по метке</b> открывает её карточку с названием, описанием, изображением и списком добычи. Для обычного пользователя это просмотр информации.</li>
        <li><b>ПКМ по существующей метке</b> открывает меню действий. Для предложения правки выберите «Предложить изменение».</li>
      </ul></section>
      ${!currentUser ? `
        <section><h3>Гостевой доступ</h3><p>Без аккаунта доступны карта, поиск, фильтры и просмотр карточек меток. Чтобы отправлять новые метки и предлагать изменения, нужно войти в аккаунт и получить доступ к предложениям.</p></section>
      ` : ""}
      ${currentUser && !editorAuthorized ? `
        ${mapApproved ? `
          <section><h3>Как предложить новую метку</h3><ol>
            <li>Найдите нужное место на карте и нажмите <b>ПКМ по свободному месту</b>.</li>
            <li>В появившемся списке найдите и выберите подходящий тип метки. Категория будет выбрана вместе с типом.</li>
            <li>Заполните название и описание. При необходимости приложите изображение или скриншот — это необязательно. Поддерживаются PNG, JPG, WEBP, GIF и AVIF размером до 6 МБ.</li>
            <li>Проверьте положение. Если нужно передвинуть метку, нажмите <b>«Переместить»</b>: появится временная серая метка. Перетащите её в точное место и нажмите <b>«Назад к предложению»</b>, чтобы вернуться к заполненной форме.</li>
            <li>Нажмите «Отправить владельцу». Новая метка появится на общей карте только после одобрения.</li>
          </ol></section>
          <section><h3>Как предложить изменение существующей метки</h3><ol>
            <li>Найдите метку и нажмите по ней <b>ПКМ</b>.</li>
            <li>В контекстном меню выберите <b>«Предложить изменение»</b>. ЛКМ по метке по-прежнему только открывает её карточку.</li>
            <li>В форме можно изменить название, категорию, описание и список добычи. Для списка добычи укажите, должно ли изменение касаться только этой метки или всей категории.</li>
            <li>Чтобы предложить перенос, нажмите <b>«Переместить»</b>, перетащите временную серую метку в новое место и нажмите <b>«Назад к предложению»</b>. Остальные введённые данные сохранятся.</li>
            <li>При необходимости приложите новое изображение и отправьте предложение владельцу.</li>
          </ol></section>
          <section><h3>Что происходит после отправки</h3><ul>
            <li>Предложение попадает владельцу на проверку и отображается в разделе «Мои предложения» в меню аккаунта.</li>
            <li>Пока предложение ожидает решения, общая карта не меняется. Изменения применяются только после одобрения владельцем.</li>
            <li>Указывайте точное положение и конкретные сведения. Перед созданием новой метки проверьте, нет ли уже такой точки на карте.</li>
          </ul></section>
        ` : `
          <section class="usageGuide__upsell"><h3>Доступ к предложениям</h3><p>Для отправки предложений подтвердите адрес электронной почты и дождитесь, пока владелец карты откроет доступ вашему аккаунту. Пока доступ не открыт, можно пользоваться картой, поиском и фильтрами, но отправлять предложения нельзя.</p></section>
        `}
      ` : ""}
      ${editorAuthorized ? `<section><h3>Редакторам карты</h3><ul>
        <li>Включите «Настроить карту», чтобы добавлять и менять метки напрямую.</li>
        <li>Для перемещения существующих меток используйте режим «Перемещение точек».</li>
        <li>Журнал изменений находится в верхней панели и позволяет просматривать историю правок.</li>
      </ul></section>` : ""}
    </div>
    <div class="formActions"><button class="btn" type="button" data-close>Понятно</button></div>
  `);
}
function closeModal() {
  if (!$modal) return;
  proposalRenderGeneration++;
  activeProposalView = "";
  activePointEditorSession = null;
  $modal.setAttribute("aria-hidden", "true");
  if ($modalBody) $modalBody.innerHTML = "";
}

function openImageViewer(src, alt = "Изображение к метке", returnTarget = null) {
  if (!$imageViewer || !$imageViewerImage || !src) return;
  imageViewerReturnTarget = returnTarget;
  $imageViewerImage.src = src;
  $imageViewerImage.alt = alt;
  $imageViewer.hidden = false;
  $imageViewer.setAttribute("aria-hidden", "false");
  $imageViewerClose?.focus();
}

function closeImageViewer() {
  if (!$imageViewer || $imageViewer.hidden) return;
  $imageViewer.hidden = true;
  $imageViewer.setAttribute("aria-hidden", "true");
  if ($imageViewerImage) $imageViewerImage.removeAttribute("src");
  const returnTarget = imageViewerReturnTarget;
  imageViewerReturnTarget = null;
  if (returnTarget?.isConnected) requestAnimationFrame(() => returnTarget.focus());
}

$imageViewerClose?.addEventListener("click", closeImageViewer);
$imageViewer?.addEventListener("click", event => {
  const target = event.target;
  if (target === $imageViewerImage || target?.hasAttribute?.("data-image-viewer-close")) closeImageViewer();
});

function updateAccountUI() {
  if ($authButton) $authButton.textContent = currentUser ? (currentProfile?.nickname || "Аккаунт") : "Войти";
  if ($contributorTopBtn) $contributorTopBtn.hidden = false;
  if ($supportTicketBtn) $supportTicketBtn.hidden = !(currentUser && currentRole !== "owner" && !editorAuthorized);
  if ($presetPanel) $presetPanel.hidden = !currentUser;
  if ($registrationBell) $registrationBell.hidden = !(currentUser && currentRole === "owner");
  if ($proposalBell) $proposalBell.hidden = !(currentUser && currentRole === "owner");
  if (!(currentUser && currentRole === "owner")) {
    pendingRegistrationCount = 0;
    renderRegistrationBellCount();
    pendingProposalCount = 0;
    renderProposalBellCount();
  }
  if ($changeJournalTopBtn) $changeJournalTopBtn.hidden = !editorAuthorized;
  if (!editorAuthorized) closeChangeJournalPanel();
  if ($adminToggle) {
    $adminToggle.hidden = false;
    if (!currentUser) $adminToggle.textContent = "Войти для правок";
    else if (!editorAuthorized) $adminToggle.textContent = "Доступ: просмотр";
    else $adminToggle.textContent = isAdmin ? "Закрыть настройки" : "Настроить карту";
    $adminToggle.classList.toggle("btn--active", isAdmin);
  }
  if ($adminBar) $adminBar.style.display = editorAuthorized && isAdmin ? "grid" : "none";
  if ($pointMoveToggle) $pointMoveToggle.checked = pointMoveEnabled;
  if ($folderHelp) $folderHelp.hidden = !(editorAuthorized && isAdmin);
  if ($addCategoryBtn) $addCategoryBtn.disabled = !(editorAuthorized && isAdmin);
  if ($addFolderBtn) $addFolderBtn.disabled = !(editorAuthorized && isAdmin);
  if ($zonesManagerBtn) $zonesManagerBtn.hidden = !(currentUser && currentRole === "owner" && isAdmin);
  if ($exportBtn) $exportBtn.disabled = !(editorAuthorized && isAdmin);
  if ($uploadMapBtn) $uploadMapBtn.disabled = !(editorAuthorized && isAdmin);
  if ($backupExportBtn) $backupExportBtn.disabled = !(editorAuthorized && isAdmin);
  if ($backupImportBtn) $backupImportBtn.disabled = !(editorAuthorized && isAdmin);
  if (supabaseSetupError) setSyncStatus("Проверьте настройку Supabase и выполните setup.sql", true);
  else if (currentUser && !mapApproved) setSyncStatus("Вы вошли. Для отправки предложений дождитесь подтверждения владельца.");
  else if (currentUser && !editorAuthorized) setSyncStatus("Вы вошли как игрок. Можно предлагать правки владельцу.");
  else if (!currentUser) setSyncStatus("Гостевой просмотр. Войдите для личных пресетов и предложений.");
  else if (editorAuthorized && !cloudSaveInFlight) setSyncStatus("У вас есть доступ к общей карте");
}

async function refreshGuestAccessSetting() {
  if (!supabaseClient) return;
  const { data, error } = await supabaseClient.from("map_site_settings")
    .select("guest_access_enabled").eq("id", "main").maybeSingle();
  if (error) { console.warn("Не удалось загрузить настройку гостевого доступа:", error.message); return; }
  if (typeof data?.guest_access_enabled === "boolean") {
    guestAccessEnabled = data.guest_access_enabled;
    updateAuthGate();
  }
}

async function toggleGuestAccess() {
  if (!editorAuthorized || !currentUser || !supabaseClient) return;
  const nextValue = !guestAccessEnabled;
  const button = document.getElementById("guestAccessToggleBtn");
  if (button) { button.disabled = true; button.textContent = "Сохраняю…"; }
  const { error } = await supabaseClient.from("map_site_settings")
    .update({ guest_access_enabled: nextValue, updated_at: new Date().toISOString(), updated_by: currentUser.id })
    .eq("id", "main");
  if (error) {
    alert("Не удалось изменить гостевой доступ: " + error.message);
    if (button) { button.disabled = false; button.textContent = guestAccessEnabled ? "Гостевой доступ: включён" : "Гостевой доступ: выключен"; }
    return;
  }
  guestAccessEnabled = nextValue;
  updateAuthGate();
  if (button) { button.disabled = false; button.textContent = guestAccessEnabled ? "Гостевой доступ: включён" : "Гостевой доступ: выключен"; }
}

function updateAuthGate() {
  if (currentUser) {
    guestContinuedThisSession = false;
    try { sessionStorage.removeItem(STORAGE_GUEST_CONTINUE); } catch {}
  }
  let guestContinued = guestContinuedThisSession;
  try { guestContinued ||= sessionStorage.getItem(STORAGE_GUEST_CONTINUE) === "1"; } catch {}
  const showWelcome = !currentUser && !guestContinued;
  if ($authGateGuest) $authGateGuest.hidden = !guestAccessEnabled;
  if ($authGateStatus) $authGateStatus.hidden = !guestAccessEnabled;
  if ($authGate) {
    $authGate.hidden = !showWelcome;
    $authGate.setAttribute("aria-hidden", String(!showWelcome));
  }
  if ($layout) $layout.inert = showWelcome;
}

async function refreshCurrentProfile(promptIfMissing = false) {
  currentProfile = null;
  profileLoadFailed = false;
  if (!currentUser || !supabaseClient) return;
  const { data, error } = await supabaseClient.from("map_profiles").select("nickname").eq("user_id", currentUser.id).maybeSingle();
  if (error) {
    profileLoadFailed = true;
    console.warn("Не удалось загрузить профиль:", error.message);
    return;
  }
  currentProfile = data || null;
  if (!currentProfile && promptIfMissing && nicknamePromptedUserId !== currentUser.id) {
    nicknamePromptedUserId = currentUser.id;
    openNicknameModal(true);
  }
}

function openNicknameModal(required = false) {
  if (!currentUser) return;
  const existing = currentProfile?.nickname || "";
  openModal(existing ? "Ваш никнейм" : "Укажите никнейм", `
    <div class="helpText">${required ? "Перед использованием предложений укажите публичный никнейм. Он будет отображаться в рейтинге участников, а ваша почта останется скрытой." : "Никнейм виден другим участникам и используется в рейтинге вклада в развитие карты."}</div>
    <div class="formRow"><label for="profileNickname">Никнейм</label><input class="field" id="profileNickname" maxlength="20" autocomplete="nickname" value="${esc(existing)}" placeholder="Например, DarkWolf"></div>
    <div class="helpText">От 3 до 20 символов: буквы, цифры, дефис или нижнее подчёркивание. Никнейм должен быть уникальным.</div>
    <div id="profileNicknameNotice" class="proposalNotice" role="status" aria-live="polite"></div>
    <div class="formActions"><button class="btn" type="button" id="profileNicknameSave">${existing ? "Сохранить" : "Продолжить"}</button>${required ? "" : '<button class="btn btn--ghost" type="button" data-close>Отмена</button>'}</div>
  `);
  document.getElementById("profileNicknameSave")?.addEventListener("click", async event => {
    const button = event.currentTarget;
    const notice = document.getElementById("profileNicknameNotice");
    const nickname = String(document.getElementById("profileNickname")?.value || "").trim();
    const setNotice = (message, failed = false) => {
      if (!notice) return;
      notice.textContent = message;
      notice.classList.toggle("proposalNotice--error", failed);
    };
    if (!/^[\p{L}\p{N}_-]{3,20}$/u.test(nickname)) {
      setNotice("Используйте 3–20 букв, цифр, дефисов или нижних подчёркиваний.", true);
      return;
    }
    button.disabled = true;
    setNotice("Сохраняю никнейм…");
    const { error } = await supabaseClient.from("map_profiles").upsert({ user_id: currentUser.id, nickname }, { onConflict: "user_id" });
    button.disabled = false;
    if (error) {
      setNotice(error.code === "23505" ? "Этот никнейм уже занят. Выберите другой." : `Не удалось сохранить: ${error.message}`, true);
      return;
    }
    currentProfile = { nickname };
    profileLoadFailed = false;
    closeModal();
    updateAccountUI();
  });
}

async function openContributorLeaderboard() {
  const isOwner = currentRole === "owner";
  openModal("ТОП ВКЛАД В РАЗВИТИЕ", "<div class=\"proposalEmpty\">Загружаю рейтинг участников…</div>");
  const { data, error } = await supabaseClient.rpc(isOwner ? "get_contributor_leaderboard_admin" : "get_contributor_leaderboard");
  if (error) {
    $modalBody.innerHTML = `<div class="helpText">Не удалось загрузить рейтинг.</div><div class="helpText hint--error">${esc(error.message)}. Возможно, ещё не выполнена миграция рейтинга.</div>`;
    return;
  }
  const rows = Array.isArray(data) ? data : [];
  const activeRows = isOwner ? rows.filter(row => !row.is_hidden) : rows;
  const hiddenRows = isOwner ? rows.filter(row => row.is_hidden) : [];
  const medals = ["🥇", "🥈", "🥉"];
  const renderRows = (items, hidden = false) => items.map((row, index) => {
    const rank = index + 1;
    const identity = isOwner
      ? `<div class="contributorIdentity"><strong>${esc(row.nickname)}</strong>${currentUser && row.user_id === currentUser.id ? "<span>Это вы</span>" : ""}</div>`
      : `<div class="contributorIdentity"><strong>${esc(row.nickname)}</strong>${currentUser && row.is_self ? "<span>Это вы</span>" : ""}</div>`;
    const control = isOwner ? `<button class="btn btn--ghost" type="button" data-leaderboard-user="${esc(row.user_id)}" data-leaderboard-hidden="${hidden ? "false" : "true"}">${hidden ? "Вернуть в топ" : "Убрать из топа"}</button>` : "";
    return `<div class="contributorRow ${currentUser && (row.user_id === currentUser.id || row.is_self) ? "contributorRow--self" : ""}">
      <span class="contributorRank">${medals[index] || rank}</span>
      ${identity}
      <strong class="contributorScore">${Number(row.accepted_count) || 0}</strong>
      ${control}
    </div>`;
  }).join("");
  const activeHtml = renderRows(activeRows);
  const hiddenHtml = renderRows(hiddenRows, true);
  const intro = "<div class=\"contributorIntro\">Участники, чьи предложения по добавлению и исправлению меток были приняты владельцем карты.</div>";
  $modalBody.innerHTML = `${intro}
    ${isOwner ? "<div class=\"helpText\">Управление рейтингом: скрытие убирает участника только из публичного топа. Его аккаунт и принятые предложения сохраняются.</div>" : ""}
    <div class="contributorList">${activeHtml || "<div class=\"proposalEmpty\">Пока нет участников в публичном рейтинге.</div>"}</div>
    ${isOwner ? `<div class="contributorIntro">Скрытые участники (${hiddenRows.length})</div><div class="contributorList">${hiddenHtml || "<div class=\"helpText\">Скрытых участников нет.</div>"}</div>` : ""}
    <div class="helpText contributorFootnote">Учитываются только принятые предложения на добавление и исправление меток. Жалобы и отклонённые предложения не начисляют баллы.</div>
  `;
  if (isOwner) $modalBody.querySelectorAll("button[data-leaderboard-user]").forEach(button => button.addEventListener("click", async () => {
    const userId = button.getAttribute("data-leaderboard-user") || "";
    const hidden = button.getAttribute("data-leaderboard-hidden") === "true";
    const question = hidden ? "Вернуть этого участника в публичный топ?" : "Убрать этого участника из публичного топа? Принятые предложения и аккаунт останутся без изменений.";
    if (!confirm(question)) return;
    button.disabled = true;
    const { error: updateError } = await supabaseClient.rpc("set_contributor_leaderboard_hidden", { p_user_id: userId, p_hidden: hidden });
    if (updateError) { alert("Не удалось изменить рейтинг: " + updateError.message); button.disabled = false; return; }
    await openContributorLeaderboard();
  }));
}
async function refreshCurrentUser(user, enterEditor = false) {
  const wasApproved = mapApproved;
  const previousUserId = currentUser?.id || null;
  const wasAdmin = isAdmin;
  currentUser = user || null;
  currentRole = null;
  editorAuthorized = false;
  mapApproved = false;
  mapAccessStatus = "pending";
  if (!currentUser) {
    currentProfile = null;
    profileLoadFailed = false;
    nicknamePromptedUserId = "";
    if (realtimeChannel) void supabaseClient?.removeChannel(realtimeChannel);
    realtimeChannel = null;
    realtimeUserId = null;
  }
  if (currentUser && supabaseClient) {
    const [roleResult, accessResult] = await Promise.all([
      supabaseClient.from("map_editors").select("role").eq("user_id", currentUser.id).maybeSingle(),
      supabaseClient.rpc("get_map_access_status")
    ]);
    if (roleResult.error) {
      supabaseSetupError = true;
      console.warn("Не удалось проверить роль редактора:", roleResult.error.message);
    } else {
      supabaseSetupError = false;
      currentRole = roleResult.data?.role || null;
    }
    if (accessResult.error) {
      console.warn("Не удалось проверить подтверждение доступа:", accessResult.error.message);
      mapAccessStatus = currentRole === "owner" ? "approved" : "pending";
    } else {
      mapAccessStatus = accessResult.data || "pending";
    }
    mapApproved = currentRole === "owner" || mapAccessStatus === "approved";
    editorAuthorized = mapApproved && (currentRole === "owner" || currentRole === "editor");
    syncRealtimeSubscriptions();
    void refreshPendingRegistrationCount();
    void refreshPendingProposalCount();
  }
  if (cloudReady) {
    const shouldBeAdmin = resolveEditorMode(previousUserId, currentUser?.id || null, wasAdmin, editorAuthorized, enterEditor);
    if (isAdmin !== shouldBeAdmin) setAdmin(shouldBeAdmin);
    void loadMapZones();
  }
  updateAuthGate();
  updateAccountUI();
  if (currentUser) {
    await refreshCurrentProfile(true);
    updateAccountUI();
  }
  if (!wasApproved && mapApproved && cloudReady) await loadApprovedMapState();
}

async function initializeAuth() {
  if (!supabaseClient) {
    setSyncStatus("Не удалось подключиться к Supabase", true);
    return;
  }
  const { data, error } = await supabaseClient.auth.getSession();
  if (error) console.warn("Не удалось прочитать сессию Supabase:", error.message);
  await refreshCurrentUser(data?.session?.user || null, false);
  supabaseClient.auth.onAuthStateChange((_event, session) => {
    // Auth refreshes (including tab focus/token renewal) must never reopen editor mode.
    setTimeout(() => { void refreshCurrentUser(session?.user || null, false); }, 0);
  });
}

function authRedirectUrl() {
  if (location.protocol === "file:") return "http://localhost:8000/docs/";
  if (["localhost", "127.0.0.1"].includes(location.hostname) && location.port === "8000") {
    return `${location.origin}${location.pathname}`;
  }
  return `${location.origin}${location.pathname}`;
}

function openAuthModal(mode = "login") {
  if (!supabaseClient) {
    alert("Настройки подключения к Supabase не найдены.");
    return;
  }
  const signup = mode === "signup";
  openModal(signup ? "Создать аккаунт" : "Войти в Путевой Атлас", `
    <div class="helpText">${signup ? "Карту можно смотреть без аккаунта. Укажите постоянную почту: временные адреса не принимаются. После регистрации подтвердите адрес электронной почты. Затем владелец проверит заявку и откроет доступ к предложениям. Прямое редактирование выдаётся отдельно." : "Карта открыта для просмотра всем. Войдите, чтобы пользоваться личными пресетами; для отправки предложений нужен подтверждённый владельцем доступ."}</div>
    <div class="formRow"><label for="authEmail">Электронная почта</label><input class="field" id="authEmail" type="email" autocomplete="email" required placeholder="name@example.com" /></div>
    <div class="formRow"><label for="authPassword">Пароль</label><input class="field" id="authPassword" type="password" autocomplete="${signup ? "new-password" : "current-password"}" minlength="8" required placeholder="Не менее 8 символов" /></div>
    <div id="authNotice" class="helpText" role="status"></div>
    <div class="formActions">
      <button class="btn" type="button" id="authSubmit">${signup ? "Зарегистрироваться" : "Войти"}</button>
      <button class="btn btn--ghost" type="button" id="authModeToggle">${signup ? "У меня уже есть аккаунт" : "Создать аккаунт"}</button>
      ${signup ? `<button class="btn btn--ghost" type="button" id="authResend">Отправить письмо подтверждения повторно</button>` : ""}
      ${!signup ? `<button class="btn btn--ghost" type="button" id="authReset">Сбросить пароль</button>` : ""}
    </div>
  `);
  const notice = document.getElementById("authNotice");
  document.getElementById("authModeToggle")?.addEventListener("click", () => openAuthModal(signup ? "login" : "signup"));
  document.getElementById("authResend")?.addEventListener("click", async () => {
    const email = String(document.getElementById("authEmail")?.value || "").trim();
    if (!email) {
      if (notice) notice.textContent = "Сначала укажите адрес электронной почты.";
      return;
    }
    const { error } = await supabaseClient.auth.resend({
      type: "signup",
      email,
      options: { emailRedirectTo: authRedirectUrl() }
    });
    if (notice) notice.textContent = error ? error.message : "Ссылка отправлена повторно. Проверьте почту.";
  });
  document.getElementById("authSubmit")?.addEventListener("click", async () => {
    const email = String(document.getElementById("authEmail")?.value || "").trim();
    const password = String(document.getElementById("authPassword")?.value || "");
    if (!email || password.length < 8) {
      if (notice) notice.textContent = "Укажите почту и пароль длиной не менее 8 символов.";
      return;
    }
    const submit = document.getElementById("authSubmit");
    if (submit) submit.disabled = true;
    if (notice) notice.textContent = signup ? "Создаю аккаунт…" : "Выполняю вход…";
    const result = signup
      ? await supabaseClient.auth.signUp({ email, password, options: { emailRedirectTo: authRedirectUrl() } })
      : await supabaseClient.auth.signInWithPassword({ email, password });
    if (submit) submit.disabled = false;
    if (result.error) {
      const errorText = String(result.error.message || "");
      const temporaryEmailBlocked = /disposable|temporary email|одноразов|временн.*почт/i.test(errorText);
      if (notice) notice.textContent = temporaryEmailBlocked
        ? "Этот адрес относится к временным почтам. Укажите обычный адрес, к которому у вас останется доступ."
        : errorText;
      return;
    }
    if (signup) {
      if (result.data?.session) {
        await refreshCurrentUser(result.data?.user || result.data?.session?.user || null, false);
        if (notice) notice.textContent = "Регистрация прошла успешно. Ваша заявка ожидает проверки владельцем. После проверки доступ к предложениям появится автоматически. Дополнительно писать владельцу не нужно."; 
      } else {
        if (notice) notice.textContent = "Регистрация создана. Проверьте почту и подтвердите адрес по ссылке из письма. После подтверждения владелец проверит вашу заявку и откроет доступ к предложениям. Дополнительно писать владельцу не нужно."; 
      }
      return;
    }
    closeModal();
    await refreshCurrentUser(result.data?.user || result.data?.session?.user || null, false);
  });
  document.getElementById("authReset")?.addEventListener("click", async () => {
    const email = String(document.getElementById("authEmail")?.value || "").trim();
    if (!email) {
      if (notice) notice.textContent = "Сначала укажите адрес электронной почты.";
      return;
    }
    const { error } = await supabaseClient.auth.resetPasswordForEmail(email, { redirectTo: authRedirectUrl() });
    if (notice) notice.textContent = error ? error.message : "Ссылка для сброса пароля отправлена на почту.";
  });
}

function pointChangeUndoBlock(change) {
  if (change.undoneAt) return "Это изменение уже отменено.";
  const index = rawPoints.findIndex(point => point.id === change.pointId);
  const current = index >= 0 ? rawPoints[index] : null;
  if (change.type === "add") {
    if (!current) return "Метка уже удалена.";
    return sameValue(current, change.after) ? "" : "Метка позже менялась. Сначала отмените более поздние изменения.";
  }
  if (change.type === "delete") return current ? "Метка с таким ID уже существует." : "";
  if (!current) return "Метка удалена позже. Сначала отмените более позднее удаление.";
  if (change.type === "move") {
    return current.x === change.after?.x && current.y === change.after?.y
      ? ""
      : "Метка позже перемещена. Сначала отмените более позднее перемещение.";
  }
  const fields = Array.isArray(change.fields) ? change.fields : [];
  return fields.every(key => sameValue(current[key], change.after?.[key]))
    ? ""
    : "Изменённые поля позже редактировались. Сначала отмените более позднюю правку.";
}

function applyPointChangeUndo(change) {
  if (pointChangeUndoBlock(change)) return false;
  const pointIndex = rawPoints.findIndex(point => point.id === change.pointId);
  if (change.type === "add") {
    rawPoints.splice(pointIndex, 1);
  } else if (change.type === "delete") {
    const insertAt = Math.max(0, Math.min(Number(change.beforeIndex) || 0, rawPoints.length));
    rawPoints.splice(insertAt, 0, JSON.parse(JSON.stringify(change.before)));
  } else if (change.type === "move") {
    rawPoints[pointIndex].x = change.before.x;
    rawPoints[pointIndex].y = change.before.y;
  } else if (change.type === "edit") {
    const before = change.before || {};
    for (const key of change.fields || []) {
      if (Object.prototype.hasOwnProperty.call(before, key)) rawPoints[pointIndex][key] = before[key];
      else delete rawPoints[pointIndex][key];
    }
  } else return false;

  change.undoneAt = new Date().toISOString();
  change.undoneBy = currentRole === "owner" ? "Владелец" : "Редактор";
  return true;
}

function undoSpecificPointChange(changeId) {
  if (!editorAuthorized) return;
  const change = changeLog.find(entry => entry.id === changeId);
  if (!change) return;
  const blocked = pointChangeUndoBlock(change);
  if (blocked) {
    alert(blocked);
    return;
  }
  if (!confirm(`Ты уверен(а), что хочешь это сделать? Отменить запись «${change.label}»?`)) return;
  if (!applyPointChangeUndo(change)) return;
  markerMoveHistory.length = 0;
  saveLocalState({ recordChanges: false });
  buildCategories(rawPoints);
  applyFiltersAndRender();
  renderChangeJournalPanel();
  const notice = document.getElementById("journalActionNotice");
  if (notice) notice.textContent = "Изменение отменено.";
}

function undoPointChangeBatch(entries) {
  let undone = 0;
  for (const change of entries) {
    if (!change.undoneAt && applyPointChangeUndo(change)) undone++;
  }
  if (undone) {
    markerMoveHistory.length = 0;
    saveLocalState({ recordChanges: false });
    buildCategories(rawPoints);
    applyFiltersAndRender();
  }
  renderChangeJournalPanel();
  return { undone, skipped: entries.length - undone };
}

function getChangeCategories(change) {
  return [...new Set([
    ...(Array.isArray(change.categories) ? change.categories : []),
    change.before?.category,
    change.after?.category
  ].filter(category => typeof category === "string" && category))];
}

function openChangeJournalPanel() {
  if (!editorAuthorized || !$changeJournalPanel) return;
  closeModal();
  $changeJournalPanel.classList.add("journalDrawer--open");
  $changeJournalPanel.setAttribute("aria-hidden", "false");
  $changeJournalTopBtn?.setAttribute("aria-expanded", "true");
  renderChangeJournalPanel();
}

function closeChangeJournalPanel() {
  if (!$changeJournalPanel) return;
  $changeJournalPanel.classList.remove("journalDrawer--open");
  $changeJournalPanel.setAttribute("aria-hidden", "true");
  $changeJournalTopBtn?.setAttribute("aria-expanded", "false");
}

function toggleChangeJournalPanel() {
  if ($changeJournalPanel?.classList.contains("journalDrawer--open")) closeChangeJournalPanel();
  else openChangeJournalPanel();
}

function renderChangeJournalPanel() {
  if (!editorAuthorized || !$changeJournalPanelBody) return;
  const previousCategory = document.getElementById("journalCategorySelect")?.value || "__all__";
  const categorySet = new Set([
    ...categoryOrder,
    ...Object.keys(categoryMeta || {}),
    ...rawPoints.map(point => point.category),
    ...changeLog.flatMap(getChangeCategories)
  ].filter(category => typeof category === "string" && category));
  const categories = [...categorySet].sort((a, b) => {
    const ai = categoryOrder.indexOf(a), bi = categoryOrder.indexOf(b);
    if (ai >= 0 && bi >= 0) return ai - bi;
    if (ai >= 0) return -1;
    if (bi >= 0) return 1;
    return getCategoryTitle(a).localeCompare(getCategoryTitle(b), "ru");
  });
  const selectedCategory = previousCategory === "__all__" || categories.includes(previousCategory) ? previousCategory : "__all__";
  const activeChanges = changeLog.filter(change => !change.undoneAt);
  const visibleEntries = selectedCategory === "__all__"
    ? changeLog
    : changeLog.filter(change => getChangeCategories(change).includes(selectedCategory));
  const categoryChanges = visibleEntries.filter(change => !change.undoneAt);
  const categoryOptions = categories.map(category => `<option value="${esc(category)}" ${category === selectedCategory ? "selected" : ""}>${esc(getCategoryTitle(category))}</option>`).join("");
  const rows = visibleEntries.map(change => {
    const blocked = pointChangeUndoBlock(change);
    const at = new Date(change.at);
    const dateText = !Number.isNaN(at.getTime())
      ? new Intl.DateTimeFormat("ru-RU", { dateStyle: "medium", timeStyle: "short" }).format(at)
      : "дата неизвестна";
    const status = change.undoneAt
      ? `Отменено${change.undoneBy ? ` · ${esc(change.undoneBy)}` : ""}`
      : blocked ? esc(blocked) : "Можно отменить";
    const undoButton = change.undoneAt
      ? ""
      : `<button class="btn btn--ghost" type="button" data-undo-change="${esc(change.id)}" ${blocked ? "disabled" : ""}>Отменить это</button>`;
    const showPointButton = change.type === "move" && rawPoints.some(point => point.id === change.pointId)
      ? `<button class="btn btn--ghost" type="button" data-show-change-point="${esc(change.id)}">Показать на карте</button>`
      : "";
    return `<article class="changeEntry ${change.undoneAt ? "changeEntry--undone" : ""}">
      <div class="changeEntry__main"><strong>${esc(change.label)}</strong><span>${esc(change.details || "")}</span><small>${esc(change.actor || "Редактор")} · ${esc(dateText)}</small><small class="changeEntry__status">${status}</small></div>
      <div class="changeEntry__action">${showPointButton}${undoButton}</div>
    </article>`;
  }).join("");
  $changeJournalPanelBody.innerHTML = `
    <div class="journalBulkActions">
      <button id="journalUndoAllBtn" class="btn danger" type="button" ${activeChanges.length ? "" : "disabled"}>Отменить все активные (${activeChanges.length})</button>
      <label class="journalBulkActions__label" for="journalCategorySelect">Категория для отмены</label>
      <select id="journalCategorySelect" class="journalCategorySelect">
        <option value="__all__" ${selectedCategory === "__all__" ? "selected" : ""}>Все категории · ${activeChanges.length} активных</option>
        ${categoryOptions}
      </select>
      <button id="journalUndoCategoryBtn" class="btn btn--ghost" type="button" ${selectedCategory === "__all__" || !categoryChanges.length ? "disabled" : ""}>Отменить по категории (${categoryChanges.length})</button>
      <div class="journalBulkActions__hint">Действия ограничены последними 100 записями журнала. После отмены записи останутся в истории с пометкой.</div>
    </div>
    <div id="journalActionNotice" class="journalActionNotice" role="status" aria-live="polite"></div>
    <div class="journalEntries">${rows || `<div class="journalEntries__empty">В этой категории изменений нет.</div>`}</div>
  `;

  document.getElementById("journalCategorySelect")?.addEventListener("change", renderChangeJournalPanel);
  document.getElementById("journalUndoAllBtn")?.addEventListener("click", () => {
    const entries = changeLog.filter(change => !change.undoneAt);
    if (!entries.length) return;
    if (!confirm(`Ты уверен(а), что хочешь это сделать? Будут отменены все ${entries.length} активных записей журнала.`)) return;
    const result = undoPointChangeBatch(entries);
    const notice = document.getElementById("journalActionNotice");
    if (notice) notice.textContent = `Отменено: ${result.undone}. Пропущено: ${result.skipped}.`;
  });
  document.getElementById("journalUndoCategoryBtn")?.addEventListener("click", () => {
    const category = document.getElementById("journalCategorySelect")?.value || "__all__";
    if (category === "__all__") return;
    const entries = changeLog.filter(change => !change.undoneAt && getChangeCategories(change).includes(category));
    if (!entries.length) return;
    if (!confirm(`Ты уверен(а), что хочешь это сделать? Будут отменены ${entries.length} активных записей категории «${getCategoryTitle(category)}».`)) return;
    const result = undoPointChangeBatch(entries);
    const notice = document.getElementById("journalActionNotice");
    if (notice) notice.textContent = `Отменено: ${result.undone}. Пропущено: ${result.skipped}.`;
  });
  $changeJournalPanelBody.querySelectorAll("button[data-show-change-point]").forEach(button => {
    button.addEventListener("click", () => {
      const change = changeLog.find(entry => entry.id === button.getAttribute("data-show-change-point"));
      if (!change || change.type !== "move") return;
      const point = rawPoints.find(item => item.id === change.pointId);
      if (!point) return;
      map.setView([point.y, point.x], Math.max(map.getZoom(), 0), { animate: true });
      openPointPopup([point.y, point.x], point);
    });
  });
  $changeJournalPanelBody.querySelectorAll("button[data-undo-change]").forEach(button => {
    button.addEventListener("click", () => {
      const id = button.getAttribute("data-undo-change") || "";
      const change = changeLog.find(entry => entry.id === id);
      if (!change) return;
      undoSpecificPointChange(id);
    });
  });
}

function proposalKindTitle(kind) {
  return kind === "add" ? "Новая метка" : kind === "edit" ? "Изменение метки" : kind === "loot" ? "Новый ресурс метки" : kind === "category_loot" ? "Добыча категории" : "Жалоба на метку";
}

function proposalStatusTitle(status, kind) {
  if (status === "approved") return kind === "report" ? "Рассмотрена" : "Принято";
  if (status === "rejected") return "Отклонено";
  return "Ожидает решения";
}

function proposalStatusClass(status) {
  return status === "approved" ? "proposalStatus--approved" : status === "rejected" ? "proposalStatus--rejected" : "";
}

function proposalDateLabel(value) {
  const date = value ? new Date(value) : null;
  return date && !Number.isNaN(date.getTime())
    ? new Intl.DateTimeFormat("ru-RU", { dateStyle: "medium", timeStyle: "short" }).format(date)
    : "дата неизвестна";
}

function proposalCategoryOptions(selected = "") {
  const categories = [...new Set([
    ...categoryOrder,
    ...rawPoints.map(point => point.category),
    ...Object.keys(categoryMeta)
  ])].filter(category => category && category !== "other");
  return categories.map(category => `<option value="${esc(category)}" ${category === selected ? "selected" : ""}>${esc(getCategoryTitle(category))}</option>`).join("");
}

function cancelProposalMoveMode() {
  const draft = proposalMoveDraft;
  clearProposalMoveMode();
  if (draft) {
    openProposalForm(draft.kind, {
      point: draft.point,
      coordinates: draft.coordinates,
      category: draft.category,
      draft,
      markerType: draft.markerType || null
    });
  }
}

function clearProposalMoveMode() {
  proposalMoveDraft = null;
  if (proposalMoveMarker) {
    map.removeLayer(proposalMoveMarker);
    proposalMoveMarker = null;
  }
  if ($proposalMoveMode) $proposalMoveMode.hidden = true;
  if ($proposalMoveModeName) $proposalMoveModeName.textContent = "";
  if (map?.getContainer()) map.getContainer().style.cursor = "";
}

function startProposalMoveMode(draft) {
  clearProposalMoveMode();
  proposalMoveDraft = draft;
  if ($proposalMoveModeName) $proposalMoveModeName.textContent = draft.point?.name || draft.name || draft.markerType?.name || getCategoryTitle(draft.category);
  if ($proposalMoveMode) $proposalMoveMode.hidden = false;
  const iconPath = draft.markerType?.icon || categoryMeta?.[draft.category]?.icon;
  const icon = iconPath ? getLeafletIcon(iconPath) : getDotDivIcon(hashColor(draft.category || "building"));
  proposalMoveMarker = L.marker([draft.coordinates.y, draft.coordinates.x], {
    icon,
    draggable: true,
    keyboard: false,
    zIndexOffset: 2000
  }).addTo(map);
  proposalMoveMarker.getElement()?.classList.add("proposalMoveGhost");
  map.getContainer().style.cursor = "grab";
  proposalMoveMarker.on("dragend", () => {
    if (!proposalMoveDraft || !proposalMoveMarker) return;
    const activeDraft = proposalMoveDraft;
    const position = proposalMoveMarker.getLatLng();
    const coordinates = {
      x: Number(Math.max(0, Math.min(3734, position.lng)).toFixed(2)),
      y: Number(Math.max(0, Math.min(5600, position.lat)).toFixed(2))
    };
    // Keep the map in move mode after dropping the marker. The user explicitly
    // returns to the proposal form with the "Назад к предложению" button.
    proposalMoveDraft = { ...activeDraft, coordinates, locationChanged: true };
    if ($proposalMoveModeName) {
      $proposalMoveModeName.textContent = activeDraft.point?.name || activeDraft.name || activeDraft.markerType?.name || getCategoryTitle(activeDraft.category);
    }
  });
}

function openProposalForm(kind, { point = null, coordinates = null, category = "", draft = null, markerType = null } = {}) {
  if (!currentUser || !mapApproved || editorAuthorized) return;
  if (!currentProfile?.nickname) { openNicknameModal(true); return; }
  if (!["add", "edit", "report"].includes(kind)) return;
  if ((kind === "edit" || kind === "report") && !point) return;

  const title = kind === "add" ? "Предложить новую метку" : kind === "edit" ? "Предложить изменение" : "Пожаловаться на метку";
  const isPointProposal = kind === "add" || kind === "edit";
  const defaultCategory = draft?.category || category || point?.category || categoryOrder[0] || "building";
  const proposedCoordinates = kind === "edit"
    ? (draft?.coordinates || coordinates || { x: point.x, y: point.y })
    : (kind === "add" ? (draft?.coordinates || coordinates) : coordinates);
  const currentImage = point?.descriptionImage ? (assetCache.get(point.descriptionImage) || point.descriptionImage) : "";
  openModal(title, `
    <div class="proposalFormHint">Ваше предложение увидит владелец карты. Оно не появится на общей карте, пока владелец его не одобрит.</div>
    ${kind === "edit" && currentImage ? `<div class="helpText">Текущая картинка описания останется, если вы не приложите новую.</div><img class="imagePreview" src="${esc(currentImage)}" alt="Текущая картинка метки">` : ""}
    ${isPointProposal ? `
      <div class="formRow"><label for="proposalName">Название</label><input class="field" id="proposalName" maxlength="160" value="${esc(draft?.name ?? (kind === "edit" ? point.name : (markerType?.name || getCategoryTitle(defaultCategory))))}" placeholder="Например: Улей" required></div>
      <div class="formRow"><label for="proposalCategory">Категория</label><select class="field" id="proposalCategory">${proposalCategoryOptions(defaultCategory)}</select></div>
      ${isPointProposal ? `<div class="proposalMoveRow"><div><b>Положение метки</b><span id="proposalPositionLabel">${draft?.locationChanged ? "Новое место выбрано на карте" : (kind === "add" ? "Место выбрано при добавлении" : "Останется на текущем месте")}</span></div><button id="proposalMoveBtn" class="btn btn--ghost" type="button">ПЕРЕМЕСТИТЬ</button></div>` : ""}
      ${kind === "edit" ? `<div class="formRow"><label for="proposalLootList">Что добывается?</label><div class="lootScopeSwitch"><label class="lootScopeSwitch__control" for="proposalLootScope"><input id="proposalLootScope" type="checkbox" ${draft?.lootScope !== "category" ? "checked" : ""}><span class="lootScopeSwitch__track" aria-hidden="true"><span class="lootScopeSwitch__thumb"></span></span><span class="lootScopeSwitch__text"><b>Только эта метка</b><small>Не менять добычу у остальных меток категории</small></span></label><div class="lootScopeSwitch__hint" id="proposalLootScopeHint">Изменится список добычи только у выбранной метки.</div></div><div id="proposalLootEditor"><div class="lootChipList" id="proposalLootList"></div><div class="lootPickerControl"><div class="lootPickerEntry"><input class="field" id="proposalLootInput" maxlength="100" role="combobox" autocomplete="off" aria-autocomplete="list" aria-haspopup="listbox" aria-expanded="false" aria-controls="proposalLootSuggestions" placeholder="Начните вводить название ресурса или предмета" /><div class="lootEntrySuggestions" id="proposalLootSuggestions" role="listbox" aria-label="Ранее добавленные ресурсы и предметы" hidden></div></div><button class="btn lootAddButton" type="button" id="proposalLootAddBtn">+</button></div></div><div class="helpText">Владелец проверит и одобрит весь список.</div></div>` : ""}
    ` : ""}
    <div class="formRow"><label for="proposalDescription">${kind === "report" ? "Что не так с меткой?" : "Описание"}</label><textarea class="field" id="proposalDescription" maxlength="6000" placeholder="${kind === "report" ? "Опишите, что нужно проверить или исправить…" : "Добавьте полезные сведения…"}" ${kind === "report" ? "required" : ""}>${esc(draft?.description ?? (kind === "edit" ? getPointDescription(point) : ""))}</textarea></div>
    ${kind !== "loot" ? `<div class="formRow"><label for="proposalImage">${kind === "report" ? "Скриншот к жалобе" : "Картинка к описанию"}</label><input class="field" id="proposalImage" type="file" accept="image/png,image/jpeg,image/webp,image/gif,image/avif"><div class="fileHelp" id="proposalImageHelp">Необязательно. До 6 МБ. Картинку увидит владелец при рассмотрении.</div><img id="proposalImagePreview" class="proposalAttachmentPreview" alt="Предпросмотр вложения" hidden></div>` : ""}
    <div id="proposalFormNotice" class="proposalNotice" role="status" aria-live="polite"></div>
    <div class="formActions"><button class="btn" type="button" id="proposalSubmitBtn">Отправить владельцу</button><button class="btn btn--ghost" type="button" data-close>Отмена</button></div>
  `);

  let proposalLootPicker = null;
  const getLootScope = () => document.getElementById("proposalLootScope")?.checked ? "point" : "category";
  const mountProposalLootPicker = items => {
    const editor = document.getElementById("proposalLootEditor");
    if (!editor) return null;
    editor.innerHTML = `<div class="lootChipList" id="proposalLootList"></div><div class="lootPickerControl"><div class="lootPickerEntry"><input class="field" id="proposalLootInput" maxlength="100" role="combobox" autocomplete="off" aria-autocomplete="list" aria-haspopup="listbox" aria-expanded="false" aria-controls="proposalLootSuggestions" placeholder="Начните вводить название ресурса или предмета" /><div class="lootEntrySuggestions" id="proposalLootSuggestions" role="listbox" aria-label="Ранее добавленные ресурсы и предметы" hidden></div></div><button class="btn lootAddButton" type="button" id="proposalLootAddBtn">+</button></div>`;
    return mountLootPicker({ listId: "proposalLootList", inputId: "proposalLootInput", suggestionsId: "proposalLootSuggestions", addButtonId: "proposalLootAddBtn", initialItems: items });
  };
  if (kind === "edit") {
    proposalLootPicker = mountProposalLootPicker(draft?.loot ?? (getLootScope() === "point" ? point?.loot : categoryMeta?.[defaultCategory]?.loot));
    document.getElementById("proposalLootScope")?.addEventListener("change", () => {
      const pointScope = getLootScope() === "point";
      const category = String(document.getElementById("proposalCategory")?.value || defaultCategory);
      proposalLootPicker = mountProposalLootPicker(pointScope ? (point?.loot || []) : (categoryMeta?.[category]?.loot || []));
      const hint = document.getElementById("proposalLootScopeHint");
      if (hint) hint.textContent = pointScope ? "Изменится список добычи только у выбранной метки." : "Список станет общим для всех меток выбранной категории.";
    });
    document.getElementById("proposalCategory")?.addEventListener("change", () => {
      if (getLootScope() === "category") proposalLootPicker = mountProposalLootPicker(categoryMeta?.[String(document.getElementById("proposalCategory")?.value || defaultCategory)]?.loot || []);
    });
  }
  let attachedFile = draft?.attachedFile || null;
  let previewUrl = "";
  const fileInput = document.getElementById("proposalImage");
  const preview = document.getElementById("proposalImagePreview");
  if (attachedFile && preview) {
    previewUrl = URL.createObjectURL(attachedFile);
    preview.src = previewUrl;
    preview.hidden = false;
    const help = document.getElementById("proposalImageHelp");
    if (help) help.textContent = `${attachedFile.name} · ${(attachedFile.size / 1024 / 1024).toFixed(1)} МБ`;
  }
  fileInput?.addEventListener("change", () => {
    attachedFile = fileInput.files?.[0] || null;
    const help = document.getElementById("proposalImageHelp");
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = "";
    if (!attachedFile) {
      preview.hidden = true;
      preview.removeAttribute("src");
      if (help) help.textContent = "Необязательно. До 6 МБ. Картинку увидит владелец при рассмотрении.";
      return;
    }
    const allowed = new Set(["image/png", "image/jpeg", "image/webp", "image/gif", "image/avif"]);
    if (!allowed.has(attachedFile.type) || attachedFile.size > 6 * 1024 * 1024) {
      attachedFile = null;
      fileInput.value = "";
      if (help) help.textContent = "Выберите PNG, JPG, WEBP, GIF или AVIF размером не больше 6 МБ.";
      preview.hidden = true;
      return;
    }
    previewUrl = URL.createObjectURL(attachedFile);
    preview.src = previewUrl;
    preview.hidden = false;
    if (help) help.textContent = `${attachedFile.name} · ${(attachedFile.size / 1024 / 1024).toFixed(1)} МБ`;
  });

  document.getElementById("proposalMoveBtn")?.addEventListener("click", () => {
    const moveDraft = {
      kind,
      point,
      coordinates: proposedCoordinates,
      locationChanged: !!draft?.locationChanged,
      name: String(document.getElementById("proposalName")?.value || "").trim(),
      category: String(document.getElementById("proposalCategory")?.value || defaultCategory).trim(),
      description: String(document.getElementById("proposalDescription")?.value || "").trim(),
      loot: proposalLootPicker?.getItems() || [],
      lootScope: getLootScope(),
      attachedFile,
      markerType
    };
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    closeModal();
    proposalMoveDraft = moveDraft;
    startProposalMoveMode(moveDraft);
  });

  document.getElementById("proposalSubmitBtn")?.addEventListener("click", async event => {
    const button = event.currentTarget;
    const notice = document.getElementById("proposalFormNotice");
    const setNotice = (message, failed = false) => {
      if (!notice) return;
      notice.textContent = message;
      notice.classList.toggle("proposalNotice--error", failed);
    };
    if (!currentUser || !mapApproved || editorAuthorized) return setNotice("Сейчас этот аккаунт не может отправлять предложения.", true);
    // Re-read the profile before any attachment upload or proposal insert. This
    // prevents stale client state from allowing a submission without a saved nickname.
    await refreshCurrentProfile(false);
    if (profileLoadFailed) return setNotice("Не удалось проверить ваш никнейм. Проверьте подключение и попробуйте ещё раз.", true);
    if (!currentProfile?.nickname) { openNicknameModal(true); return; }
    const description = String(document.getElementById("proposalDescription")?.value || "").trim();
    const name = isPointProposal ? String(document.getElementById("proposalName")?.value || "").trim() : "";
    const selectedCategory = isPointProposal ? String(document.getElementById("proposalCategory")?.value || "").trim() : null;
    const lootScope = kind === "edit" ? getLootScope() : "point";
    const proposedX = kind === "add" || kind === "edit" ? Number(proposedCoordinates?.x) : null;
    const proposedY = kind === "add" || kind === "edit" ? Number(proposedCoordinates?.y) : null;
    if (kind === "report" && !description) return setNotice("Опишите, что нужно проверить.", true);
    if (isPointProposal && !name) return setNotice("Укажите название метки.", true);
    if (isPointProposal && !selectedCategory) return setNotice("Выберите категорию.", true);
    if ((kind === "add" || kind === "edit") && (!Number.isFinite(proposedX) || proposedX < 0 || proposedX > 3734 || !Number.isFinite(proposedY) || proposedY < 0 || proposedY > 5600)) return setNotice("Положение должно оставаться внутри карты.", true);

    button.disabled = true;
    setNotice("Отправляю предложение…");
    const proposalId = crypto.randomUUID();
    let attachmentPath = null;
    try {
      if (attachedFile) {
        const extension = ({ "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/gif": "gif", "image/avif": "avif" })[attachedFile.type];
        attachmentPath = `${currentUser.id}/${proposalId}.${extension}`;
        const { error: uploadError } = await supabaseClient.storage.from(PROPOSAL_BUCKET).upload(attachmentPath, attachedFile, {
          upsert: false,
          contentType: attachedFile.type
        });
        if (uploadError) throw uploadError;
      }
      const proposalKind = kind === "edit" && lootScope === "category" ? "category_loot" : kind;
      const { error } = await supabaseClient.from("map_proposals").insert({
        id: proposalId,
        user_id: currentUser.id,
        kind: proposalKind,
        point_id: proposalKind === "category_loot" ? null : (point ? String(point.id) : null),
        x: proposalKind === "category_loot" ? null : proposedX,
        y: proposalKind === "category_loot" ? null : proposedY,
        category: selectedCategory,
        name: proposalKind === "category_loot" ? null : (name || null),
        description,
        loot_items: kind === "edit" ? (proposalLootPicker?.getItems() || []) : (kind === "add" && markerType ? markerType.loot : null),
        marker_icon: kind === "add" && markerType ? (markerType.icon || null) : null,
        attachment_path: attachmentPath
      });
      if (error) {
        if (attachmentPath) await supabaseClient.storage.from(PROPOSAL_BUCKET).remove([attachmentPath]);
        throw error;
      }
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      closeModal();
      openModal("Предложение отправлено", `<div class="proposalEmpty">Спасибо! Владелец рассмотрит предложение. Изменение появится на карте только после одобрения.</div><div class="formActions"><button class="btn" type="button" id="proposalDoneBtn">Готово</button></div>`);
      document.getElementById("proposalDoneBtn")?.addEventListener("click", closeModal);
      void refreshPendingProposalCount();
    } catch (error) {
      console.error("Не удалось отправить предложение:", error);
      setNotice(`Не удалось отправить предложение: ${error.message || "проверьте подключение"}`, true);
      button.disabled = false;
    }
  });
}

function proposalMapPixelY(y) {
  // Leaflet CRS.Simple Y increases upward; raster image rows increase downward.
  return IMG_H - Number(y);
}

function addProposalPreviewMarker(stage, point, center, scale, label, grayscale = false) {
  const marker = document.createElement("span");
  marker.className = `proposalMapPreview__marker${grayscale ? " proposalMapPreview__marker--old" : " proposalMapPreview__marker--new"}`;
  marker.style.left = `${center.x + (Number(point.x) - center.worldX) * scale}px`;
  marker.style.top = `${center.y + (center.worldY - Number(point.y)) * scale}px`;
  marker.title = label;

  const iconPath = point.markerIcon || categoryMeta?.[point.category]?.icon || "";
  const iconUrl = iconPath ? (assetCache.get(iconPath) || iconPath) : "";
  if (iconUrl) {
    const icon = document.createElement("img");
    icon.src = iconUrl;
    icon.alt = "";
    marker.appendChild(icon);
  } else {
    const dot = document.createElement("span");
    dot.className = "proposalMapPreview__dot";
    dot.style.setProperty("--proposal-marker-color", hashColor(point.category || "building"));
    marker.appendChild(dot);
  }
  const caption = document.createElement("small");
  caption.textContent = label;
  marker.appendChild(caption);
  stage.appendChild(marker);
}

function addProposalOverviewMarker(stage, point, label, grayscale = false) {
  const marker = document.createElement("span");
  marker.className = `proposalMapPreview__overviewMarker${grayscale ? " proposalMapPreview__overviewMarker--old" : " proposalMapPreview__overviewMarker--new"}`;
  const x = Math.max(0, Math.min(100, Number(point.x) / IMG_W * 100));
  const y = Math.max(0, Math.min(100, proposalMapPixelY(point.y) / IMG_H * 100));
  marker.style.left = `${x}%`;
  marker.style.top = `${y}%`;
  marker.title = `${label}: X=${Number(point.x).toFixed(1)} Y=${Number(point.y).toFixed(1)}`;
  marker.setAttribute("aria-label", marker.title);
  stage.appendChild(marker);
}

function addProposalOverviewConnector(stage, before, after) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("class", "proposalMapPreview__overviewConnector");
  svg.setAttribute("viewBox", "0 0 100 100");
  svg.setAttribute("preserveAspectRatio", "none");
  const line = document.createElementNS("http://www.w3.org/2000/svg", "line");
  line.setAttribute("x1", String(Number(before.x) / IMG_W * 100));
  line.setAttribute("y1", String(proposalMapPixelY(before.y) / IMG_H * 100));
  line.setAttribute("x2", String(Number(after.x) / IMG_W * 100));
  line.setAttribute("y2", String(proposalMapPixelY(after.y) / IMG_H * 100));
  svg.appendChild(line);
  stage.appendChild(svg);
}

function mountProposalMapPreview(container, proposal, point) {
  const stage = container.querySelector(".proposalMapPreview__stage[data-proposal-preview]");
  const overviewStage = container.querySelector(".proposalMapPreview__overviewStage");
  if (!stage) return;
  const before = proposal.kind === "edit" && point
    ? { x: Number(point.x), y: Number(point.y), category: point.category, markerIcon: point.markerIcon || null }
    : null;
  const after = {
    x: Number(proposal.x),
    y: Number(proposal.y),
    category: proposal.category || point?.category || "building",
    markerIcon: proposal.marker_icon || point?.markerIcon || null
  };
  const imageUrl = assetCache.get("mapBackground") || "map.webp";

  // The overview shows the marker at its real proportional position on the complete map.
  // Keep the zoomed detail next to it so the owner can verify the exact local area too.
  if (overviewStage) {
    const overviewHeight = Math.max(130, overviewStage.clientHeight || stage.clientHeight || 156);
    overviewStage.style.width = `${overviewHeight * IMG_W / IMG_H}px`;
    overviewStage.style.backgroundImage = `url("${String(imageUrl).replaceAll('"', "%22")}")`;
    overviewStage.style.backgroundSize = "100% 100%";
    overviewStage.style.backgroundPosition = "0 0";
    overviewStage.innerHTML = "";
    overviewStage.setAttribute("role", "img");
    overviewStage.setAttribute("aria-label", proposal.kind === "edit"
      ? "Обзор всей карты: серый маркер — текущее место, оранжевый — предлагаемое"
      : "Обзор всей карты с предлагаемой меткой в её реальном положении");
    if (before && (Math.abs(before.x - after.x) > 0.5 || Math.abs(before.y - after.y) > 0.5)) {
      addProposalOverviewConnector(overviewStage, before, after);
    }
    if (before) addProposalOverviewMarker(overviewStage, before, "Было", true);
    addProposalOverviewMarker(overviewStage, after, "Будет", false);
  }

  const width = Math.max(220, stage.clientWidth || 320);
  const height = Math.max(130, stage.clientHeight || 156);
  stage.setAttribute("role", "img");
  stage.setAttribute("aria-label", proposal.kind === "edit" ? "Увеличенный фрагмент: старое и новое положение метки" : "Увеличенный фрагмент с предлагаемой меткой");
  const worldX = before ? (before.x + after.x) / 2 : after.x;
  const worldY = before ? (before.y + after.y) / 2 : after.y;
  const deltaX = before ? Math.abs(before.x - after.x) : 0;
  const deltaY = before ? Math.abs(before.y - after.y) : 0;
  const scale = Math.max(0.015, Math.min(
    0.42,
    (width - 72) / Math.max(deltaX, 520),
    (height - 62) / Math.max(deltaY, 260)
  ));
  stage.style.backgroundImage = `url("${String(imageUrl).replaceAll('"', "%22")}")`;
  stage.style.backgroundSize = `${IMG_W * scale}px ${IMG_H * scale}px`;
  const worldPixelY = proposalMapPixelY(worldY);
  stage.style.backgroundPosition = `${width / 2 - worldX * scale}px ${height / 2 - worldPixelY * scale}px`;

  const center = { x: width / 2, y: height / 2, worldX, worldY };
  if (before && (deltaX > 0.5 || deltaY > 0.5)) {
    const connector = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    connector.setAttribute("class", "proposalMapPreview__connector");
    connector.setAttribute("viewBox", `0 0 ${width} ${height}`);
    connector.setAttribute("preserveAspectRatio", "none");
    const line = document.createElementNS("http://www.w3.org/2000/svg", "line");
    line.setAttribute("x1", String(center.x + (before.x - worldX) * scale));
    line.setAttribute("y1", String(center.y + (worldY - before.y) * scale));
    line.setAttribute("x2", String(center.x + (after.x - worldX) * scale));
    line.setAttribute("y2", String(center.y + (worldY - after.y) * scale));
    connector.appendChild(line);
    stage.appendChild(connector);
  }
  if (before) addProposalPreviewMarker(stage, before, center, scale, "Было", true);
  addProposalPreviewMarker(stage, after, center, scale, "Будет", false);
}
async function renderProposalModal(view) {
  if (!currentUser || !mapApproved) return;
  if (view === "inbox" && currentRole !== "owner") return;
  const ownerView = view === "inbox";
  openModal(ownerView ? "Предложения игроков" : "Мои предложения", `<div class="proposalEmpty">Загружаю предложения…</div>`);
  activeProposalView = view;
  const generation = proposalRenderGeneration;
  const { data, error } = await supabaseClient.rpc("list_map_proposals", { p_pending_only: false });
  if (generation !== proposalRenderGeneration) return;
  if (error) {
    $modalBody.innerHTML = `<div class="helpText">Не удалось загрузить предложения.</div><div class="helpText hint--error">${esc(error.message)}. Выполните SQL-обновление из <code>supabase/migrations/20261218_map_proposals.sql</code>.</div>`;
    return;
  }
  const proposals = Array.isArray(data) ? data : [];
  const signedUrls = new Map();
  await Promise.all(proposals.filter(proposal => proposal.attachment_path).map(async proposal => {
    const { data: signed, error: signedError } = await supabaseClient.storage.from(PROPOSAL_BUCKET).createSignedUrl(proposal.attachment_path, 600);
    if (!signedError && signed?.signedUrl) signedUrls.set(proposal.id, signed.signedUrl);
  }));
  if (generation !== proposalRenderGeneration) return;

  const cards = proposals.map(proposal => {
    const point = proposal.point_id ? rawPoints.find(item => String(item.id) === String(proposal.point_id)) : null;
    const categoryTitle = proposal.category ? getCategoryTitle(proposal.category) : "";
    const status = proposal.status || "pending";
    const isPending = status === "pending";
    let detail = "";
    if (proposal.kind === "category_loot") {
      const proposedLoot = parseLootItems(proposal.loot_items || []);
      const currentLoot = parseLootItems(categoryMeta?.[proposal.category]?.loot || []);
      detail = `<div><strong>Категория:</strong> ${esc(categoryTitle)}</div><div class="proposalDiff"><div class="proposalDiff__current">Общая добыча сейчас: ${esc(currentLoot.join(", ") || "список пуст")}</div><div class="proposalDiff__new">Предлагаемая общая добыча: ${esc(proposedLoot.join(", ") || "список пуст")}</div></div>`;
    } else if (proposal.kind === "loot") {
      detail = `<div><strong>Метка:</strong> ${esc(point ? (point.name || getCategoryTitle(point.category)) : "Точка больше не найдена")}</div><div><strong>Предлагаемый ресурс:</strong> ${esc(proposal.name || "")}</div>${proposal.description ? `<div><strong>Комментарий:</strong> ${esc(proposal.description)}</div>` : ""}`;
    } else if (proposal.kind === "add") {
      detail = `<div><strong>Новая метка:</strong> ${esc(proposal.name || categoryTitle || "Без названия")} · ${esc(categoryTitle)}</div>`;
    } else if (proposal.kind === "edit") {
      const currentLabel = point ? `${point.name || getCategoryTitle(point.category)} · ${getCategoryTitle(point.category)}` : "Точка больше не найдена";
      const currentLoot = getPointLoot(point);
      const proposedLoot = Array.isArray(proposal.loot_items) ? parseLootItems(proposal.loot_items) : null;
      const lootDiff = proposedLoot
        ? `<div class="proposalDiff"><div class="proposalDiff__current">Добыча сейчас: ${esc(currentLoot.join(", ") || "список пуст")}</div><div class="proposalDiff__new">Предлагаемая добыча: ${esc(proposedLoot.join(", ") || "список пуст")}</div></div>`
        : `<div class="helpText">Список добычи не меняется.</div>`;
      detail = `<div><strong>Метка:</strong> ${esc(currentLabel)}</div><div class="proposalDiff"><div class="proposalDiff__current">Сейчас: ${esc(getPointDescription(point) || "описание пустое")}</div><div class="proposalDiff__new">Предлагается: ${esc(proposal.name || "Без названия")} · ${esc(categoryTitle)} — ${esc(proposal.description || "описание без изменений")}</div></div>${lootDiff}`;
    } else {
      detail = `<div><strong>Метка:</strong> ${esc(point ? (point.name || getCategoryTitle(point.category)) : "Точка больше не найдена")}</div><div><strong>Описание проблемы:</strong><br>${esc(proposal.description || "").replace(/\r?\n/g, "<br>")}</div>`;
    }
    const preview = ownerView && (proposal.kind === "add" || proposal.kind === "edit")
      ? `<div class="proposalMapPreview"><div class="proposalMapPreview__row"><div class="proposalMapPreview__overviewWrap"><div class="proposalMapPreview__overviewLabel">ВСЯ КАРТА</div><div class="proposalMapPreview__overviewStage"></div></div><div class="proposalMapPreview__stage" data-proposal-preview="${esc(proposal.id)}"></div></div><div class="proposalMapPreview__legend">${proposal.kind === "edit" ? `<span><i class="proposalMapPreview__legendDot proposalMapPreview__legendDot--old"></i> Было</span>` : ""}<span><i class="proposalMapPreview__legendDot proposalMapPreview__legendDot--new"></i> Будет</span></div></div>`
      : "";
    const attachment = signedUrls.get(proposal.id);
    const imageHtml = attachment ? `<img class="proposalCard__image popupDescriptionImage" src="${esc(attachment)}" alt="Вложение к предложению">` : "";
    const actions = ownerView && isPending ? `<div class="proposalCard__actions">
      ${proposal.kind === "report"
        ? `<button class="btn" type="button" data-proposal-review="approved" data-proposal-id="${esc(proposal.id)}">Отметить рассмотренной</button>`
        : `<button class="btn" type="button" data-proposal-review="approved" data-proposal-id="${esc(proposal.id)}" ${(proposal.kind === "edit" || proposal.kind === "loot") && !point ? "disabled" : ""}>${proposal.kind === "loot" ? "Добавить ресурс" : proposal.kind === "category_loot" ? "Принять для категории" : "Принять и внести"}</button>`}
      <button class="btn btn--ghost danger" type="button" data-proposal-review="rejected" data-proposal-id="${esc(proposal.id)}">Отклонить</button>
    </div>` : !ownerView && isPending ? `<div class="proposalCard__actions"><button class="btn btn--ghost danger" type="button" data-proposal-cancel="${esc(proposal.id)}">Отменить предложение</button></div>` : "";
    return `<article class="proposalCard">
      <div class="proposalCard__head"><div><div class="proposalCard__title">${esc(proposalKindTitle(proposal.kind))}</div><div class="proposalCard__meta">${ownerView ? `${esc(proposal.user_email || "Аккаунт")} · ` : ""}${esc(proposalDateLabel(proposal.created_at))}</div></div><span class="proposalStatus ${proposalStatusClass(status)}">${esc(proposalStatusTitle(status, proposal.kind))}</span></div>
      <div class="proposalCard__body">${detail}${preview}${proposal.kind !== "report" && proposal.description ? `<div><strong>Описание:</strong><br>${esc(proposal.description).replace(/\r?\n/g, "<br>")}</div>` : ""}${proposal.review_note ? `<div><strong>Комментарий владельца:</strong><br>${esc(proposal.review_note).replace(/\r?\n/g, "<br>")}</div>` : ""}${imageHtml}</div>${actions}
    </article>`;
  }).join("");
  openModal(ownerView ? "Предложения игроков" : "Мои предложения", `
    <div class="helpText">${ownerView ? `Всего заявок: ${proposals.length}. Принятие новой или изменённой метки внесёт её в общую карту; жалоба только отмечается как рассмотренная.` : `Отправлено предложений: ${proposals.length}. Их статус обновляется, когда владелец принимает решение.`}</div>
    <div class="proposalList" style="margin-top:12px">${cards || `<div class="proposalEmpty">${ownerView ? "Предложений пока нет." : "Вы ещё не отправляли предложений."}</div>`}</div>
    <div class="formActions"><button class="btn btn--ghost" type="button" id="proposalRefreshBtn">Обновить</button><button class="btn btn--ghost" type="button" data-close>Готово</button></div>
  `);
  activeProposalView = view;
  if (ownerView) {
    $modalBody?.querySelectorAll(".proposalMapPreview__stage[data-proposal-preview]").forEach(stage => {
      const proposal = proposals.find(item => String(item.id) === stage.getAttribute("data-proposal-preview"));
      if (!proposal) return;
      const point = proposal.point_id ? rawPoints.find(item => String(item.id) === String(proposal.point_id)) : null;
      mountProposalMapPreview(stage.parentElement, proposal, point);
    });
  }
  document.getElementById("proposalRefreshBtn")?.addEventListener("click", () => { void renderProposalModal(view); });
  $modalBody?.querySelectorAll("button[data-proposal-cancel]").forEach(button => button.addEventListener("click", async () => {
    const proposal = proposals.find(item => String(item.id) === button.getAttribute("data-proposal-cancel"));
    if (!proposal || proposal.user_id !== currentUser?.id || proposal.status !== "pending") return;
    if (!confirm("Отменить это предложение? После отмены вы сможете создать новое.")) return;
    button.disabled = true;
    if (proposal.attachment_path) {
      const { error: fileError } = await supabaseClient.storage.from(PROPOSAL_BUCKET).remove([proposal.attachment_path]);
      if (fileError) { alert("Не удалось удалить вложение: " + fileError.message); button.disabled = false; return; }
    }
    const { error: deleteError } = await supabaseClient.from("map_proposals").delete().eq("id", proposal.id).eq("user_id", currentUser.id).eq("status", "pending");
    if (deleteError) { alert("Не удалось отменить предложение: " + deleteError.message); button.disabled = false; return; }
    await refreshPendingProposalCount();
    await renderProposalModal("mine");
  }));
  $modalBody?.querySelectorAll("button[data-proposal-review]").forEach(button => {
    button.addEventListener("click", () => {
      const proposal = proposals.find(item => String(item.id) === button.getAttribute("data-proposal-id"));
      const status = button.getAttribute("data-proposal-review");
      if (proposal && (status === "approved" || status === "rejected")) void reviewMapProposal(proposal, status, button);
    });
  });
}

async function publishProposalImage(proposal) {
  if (!proposal.attachment_path) return null;
  const { data, error } = await supabaseClient.storage.from(PROPOSAL_BUCKET).download(proposal.attachment_path);
  if (error) throw error;
  if (!data?.type?.startsWith("image/")) throw new Error("Вложение не является изображением");
  const key = `custom-description:${crypto.randomUUID()}`;
  const path = cloudAssetPath(key);
  const { error: uploadError } = await supabaseClient.storage.from(ASSET_BUCKET).upload(path, data, {
    upsert: false,
    contentType: data.type
  });
  if (uploadError) throw uploadError;
  const { data: publicData } = supabaseClient.storage.from(ASSET_BUCKET).getPublicUrl(path);
  assetCache.set(key, publicData.publicUrl);
  return key;
}

async function reviewMapProposal(proposal, status, button) {
  if (currentRole !== "owner" || !editorAuthorized) return;
  const approving = status === "approved";
  const actionText = proposal.kind === "report" ? "отметить жалобу как рассмотренную" : proposal.kind === "loot" ? "добавить ресурс в список метки" : "принять предложение и внести изменение в общую карту";
  if (!confirm(approving ? `Вы уверены, что хотите ${actionText}?` : "Вы уверены, что хотите отклонить это предложение?")) return;
  const reviewNote = approving ? null : prompt("Комментарий автору (необязательно):");
  if (!approving && reviewNote === null) return;
  if (button) button.disabled = true;
  let previousPoints = null;
  let previousLog = null;
  let previousCategoryOrder = null;
  let previousEnabledCategories = null;
  try {
    let payload = null;
    if (approving && proposal.kind === "category_loot") {
      payload = { category: proposal.category, loot_items: parseLootItems(proposal.loot_items || []) };
    } else if (approving && proposal.kind !== "report") {
      if (!cloudReady || !Array.isArray(rawPoints)) throw new Error("Общая карта ещё не загружена. Обновите страницу и попробуйте снова.");
      if ((proposal.kind === "edit" || proposal.kind === "loot") && !rawPoints.some(item => String(item.id) === String(proposal.point_id))) {
        throw new Error("Этой метки больше нет на карте; предложение нельзя применить.");
      }
      previousPoints = JSON.parse(JSON.stringify(rawPoints));
      previousCategoryOrder = [...categoryOrder];
      previousEnabledCategories = [...enabledCategories];
      recordPointChanges();
      previousLog = JSON.parse(JSON.stringify(changeLog));
      const previousNewestChangeId = changeLog[0]?.id || "";
      const before = snapshotPointList();
      const descriptionImage = proposal.attachment_path ? await publishProposalImage(proposal) : null;
      let acceptedPoint;
      if (proposal.kind === "add") {
        acceptedPoint = {
          id: crypto.randomUUID(),
          name: proposal.name || getCategoryTitle(proposal.category),
          desc: proposal.description || "",
          category: proposal.category || "building",
          descriptionImage,
          markerIcon: proposal.marker_icon || null,
          loot: parseLootItems(proposal.loot_items || []),
          x: Number(proposal.x),
          y: Number(proposal.y)
        };
        rawPoints.push(acceptedPoint);
        enabledCategories.add(acceptedPoint.category);
        if (!categoryOrder.includes(acceptedPoint.category)) categoryOrder.push(acceptedPoint.category);
      } else if (proposal.kind === "loot") {
        acceptedPoint = rawPoints.find(item => String(item.id) === String(proposal.point_id));
        if (getPointLoot(acceptedPoint).some(item => lootKey(item) === lootKey(proposal.name))) {
          throw new Error("Этот ресурс уже указан у метки или в общей категории.");
        }
        acceptedPoint.loot = parseLootItems([...parseLootItems(acceptedPoint.loot), proposal.name]);
      } else {
        acceptedPoint = rawPoints.find(item => String(item.id) === String(proposal.point_id));
        acceptedPoint.name = proposal.name || acceptedPoint.name;
        acceptedPoint.category = proposal.category || acceptedPoint.category;
        acceptedPoint.desc = proposal.description || "";
        if (Array.isArray(proposal.loot_items)) acceptedPoint.loot = parseLootItems(proposal.loot_items);
        acceptedPoint.x = Number(proposal.x);
        acceptedPoint.y = Number(proposal.y);
        if (descriptionImage) acceptedPoint.descriptionImage = descriptionImage;
        enabledCategories.add(acceptedPoint.category);
        if (!categoryOrder.includes(acceptedPoint.category)) categoryOrder.push(acceptedPoint.category);
      }
      pointJournalSnapshot = before;
      recordPointChanges();
      if (!changeLog[0] || changeLog[0].id === previousNewestChangeId) {
        throw new Error("В предложении нет изменений относительно текущей метки.");
      }
      if (changeLog[0]) {
        changeLog[0].actor = `По предложению ${proposal.user_email || "игрока"}`;
        changeLog[0].details = `${changeLog[0].details} · предложение игрока`;
      }
      payload = { point: JSON.parse(JSON.stringify(acceptedPoint)), change: JSON.parse(JSON.stringify(changeLog[0])) };
    }
    const { error } = await supabaseClient.rpc("review_map_proposal", {
      p_proposal_id: proposal.id,
      p_status: status,
      p_map_payload: payload,
      p_review_note: reviewNote?.trim() || null
    });
    if (error) throw error;
    if (payload) {
      await loadApprovedMapState();
      setSyncStatus("Предложение принято, общая карта сохранена");
    }
    await refreshPendingProposalCount();
    await renderProposalModal("inbox");
  } catch (error) {
    if (previousPoints) {
      rawPoints = preparePoints(previousPoints);
      changeLog = previousLog || [];
      if (previousCategoryOrder) categoryOrder = previousCategoryOrder;
      enabledCategories.clear();
      for (const category of previousEnabledCategories || []) enabledCategories.add(category);
      capturePointJournalBaseline();
      buildCategories(rawPoints);
      applyFiltersAndRender();
    }
    console.error("Не удалось обработать предложение:", error);
    alert(`Не удалось обработать предложение: ${error.message || "проверьте подключение"}`);
    if (button?.isConnected) button.disabled = false;
  }
}

function getLootInventoryEntries() {
  const usage = getLootUsageIndex();
  const names = new Map();
  for (const value of [...lootCatalog, ...usage.values()]) {
    const label = canonicalLootLabel(typeof value === 'string' ? value : value.name);
    const key = lootKey(label);
    if (key && !names.has(key)) names.set(key, label);
  }
  return [...names.entries()].map(([key, name]) => {
    const details = usage.get(key);
    return { key, name, points: details?.points || 0, categories: details ? [...details.categories].sort((a,b)=>a.localeCompare(b,'ru')) : [] };
  }).sort((a,b)=>compareLootNames(a.name,b.name));
}

function replaceLootEverywhere(sourceKey, targetName = null) {
  const target = targetName ? canonicalLootLabel(targetName) : '';
  const targetKey = target ? lootKey(target) : '';
  const transform = values => {
    const result = [];
    const entries = Array.isArray(values) ? values : String(values || "").split(/[,;\\n]+/);
    for (const raw of entries) {
      const value = canonicalLootLabel(raw);
      const key = lootKey(value);
      if (!key) continue;
      if (key === sourceKey) { if (target && !result.some(item => lootKey(item) === targetKey)) result.push(target); }
      else if (!result.some(item => lootKey(item) === key)) result.push(value);
    }
    return result.sort(compareLootNames);
  };
  lootCatalog = transform(lootCatalog);
  for (const [category, meta] of Object.entries(categoryMeta || {})) {
    if (meta && Object.prototype.hasOwnProperty.call(meta, 'loot')) categoryMeta[category] = { ...meta, loot: transform(meta.loot) };
  }
  rawPoints = rawPoints.map(point => point && Object.prototype.hasOwnProperty.call(point, 'loot') ? { ...point, loot: transform(point.loot) } : point);
  normalizeLootData({ markForPersist: true });
}

function persistLootInventoryChanges() {
  saveLocalState();
  buildCategories(rawPoints);
  applyFiltersAndRender();
}

function openLootInventoryModal() {
  if (!editorAuthorized) return;
  const render = (query = '') => {
    const entries = getLootInventoryEntries();
    const filtered = entries.filter(entry => !query || lootKey(entry.name).includes(lootKey(query)));
    const rows = filtered.map(entry => {
      const targets = entries.filter(other => other.key !== entry.key).map(other => `<option value="${esc(other.name)}">${esc(other.name)}</option>`).join('');
      return `<article class="lootInventoryRow" data-loot-key="${esc(entry.key)}"><div class="lootInventoryRow__main"><strong>${esc(entry.name)}</strong><small>${entry.points} меток${entry.categories.length ? ` · ${esc(entry.categories.join(', '))}` : ' · пока не используется'}</small><input class="field" data-loot-rename value="${esc(entry.name)}" maxlength="100" aria-label="Новое название для ${esc(entry.name)}" /></div><div class="lootInventoryRow__actions"><button class="btn btn--ghost" type="button" data-loot-action="rename">Переименовать</button><select class="field" data-loot-merge aria-label="Объединить с предметом">${targets}</select><button class="btn btn--ghost" type="button" data-loot-action="merge" ${entries.length < 2 ? 'disabled' : ''}>Объединить</button><button class="btn danger" type="button" data-loot-action="delete">Удалить</button></div></article>`;
    }).join('');
    $modalBody.innerHTML = `<div class="helpText">Всего названий: <b>${entries.length}</b>. Здесь собраны все ресурсы и предметы из общего списка, категорий и меток. Изменения применяются ко всей карте.</div><div class="formRow"><label for="lootInventorySearch">Поиск по названию</label><input id="lootInventorySearch" class="field" value="${esc(query)}" placeholder="Начните вводить название…" /></div><div class="lootInventoryList">${rows || `<div class="proposalEmpty">${entries.length ? 'По запросу ничего не найдено.' : 'Список пока пуст.'}</div>`}</div><div id="lootInventoryNotice" class="helpText" role="status"></div><div class="formActions"><button class="btn btn--ghost" type="button" data-close>Готово</button></div>`;
    document.getElementById('lootInventorySearch')?.addEventListener('input', event => { const value = event.target.value; const pos = event.target.selectionStart; render(value); const next = document.getElementById('lootInventorySearch'); next?.focus(); next?.setSelectionRange(pos, pos); });
    $modalBody.querySelectorAll('.lootInventoryRow').forEach(row => {
      row.querySelector('[data-loot-action=rename]')?.addEventListener('click', () => {
        const oldKey = row.dataset.lootKey; const next = canonicalLootLabel(row.querySelector('[data-loot-rename]')?.value); if (!next) return;
        const nextKey = lootKey(next);
        if (nextKey !== oldKey && entries.some(item => item.key === nextKey)) { const notice = document.getElementById('lootInventoryNotice'); if (notice) notice.textContent = 'Такое название уже существует. Используй «Объединить», чтобы объединить записи.'; return; }
        if (nextKey === oldKey) return; replaceLootEverywhere(oldKey, next); persistLootInventoryChanges(); render(next);
      });
      row.querySelector('[data-loot-action=merge]')?.addEventListener('click', () => {
        const oldKey = row.dataset.lootKey; const target = row.querySelector('[data-loot-merge]')?.value; if (!target || !confirm(`Объединить «${entries.find(item => item.key === oldKey)?.name}» с «${target}»? Все упоминания будут заменены.`)) return;
        replaceLootEverywhere(oldKey, target); persistLootInventoryChanges(); render(target);
      });
      row.querySelector('[data-loot-action=delete]')?.addEventListener('click', () => {
        const entry = entries.find(item => item.key === row.dataset.lootKey); if (!entry || !confirm(`Удалить «${entry.name}» из общего списка и убрать его из всех категорий и меток?`)) return;
        replaceLootEverywhere(entry.key); persistLootInventoryChanges(); render();
      });
    });
  };
  render();
}
function openAccountModal() {
  if (!currentUser) return openAuthModal("login");
  const roleText = currentRole === "owner" ? "Владелец карты" : currentRole === "editor" ? "Редактор карты" : "Пользователь";
  const nickname = currentProfile?.nickname || "Никнейм не указан";
  const initials = nickname.split(/[\s_-]+/).filter(Boolean).slice(0, 2).map(part => part[0]).join("").toUpperCase() || "А";
  const accessText = editorAuthorized ? "Полный доступ к редактированию" : mapApproved ? "Можно отправлять предложения" : "Доступ на подтверждении";
  const accountEmail = currentUser.email || "";
  openModal("Аккаунт", `
    <div class="accountModal">
      <section class="accountHero">
        <div class="accountHero__avatar" aria-hidden="true">${esc(initials)}</div>
        <div class="accountHero__identity">
          <strong>${esc(nickname)}</strong>
          <span>${esc(accountEmail)}</span>
          <div class="accountHero__badges"><span class="accountRole">${esc(roleText)}</span><span class="accountAccess">${esc(accessText)}</span></div>
        </div>
        <button class="btn btn--ghost accountHero__edit" type="button" id="editProfileNicknameBtn">${currentProfile?.nickname ? "Изменить никнейм" : "Указать никнейм"}</button>
      </section>

      ${!editorAuthorized ? `
        <section class="accountSection accountSection--status">
          <div class="accountSection__heading"><span class="accountSection__eyebrow">ВАШ ДОСТУП</span><strong>Возможности аккаунта</strong></div>
          <p>${mapApproved ? "Вы можете отправлять новые метки, исправления и жалобы. Изменения попадут на карту после проверки владельцем." : "Карта доступна для просмотра. После подтверждения владельцем откроется отправка предложений и жалоб. Личные пресеты доступны уже сейчас."}</p>
        </section>
      ` : ""}

      ${mapApproved && !editorAuthorized ? `
        <section class="accountSection">
          <div class="accountSection__heading"><span class="accountSection__eyebrow">АКТИВНОСТЬ</span><strong>Ваши действия</strong></div>
          <div class="accountActionGrid">
            <button class="btn accountAction" type="button" id="myProposalsBtn"><span>Мои предложения</span><small>Статус отправленных изменений</small></button>
          </div>
        </section>
      ` : ""}

      ${currentRole === "owner" ? `
        <section class="accountSection">
          <div class="accountSection__heading"><span class="accountSection__eyebrow">МОДЕРАЦИЯ</span><strong>Очередь проверки</strong></div>
          <div class="accountActionGrid">
            <button class="btn accountAction" type="button" id="playerProposalsBtn"><span>Предложения игроков</span><small>Проверка новых меток и исправлений${pendingProposalCount ? " · " + pendingProposalCount + " ожидают" : ""}</small></button>
            <button class="btn accountAction" type="button" id="registrationApprovalBtn"><span>Подтверждение регистрации</span><small>Управление доступом новых пользователей${pendingRegistrationCount ? " · " + pendingRegistrationCount + " ожидают" : ""}</small></button>
          </div>
        </section>
      ` : ""}

      ${editorAuthorized ? `
        <section class="accountSection">
          <div class="accountSection__heading"><span class="accountSection__eyebrow">УПРАВЛЕНИЕ КАРТОЙ</span><strong>Инструменты редактора</strong></div>
          <div class="accountActionGrid">
            <button class="btn accountAction" type="button" id="registeredAccountsBtn"><span>Зарегистрированные аккаунты</span><small>Пользователи и уровни доступа</small></button>
            <button class="btn accountAction accountAction--toggle" type="button" id="guestAccessToggleBtn"><span>Гостевой доступ</span><small>${guestAccessEnabled ? "Сейчас включён" : "Сейчас выключен"}</small><i class="accountToggle ${guestAccessEnabled ? "is-on" : ""}" aria-hidden="true"></i></button>
            <button class="btn accountAction" type="button" id="openLootInventoryBtn"><span>Предметы и ресурсы</span><small>Общий справочник карты</small></button>
            <button class="btn accountAction" type="button" id="openChangeJournalBtn"><span>Журнал изменений</span><small>История правок и отмена действий</small></button>
          </div>
        </section>
      ` : ""}

      <footer class="accountFooter">
        <button class="btn btn--ghost" type="button" id="authRefreshRole">Обновить статус</button>
        <button class="btn accountSignOut" type="button" id="authSignOut">Выйти из аккаунта</button>
      </footer>
    </div>
  `);
  document.getElementById("editProfileNicknameBtn")?.addEventListener("click", () => openNicknameModal(false));
  document.getElementById("myProposalsBtn")?.addEventListener("click", () => { void renderProposalModal("mine"); });
  document.getElementById("guestAccessToggleBtn")?.addEventListener("click", () => { void toggleGuestAccess(); });
  document.getElementById("playerProposalsBtn")?.addEventListener("click", () => { void renderProposalModal("inbox"); });
  document.getElementById("registrationApprovalBtn")?.addEventListener("click", () => { void openEditorAccessModal("registrations"); });
  document.getElementById("registeredAccountsBtn")?.addEventListener("click", () => { void openEditorAccessModal("accounts"); });
  document.getElementById("openLootInventoryBtn")?.addEventListener("click", openLootInventoryModal);
  document.getElementById("openChangeJournalBtn")?.addEventListener("click", openChangeJournalPanel);
  document.getElementById("authRefreshRole")?.addEventListener("click", async () => {
    await refreshCurrentUser(currentUser, false);
    openAccountModal();
  });
  document.getElementById("authSignOut")?.addEventListener("click", async () => {
    const { error } = await supabaseClient.auth.signOut();
    if (error) alert(`Не удалось выйти: ${error.message}`);
    else closeModal();
  });
}
$proposalBell?.addEventListener("click", () => { void renderProposalModal("inbox"); });


function openSupportTicketForm() {
  if (!currentUser) { openAuthModal("login"); return; }
  openModal("Сообщить об ошибке", `
    <div class="helpText">Опишите, что именно работает неправильно. Сообщение увидит владелец карты.</div>
    <div class="formRow"><label for="supportTicketTitle">Кратко: что сломалось?</label><input id="supportTicketTitle" class="field" maxlength="120" placeholder="Например: не загружается изображение"></div>
    <div class="formRow"><label for="supportTicketBody">Подробности</label><textarea id="supportTicketBody" class="field" rows="5" maxlength="4000" placeholder="Что вы делали, что ожидали увидеть и что произошло фактически…"></textarea></div>
    <div id="supportTicketNotice" class="helpText" role="status"></div>
    <div class="formActions"><button class="btn btn--ghost" type="button" data-close>Отмена</button><button class="btn" type="button" id="supportTicketSend">Отправить</button></div>
  `);
  document.getElementById("supportTicketSend")?.addEventListener("click", async buttonEvent => {
    const button = buttonEvent.currentTarget;
    const title = document.getElementById("supportTicketTitle")?.value.trim() || "";
    const body = document.getElementById("supportTicketBody")?.value.trim() || "";
    const notice = document.getElementById("supportTicketNotice");
    if (title.length < 4 || body.length < 10) { if (notice) notice.textContent = "Укажите тему (от 4 символов) и подробности (от 10 символов)."; return; }
    button.disabled = true; button.textContent = "Отправляем…";
    const { error } = await supabaseClient.from("map_support_tickets").insert({ user_id: currentUser.id, title, body });
    if (error) { if (notice) notice.textContent = "Не удалось отправить: " + error.message; button.disabled = false; button.textContent = "Отправить"; return; }
    if (notice) notice.textContent = "Сообщение отправлено. Спасибо!";
    button.textContent = "Отправлено";
    setTimeout(closeModal, 650);
  });
}

async function readFunctionErrorMessage(error, data) {
  if (data?.error) return String(data.error);
  const response = error?.context;
  if (response && typeof response.clone === "function") {
    const payload = await response.clone().json().catch(() => null);
    if (payload?.error) return String(payload.error);
    return `HTTP ${response.status || "unknown"}: ${error?.message || "ошибка Edge Function"}`;
  }
  return error?.message || "неизвестная ошибка";
}

async function renderSupportTickets() {
  if (currentRole !== "owner") return;
  $modalBody.innerHTML = '<div class="proposalEmpty">Загружаю сообщения об ошибках…</div>';
  const { data, error } = await supabaseClient.from("map_support_tickets").select("*").order("created_at", { ascending: false }).limit(100);
  if (error) { $modalBody.innerHTML = '<div class="helpText hint--error">Не удалось загрузить тикеты: ' + esc(error.message) + '. Проверьте SQL-миграцию тикетов.</div>'; return; }
  const tickets = Array.isArray(data) ? data : [];
  const cards = tickets.map(ticket => {
    const date = new Date(ticket.created_at);
    const dateText = Number.isNaN(date.getTime()) ? "" : new Intl.DateTimeFormat("ru-RU", { dateStyle: "medium", timeStyle: "short" }).format(date);
    const status = ticket.status || "new";
    const statusText = status === "resolved" ? "Решено" : status === "in_progress" ? "В работе" : "Новое";
    return `<article class="supportTicket"><div class="supportTicket__head"><strong>${esc(ticket.title)}</strong><span>${statusText}</span></div><div class="supportTicket__meta">${esc(ticket.user_email || ticket.user_id)} · ${esc(dateText)}</div><p>${esc(ticket.body).replace(/\n/g,"<br>")}</p><label class="supportTicket__label" for="ticketReply-${ticket.id}">Ответ пользователю</label><textarea id="ticketReply-${ticket.id}" class="field" rows="2" maxlength="2000">${esc(ticket.admin_reply || "")}</textarea><div class="supportTicket__actions"><select class="field" data-ticket-status="${ticket.id}"><option value="new" ${status==="new"?"selected":""}>Новое</option><option value="in_progress" ${status==="in_progress"?"selected":""}>В работе</option><option value="resolved" ${status==="resolved"?"selected":""}>Решено</option></select><button class="btn" type="button" data-ticket-save="${ticket.id}">Сохранить</button></div></article>`;
  }).join("");
  $modalBody.innerHTML = `<div class="helpText">Сообщений: ${tickets.length}. Здесь можно менять статус и отправлять ответ.</div><div class="supportTicketList">${cards || '<div class="proposalEmpty">Пока сообщений об ошибках нет.</div>'}</div><div class="formActions"><button class="btn btn--ghost" type="button" data-ticket-back>← К регистрациям</button></div>`;
  $modalBody.querySelector("[data-ticket-back]")?.addEventListener("click", () => { void openEditorAccessModal("registrations"); });
  $modalBody.querySelectorAll("[data-ticket-save]").forEach(button => button.addEventListener("click", async () => {
    const id = button.getAttribute("data-ticket-save");
    const status = $modalBody.querySelector("[data-ticket-status=\"" + id + "\"]")?.value || "new";
    const admin_reply = document.getElementById("ticketReply-" + id)?.value.trim() || "";
    button.disabled = true; button.textContent = "Сохраняю…";
    const { error: saveError } = await supabaseClient.from("map_support_tickets").update({ status, admin_reply, updated_at: new Date().toISOString() }).eq("id", id);
    if (saveError) { alert("Не удалось сохранить тикет: " + saveError.message); button.disabled = false; button.textContent = "Сохранить"; }
    else { button.textContent = "Сохранено"; }
  }));
}

async function openEditorAccessModal(view = "registrations") {
  if (!editorAuthorized || (view !== "accounts" && currentRole !== "owner")) return;
  if (view === "tickets" && currentRole === "owner") { openModal("Сообщения об ошибках", ""); await renderSupportTickets(); return; }
  const { data, error } = await supabaseClient.rpc("list_registered_map_users");
  const entries = Array.isArray(data) ? data : [];
  void refreshPendingRegistrationCount();
  const editorAlreadyAssigned = entries.some(entry => entry.role === "editor");
  const pendingEntries = entries.filter(entry => entry.role !== "owner" && (entry.access_status || "pending") === "pending");
  const visibleEntries = view === "registrations" ? pendingEntries : entries.filter(entry => entry.role !== "owner");
  const registeredUsers = visibleEntries.map(entry => {
    const confirmed = !!entry.email_confirmed_at;
    const accessStatus = entry.access_status || (entry.role === "owner" ? "approved" : "pending");
    const date = entry.created_at ? new Date(entry.created_at) : null;
    const dateText = date && !Number.isNaN(date.getTime())
      ? new Intl.DateTimeFormat("ru-RU", { dateStyle: "medium", timeStyle: "short" }).format(date)
      : "дата неизвестна";
    const roleLabel = entry.role === "owner" ? "Владелец" : entry.role === "editor" ? "Редактор" : "Просмотр";
    const accessLabel = accessStatus === "approved" ? "Доступ к карте подтверждён"
      : accessStatus === "denied" ? "Доступ отклонён" : "Ожидает одобрения";
    let action = "";
    if (currentRole === "owner" && view === "registrations") {
      action = `<button class="btn" type="button" data-access-email="${esc(entry.email || "")}" data-access-status="approved" ${!confirmed ? "disabled" : ""}>Одобрить доступ</button><button class="btn btn--ghost" type="button" data-access-email="${esc(entry.email || "")}" data-access-status="denied">Отклонить</button>`;
    } else if (currentRole === "owner" && accessStatus !== "approved") {
      action = `<button class="btn" type="button" data-access-email="${esc(entry.email || "")}" data-access-status="approved" ${!confirmed ? "disabled" : ""}>Одобрить доступ</button>`;
    } else if (currentRole === "owner" && entry.role === "editor") {
      action = `<button class="btn btn--ghost" type="button" data-revoke-email="${esc(entry.email || "")}">Отозвать право редактора</button><button class="btn danger" type="button" data-access-email="${esc(entry.email || "")}" data-access-status="denied">Закрыть доступ к карте</button>`;
    } else if (currentRole === "owner" && entry.role !== "owner") {
      action = `<button class="btn" type="button" data-grant-email="${esc(entry.email || "")}" ${editorAlreadyAssigned ? "disabled" : ""}>Выдать редактора</button><button class="btn danger" type="button" data-access-email="${esc(entry.email || "")}" data-access-status="denied">Закрыть доступ к карте</button>`;
    }
    if (view === "accounts" && editorAuthorized) action = `<button class="btn btn--ghost" type="button" data-force-nickname="${esc(entry.email || "")}" data-current-nickname="${esc(entry.nickname || "")}">Сменить никнейм</button>${action}`;
    if (currentRole === "owner" && !confirmed) action += `<button class="btn btn--ghost" type="button" data-confirm-email-user="${esc(entry.user_id || "")}">Подтвердить Email вручную</button>`;
    return `<div class="accessRow"><div><strong>${esc(entry.nickname || "Никнейм не указан")} · ${esc(entry.email || "Без адреса")}</strong><div class="accessRow__meta"><span>Регистрация: ${esc(dateText)}</span><span>${roleLabel}</span><span>${esc(accessLabel)}</span><span>${confirmed ? "Почта подтверждена" : "Ожидает подтверждения почты"}</span></div></div><div class="accessRow__actions">${action}</div></div>`;
  }).join("");
  const modalTitle = view === "registrations" ? "Подтверждение регистрации" : "Зарегистрированные аккаунты";
  const modalHelp = view === "registrations"
    ? `Ожидают подтверждения: ${pendingEntries.length}. Одобрение откроет пользователю просмотр карты; право редактирования выдаётся отдельно.`
    : `Аккаунтов: ${entries.length}. Можно принудительно изменить никнейм пользователя.`;
  const emptyMessage = view === "registrations" ? "Новых регистраций, ожидающих подтверждения, нет." : "Зарегистрированных аккаунтов пока нет.";
  openModal(modalTitle, `
    ${currentRole === "owner" ? `<div class="accessTabs"><button class="btn ${view === "registrations" ? "" : "btn--ghost"}" type="button" data-access-tab="registrations">Регистрации</button><button class="btn btn--ghost" type="button" data-access-tab="tickets">Сообщения об ошибках</button></div>` : ""}<div class="helpText">${error ? "Список аккаунтов сейчас недоступен." : modalHelp}</div>
    ${currentRole === "owner" && view === "accounts" ? "<div class=\"formActions\"><button class=\"btn\" type=\"button\" data-create-test-account>Создать тестовый аккаунт без Email-подтверждения</button></div>" : ""}
    ${error ? `<div class="helpText hint--error">Не удалось загрузить пользователей: ${esc(error.message)}. Выполните исправленное SQL-обновление из <code>supabase/migrations/20261217_registration_notifications.sql</code>.</div>` : ""}
    <div class="accessList">${registeredUsers || (!error ? `<div class="helpText">${emptyMessage}</div>` : "")}</div>
    <div id="editorAccessNotice" class="helpText" role="status"></div>
    <div class="formActions"><button class="btn btn--ghost" type="button" data-close>Готово</button></div>
  `);
  $modalBody?.querySelector("[data-access-tab=tickets]")?.addEventListener("click", () => { void openEditorAccessModal("tickets"); });
  $modalBody?.querySelectorAll("button[data-force-nickname]").forEach(button => button.addEventListener("click", async () => {
    const email = button.getAttribute("data-force-nickname") || "";
    const currentNickname = button.getAttribute("data-current-nickname") || "";
    const nickname = window.prompt(`Новый никнейм для ${email} (3–20 символов):`, currentNickname);
    if (nickname === null) return;
    const cleanNickname = nickname.trim();
    if (!/^[\p{L}\p{N}_-]{3,20}$/u.test(cleanNickname)) {
      alert("Никнейм должен содержать 3–20 букв, цифр, дефисов или подчёркиваний."); return;
    }
    button.disabled = true;
    const { error: nicknameError } = await supabaseClient.rpc("set_registered_map_user_nickname", { p_email: email, p_nickname: cleanNickname });
    if (nicknameError) { alert("Не удалось изменить никнейм: " + nicknameError.message); button.disabled = false; return; }
    await openEditorAccessModal("accounts");
  }));
  $modalBody?.querySelectorAll("button[data-confirm-email-user]").forEach(button => button.addEventListener("click", async () => {
    const userId = button.getAttribute("data-confirm-email-user") || "";
    if (!userId || !confirm("Вручную подтвердить Email этого аккаунта? Пользователь не получит письмо, а доступ к карте всё равно нужно одобрить отдельно.")) return;
    button.disabled = true;
    const { data, error: confirmError } = await supabaseClient.functions.invoke("map-admin-users", { body: { action: "confirm_email", user_id: userId } });
    if (confirmError || data?.error) {
      alert("Не удалось подтвердить Email: " + await readFunctionErrorMessage(confirmError, data));
      button.disabled = false;
      return;
    }
    await openEditorAccessModal(view);
  }));
  $modalBody?.querySelectorAll("button[data-create-test-account]").forEach(button => button.addEventListener("click", async () => {
    if (!confirm("Создать случайный тестовый аккаунт? Email будет сразу подтверждён, а доступ к просмотру карты одобрен. Адрес @example.com не предназначен для получения писем.")) return;
    button.disabled = true;
    button.textContent = "Создаю аккаунт…";
    const { data, error: createError } = await supabaseClient.functions.invoke("map-admin-users", { body: { action: "create_test_account" } });
    if (createError || data?.error || !data?.account) {
      alert("Не удалось создать тестовый аккаунт: " + await readFunctionErrorMessage(createError, data));
      button.disabled = false;
      button.textContent = "Создать тестовый аккаунт без Email-подтверждения";
      return;
    }
    const account = data.account;
    const notice = document.getElementById("editorAccessNotice");
    if (notice) notice.innerHTML = `<div class="helpText"><strong>Тестовый аккаунт создан.</strong> Сохраните данные сейчас — пароль повторно не показывается.</div><div class="accessRow"><div><strong>${esc(account.nickname)}</strong><div class="accessRow__meta">Email: ${esc(account.email)}<br>Пароль: ${esc(account.password)}<br>Email подтверждён · Доступ к карте одобрен</div></div><button class="btn btn--ghost" type="button" data-copy-test-account>Скопировать данные</button></div>`;
    const copyButton = notice?.querySelector("[data-copy-test-account]");
    copyButton?.addEventListener("click", async () => {
      const text = `Логин: ${account.email}\nПароль: ${account.password}\nНикнейм: ${account.nickname}`;
      try { await navigator.clipboard.writeText(text); copyButton.textContent = "Скопировано"; }
      catch { alert(text); }
    });
    button.textContent = "Тестовый аккаунт создан";
  }));
  $modalBody?.querySelectorAll("button[data-grant-email]").forEach(button => {
    button.addEventListener("click", async () => {
      const email = button.getAttribute("data-grant-email") || "";
      if (!confirm(`Выдать право редактора аккаунту ${email}?`)) return;
      const { error: grantError } = await supabaseClient.rpc("grant_map_editor", { p_email: email });
      const notice = document.getElementById("editorAccessNotice");
      if (notice) notice.textContent = grantError ? grantError.message : `Право редактора выдано: ${email}`;
      if (!grantError) setTimeout(() => { void openEditorAccessModal(view); }, 500);
    });
  });
  $modalBody?.querySelectorAll("button[data-access-email]").forEach(button => {
    button.addEventListener("click", async () => {
      const email = button.getAttribute("data-access-email") || "";
      const status = button.getAttribute("data-access-status") || "";
      const approving = status === "approved";
      const prompt = approving
        ? `Одобрить доступ к карте для ${email}? После этого пользователь сможет видеть карту и метки.`
        : `Отклонить доступ к карте для ${email}? Пользователь больше не сможет видеть карту и метки.`;
      if (!confirm(prompt)) return;
      const { error: accessError } = await supabaseClient.rpc("set_map_user_access_status", {
        p_email: email,
        p_status: status
      });
      if (accessError) alert(`Не удалось изменить доступ: ${accessError.message}`);
      else void openEditorAccessModal(view);
    });
  });
  $modalBody?.querySelectorAll("button[data-revoke-email]").forEach(button => {
    button.addEventListener("click", async () => {
      const email = button.getAttribute("data-revoke-email") || "";
      if (!confirm(`Отозвать право редактора у ${email}?`)) return;
      const { error: revokeError } = await supabaseClient.rpc("revoke_map_editor", { p_email: email });
      if (revokeError) alert(`Не удалось отозвать доступ: ${revokeError.message}`);
      else void openEditorAccessModal(view);
    });
  });
}

$modal?.addEventListener("click", (e) => {
  const t = e.target;
  if (!(t instanceof HTMLElement)) return;
  if (t.hasAttribute("data-close")) closeModal();
});

document.addEventListener("click", event => {
  const target = event.target;
  if (!(target instanceof Element)) return;
  const image = target.closest(".popupDescriptionImage");
  if (!(image instanceof HTMLImageElement)) return;
  event.preventDefault();
  event.stopPropagation();
  openImageViewer(image.currentSrc || image.src, image.alt, image);
}, true);

document.addEventListener("keydown", event => {
  const target = event.target;
  if (!(target instanceof HTMLImageElement) || !target.matches(".popupDescriptionImage")) return;
  if (event.key !== "Enter" && event.key !== " ") return;
  event.preventDefault();
  event.stopPropagation();
  openImageViewer(target.currentSrc || target.src, target.alt, target);
}, true);

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    closeImageViewer();
    closeModal();
    closeMarkerMenu();
    cancelProposalMoveMode();
  }
});

$markerMenuClose?.addEventListener("click", closeMarkerMenu);
$markerMenuSearch?.addEventListener("input", event => {
  markerMenuQuery = norm(event.target.value);
  renderMarkerMenuCategories();
});
$markerMenuCategories?.addEventListener("click", event => {
  const button = event.target.closest("button[data-place-type]");
  if (!button || !pendingPoint) return;
  const point = pendingPoint;
  const markerType = markerMenuTypes[Number(button.getAttribute("data-place-type"))];
  if (!markerType) return;
  closeMarkerMenu();
  if (markerMenuMode === "place" && isAdmin) createPointAt(point.x, point.y, markerType.category, markerType);
  else openProposalForm("add", { coordinates: point, category: markerType.category, markerType });
});
$pointMenuEdit?.addEventListener("click", () => {
  const pointId = pendingMarkerId;
  closeMarkerMenu();
  if (pointId) openPointEditor(pointId);
});
$pointMenuSuggestEdit?.addEventListener("click", () => {
  const point = rawPoints.find(item => String(item.id) === String(pendingMarkerId));
  closeMarkerMenu();
  if (point) openProposalForm("edit", { point });
});
$pointMenuDelete?.addEventListener("click", () => {
  const pointId = pendingMarkerId;
  const point = rawPoints.find(item => item.id === pointId);
  if (!point) return closeMarkerMenu();
  if (!confirm(`Удалить метку «${point.name || getCategoryTitle(point.category)}»?`)) return;
  rawPoints = rawPoints.filter(item => item.id !== pointId);
  saveLocalState();
  closeMarkerMenu();
  buildCategories(rawPoints);
  applyFiltersAndRender();
});
document.addEventListener("click", event => {
  if ($markerMenu?.classList.contains("markerMenu--open") && !$markerMenu.contains(event.target)) closeMarkerMenu();
});
map.on("contextmenu", openMarkerMenu);
$proposalMoveCancel?.addEventListener("click", cancelProposalMoveMode);

function openCategoryEditor(cat) {
  const currentTitle = getCategoryTitle(cat);
  const currentDescription = categoryMeta?.[cat]?.description || "";
  const currentIcon = categoryMeta?.[cat]?.icon || "";
  const currentFolder = categoryFolderId(cat);
  openModal("Метка / Категория", `
    <div class="helpText">Категория (техническое имя): <span class="kbd">${esc(cat)}</span></div>
    <div class="formRow">
      <label>Папка категории</label>
      <select class="field" id="catFolder"><option value="__unfiled__">Разное</option>${categoryFolders.map(folder => `<option value="${esc(folder.id)}" ${folder.id === currentFolder ? "selected" : ""}>${esc(folder.name)}</option>`).join("")}</select>
    </div>
    <div class="formRow">
      <label>Отображаемое имя</label>
      <input class="field" id="catTitle" value="${esc(currentTitle)}" />
    </div>
    <div class="formRow">
      <label>Общее описание категории</label>
      <textarea class="field" id="catDescription" maxlength="6000" placeholder="Показывается у меток этой категории без личного описания">${esc(currentDescription)}</textarea>
      <div class="helpText">У метки с личным описанием будет показан её текст. Если личное описание пустое, будет показано это общее описание.</div>
    </div>
    <div class="formRow">
      <label>Что добывается?</label>
      <div class="lootChipList" id="catLootList"></div>
      <div class="lootPickerControl">
        <div class="lootPickerEntry">
          <input class="field" id="catLootInput" maxlength="100" role="combobox" autocomplete="off" aria-autocomplete="list" aria-haspopup="listbox" aria-expanded="false" aria-controls="catLootSuggestions" placeholder="Например: Кровь" />
          <div class="lootEntrySuggestions" id="catLootSuggestions" role="listbox" aria-label="Ранее добавленные ресурсы" hidden></div>
        </div>
        <button class="btn lootAddButton" type="button" id="catLootAddBtn" aria-label="Добавить ресурс" title="Добавить ресурс">+</button>
      </div>
      <div class="helpText">Общий список для категории. Добавляйте по одному: выберите подсказку или нажмите +. Порядок и написание ресурсов будут одинаковыми во всех списках.</div>
    </div>
    <div class="formRow">
      <label>Картинка для меток этой категории</label>
      <input class="field" id="catIconFile" type="file" accept="image/*" />
      <div class="fileHelp" id="catIconStatus">${currentIcon ? "Картинка уже выбрана. Можно загрузить другую или убрать её." : "Загрузите PNG, JPG, WEBP или другую картинку."}</div>
      ${currentIcon ? `<img class="imagePreview" src="${esc(assetCache.get(currentIcon) || currentIcon)}" alt="Текущая картинка" />` : ""}
      <button class="btn btn--ghost" type="button" id="catIconClearBtn">Убрать картинку категории</button>
    </div>
    <div class="formActions">
      <button class="btn" type="button" id="catSaveBtn">Сохранить</button>
      <button class="btn btn--ghost" type="button" data-close>Отмена</button>
    </div>
  `);

  const lootPicker = mountLootPicker({
    listId: "catLootList",
    inputId: "catLootInput",
    suggestionsId: "catLootSuggestions",
    addButtonId: "catLootAddBtn",
    initialItems: categoryMeta?.[cat]?.loot
  });

  let selectedIcon = currentIcon;
  document.getElementById("catIconFile")?.addEventListener("change", async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      const key = `custom-icon:${crypto.randomUUID()}`;
      await saveAsset(key, await readOptimizedImageFile(file));
      selectedIcon = key;
      document.getElementById("catIconStatus").textContent = `Выбрано: ${file.name}`;
    } catch (error) {
      alert(`Не удалось сохранить картинку: ${error.message}`);
    }
  });
  document.getElementById("catIconClearBtn")?.addEventListener("click", () => {
    selectedIcon = "";
    document.getElementById("catIconStatus").textContent = "Для категории будет использоваться цветная точка.";
  });

  const $save = document.getElementById("catSaveBtn");
  $save?.addEventListener("click", () => {
    const title = String(document.getElementById("catTitle")?.value || "").trim();
    const description = String(document.getElementById("catDescription")?.value || "").trim();
    const loot = lootPicker.getItems();
    const folderId = String(document.getElementById("catFolder")?.value || "__unfiled__");
    if (folderId === "__unfiled__") delete categoryFolderAssignments[cat];
    else categoryFolderAssignments[cat] = folderId;
    categoryMeta[cat] = { ...(categoryMeta[cat] || {}), title: title || cat };
    if (description) categoryMeta[cat].description = description;
    else delete categoryMeta[cat].description;
    if (loot.length) categoryMeta[cat].loot = loot;
    else delete categoryMeta[cat].loot;
    if (selectedIcon) categoryMeta[cat].icon = selectedIcon;
    else delete categoryMeta[cat].icon;
    iconCache.clear();
    saveLocalState();
    buildCategories(rawPoints);
    applyFiltersAndRender();
    closeModal();
  });
}

function deleteCategory(cat) {
  const pointCount = rawPoints.filter(point => point.category === cat).length;
  const lastTwoDigits = pointCount % 100;
  const lastDigit = pointCount % 10;
  const pointLabel = lastTwoDigits >= 11 && lastTwoDigits <= 14 ? "меток"
    : lastDigit === 1 ? "метку"
      : lastDigit >= 2 && lastDigit <= 4 ? "метки" : "меток";
  const ok = confirm(`Удалить категорию «${getCategoryTitle(cat)}» и ${pointCount} ${pointLabel}? Все метки этой категории будут удалены с карты.`);
  if (!ok) return;

  rawPoints = rawPoints.filter(point => point.category !== cat);
  delete categoryMeta[cat];
  delete categoryFolderAssignments[cat];
  categoryOrder = categoryOrder.filter(c => c !== cat);
  enabledCategories.delete(cat);
  userForcedNone = enabledCategories.size === 0;
  for (const preset of categoryPresets) {
    preset.categories = preset.categories.filter(category => category !== cat);
  }
  saveCategoryPresets();
  iconCache.clear();
  saveLocalState();
  buildCategories(rawPoints);
  applyFiltersAndRender();
}

function createCategoryFlow() {
  openModal("Создать метку", `
    <div class="helpText">Категория — это строка, которая используется в поле <span class="kbd">category</span> у точек.</div>
    <div class="formRow">
      <label>Техническое имя (латиница/цифры/_) *</label>
      <input class="field" id="newCatId" placeholder="например: bunker" />
    </div>
    <div class="formRow">
      <label>Отображаемое имя</label>
      <input class="field" id="newCatTitle" placeholder="например: Бункер" />
    </div>
    <div class="formRow">
      <label>Общее описание категории (необязательно)</label>
      <textarea class="field" id="newCatDescription" maxlength="6000" placeholder="Показывается у меток без личного описания"></textarea>
    </div>
    <div class="formRow">
      <label>Что добывается? (необязательно)</label>
      <div class="lootChipList" id="newCatLootList"></div>
      <div class="lootPickerControl">
        <div class="lootPickerEntry">
          <input class="field" id="newCatLootInput" maxlength="100" role="combobox" autocomplete="off" aria-autocomplete="list" aria-haspopup="listbox" aria-expanded="false" aria-controls="newCatLootSuggestions" placeholder="Например: Кровь" />
          <div class="lootEntrySuggestions" id="newCatLootSuggestions" role="listbox" aria-label="Ранее добавленные ресурсы" hidden></div>
        </div>
        <button class="btn lootAddButton" type="button" id="newCatLootAddBtn" aria-label="Добавить ресурс" title="Добавить ресурс">+</button>
      </div>
      <div class="helpText">Общий список для всех меток категории. Выберите подсказку или нажмите + после ввода ресурса.</div>
    </div>
    <div class="formActions">
      <button class="btn" type="button" id="newCatCreateBtn">Создать</button>
      <button class="btn btn--ghost" type="button" data-close>Отмена</button>
    </div>
  `);

  const lootPicker = mountLootPicker({
    listId: "newCatLootList",
    inputId: "newCatLootInput",
    suggestionsId: "newCatLootSuggestions",
    addButtonId: "newCatLootAddBtn"
  });

  const $btn = document.getElementById("newCatCreateBtn");
  $btn?.addEventListener("click", () => {
    const id = String(document.getElementById("newCatId")?.value || "").trim();
    const title = String(document.getElementById("newCatTitle")?.value || "").trim();
    const description = String(document.getElementById("newCatDescription")?.value || "").trim();
    const loot = lootPicker.getItems();
    if (!id) {
      alert("Укажи техническое имя категории.");
      return;
    }
    if (!/^[a-z0-9_\-]+$/i.test(id)) {
      alert("Техническое имя: только латиница/цифры/_/-");
      return;
    }
    if (!categoryOrder.includes(id)) categoryOrder.push(id);
    categoryMeta[id] = { ...(categoryMeta[id] || {}), title: title || id };
    if (description) categoryMeta[id].description = description;
    if (loot.length) categoryMeta[id].loot = loot;
    enabledCategories.add(id);
    saveLocalState();
    buildCategories(rawPoints);
    applyFiltersAndRender();
    closeModal();
  });
}

function openPointEditor(pointId) {
  const p = rawPoints.find(x => x.id === pointId);
  if (!p) return;

  const cats = [...new Set([
    ...rawPoints.map(x => x.category),
    ...(Array.isArray(categoryOrder) ? categoryOrder : []),
    ...Object.keys(categoryMeta || {})
  ])].filter(Boolean).sort();
  const catOptions = cats.map(c => `<option value="${esc(c)}" ${c === p.category ? "selected" : ""}>${esc(getCategoryTitle(c))}</option>`).join("");
  const currentDescriptionImage = p.descriptionImage || "";
  const currentMarkerIcon = p.markerIcon || "";

  openModal("Точка", `
    <div id="pointEditorRemoteNotice" class="editorConflictNotice" hidden role="status" aria-live="polite"></div>
    <div class="formRow">
      <label>Название</label>
      <input class="field" id="pName" value="${esc(p.name)}" placeholder="например: Улей" />
    </div>
    <div class="formRow">
      <label>Описание этой метки</label>
      <textarea class="field" id="pDesc" placeholder="Пустое поле использует общее описание категории">${esc(p.desc)}</textarea>
      <div class="helpText">Если оставить поле пустым, метка будет показывать общее описание категории. Заполненный текст заменит его только для этой метки.</div>
    </div>
    <div class="formRow">
      <label>Картинка в карточке точки</label>
      <input class="field" id="pDescriptionImageFile" type="file" accept="image/*" />
      <div class="fileHelp" id="pDescriptionImageStatus">${currentDescriptionImage ? "Картинка описания уже выбрана. Можно заменить или убрать её." : "Выберите изображение: оно появится в карточке при нажатии на метку."}</div>
      <div class="imageUploadProgress" id="pDescriptionImageStatusProgress" hidden><span></span></div>
      ${currentDescriptionImage ? `<img class="imagePreview" src="${esc(assetCache.get(currentDescriptionImage) || currentDescriptionImage)}" alt="Текущая картинка описания" />` : ""}
      <button class="btn btn--ghost" type="button" id="pDescriptionImageClearBtn">Убрать картинку описания</button>
    </div>
    <div class="formRow">
      <label>Категория</label>
      <select class="field" id="pCategory">${catOptions}</select>
      <div class="helpText">Нужна новая метка? Нажми <b>+ Метка</b> сверху или просто введи новый id в JSON после экспорта.</div>
    </div>
    <div class="formRow">
      <label>Что добывается у этой метки?</label>
      <div class="lootChipList" id="pLootList"></div>
      <div class="lootPickerControl">
        <div class="lootPickerEntry">
          <input class="field" id="pLootInput" maxlength="100" role="combobox" autocomplete="off" aria-autocomplete="list" aria-haspopup="listbox" aria-expanded="false" aria-controls="pLootSuggestions" placeholder="Например: Редкий трофей" />
          <div class="lootEntrySuggestions" id="pLootSuggestions" role="listbox" aria-label="Ранее добавленные ресурсы" hidden></div>
        </div>
        <button class="btn lootAddButton" type="button" id="pLootAddBtn" aria-label="Добавить ресурс" title="Добавить ресурс">+</button>
      </div>
      <div class="helpText">Личные ресурсы этой метки объединяются с общим списком категории. Выберите подсказку или нажмите +.</div>
    </div>
    <div class="formRow">
      <label>Индивидуальная иконка на карте</label>
      <input class="field" id="pMarkerIconFile" type="file" accept="image/*" />
      <div class="fileHelp" id="pMarkerIconStatus">${currentMarkerIcon ? "Для этой метки выбрана отдельная иконка. Можно заменить её или вернуть иконку категории." : `Используется иконка категории «${esc(getCategoryTitle(p.category))}». Загрузите отдельную картинку, если для этой метки нужна своя.`}</div>
      <div class="imageUploadProgress" id="pMarkerIconStatusProgress" hidden><span></span></div>
      ${currentMarkerIcon ? `<img id="pMarkerIconPreview" class="imagePreview" src="${esc(assetCache.get(currentMarkerIcon) || currentMarkerIcon)}" alt="Индивидуальная иконка метки" />` : ""}
      <button class="btn btn--ghost" type="button" id="pMarkerIconClearBtn">Использовать иконку категории</button>
    </div>
    <div class="formActions">
      <button class="btn" type="button" id="pSaveBtn">Сохранить</button>
      <button class="btn btn--ghost" type="button" data-close>Отмена</button>
      <button class="btn danger" type="button" id="pDeleteBtn">Удалить</button>
    </div>
  `);

  const lootPicker = mountLootPicker({
    listId: "pLootList",
    inputId: "pLootInput",
    suggestionsId: "pLootSuggestions",
    addButtonId: "pLootAddBtn",
    initialItems: p.loot
  });

  const initialPoint = JSON.parse(JSON.stringify(p));
  activePointEditorSession = { pointId, initialPoint: JSON.parse(JSON.stringify(initialPoint)) };
  updatePointEditorRemoteNotice();
  let selectedDescriptionImage = currentDescriptionImage;
  let selectedMarkerIcon = currentMarkerIcon;
  document.getElementById("pDescriptionImageFile")?.addEventListener("change", async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const status = document.getElementById("pDescriptionImageStatus");
    try {
      if (status) { status.textContent = "Читаю и подготавливаю изображение…"; status.classList.remove("fileHelp--error"); }
      const key = `custom-description:${crypto.randomUUID()}`;
      await saveAsset(key, await readImageFile(file));
      selectedDescriptionImage = key;
      if (status) { status.textContent = `Файл подготовлен: ${file.name}. Отправлю его в облако при сохранении метки.`; status.classList.add("fileHelp--success"); }
    } catch (error) {
      if (status) { status.textContent = `Не удалось подготовить изображение: ${error.message}`; status.classList.add("fileHelp--error"); }
      alert(`Не удалось сохранить картинку описания: ${error.message}`);
    }
  });
  document.getElementById("pDescriptionImageClearBtn")?.addEventListener("click", () => {
    selectedDescriptionImage = "";
    document.getElementById("pDescriptionImageStatus").textContent = "У этой точки не будет картинки описания.";
  });

  document.getElementById("pMarkerIconFile")?.addEventListener("change", async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      const status = document.getElementById("pMarkerIconStatus");
      if (status) { status.textContent = "Читаю и подготавливаю изображение…"; status.classList.remove("fileHelp--error"); }
      const key = `custom-icon:${crypto.randomUUID()}`;
      await saveAsset(key, await readImageFile(file));
      selectedMarkerIcon = key;
      if (status) { status.textContent = `Файл подготовлен: ${file.name}. Отправлю его в облако при сохранении метки.`; status.classList.add("fileHelp--success"); }
      let preview = document.getElementById("pMarkerIconPreview");
      if (!preview) {
        preview = document.createElement("img");
        preview.id = "pMarkerIconPreview";
        preview.className = "imagePreview";
        preview.alt = "Индивидуальная иконка метки";
        document.getElementById("pMarkerIconClearBtn")?.before(preview);
      }
      preview.src = assetCache.get(key);
    } catch (error) {
      alert(`Не удалось сохранить иконку метки: ${error.message}`);
    }
  });
  document.getElementById("pMarkerIconClearBtn")?.addEventListener("click", () => {
    selectedMarkerIcon = "";
    document.getElementById("pMarkerIconStatus").textContent = `Будет использоваться иконка категории «${getCategoryTitle(p.category)}».`;
    document.getElementById("pMarkerIconPreview")?.remove();
  });

  document.getElementById("pSaveBtn")?.addEventListener("click", async event => {
    const button = event.currentTarget;
    if (button.disabled) return;
    button.disabled = true;
    const originalLabel = button.textContent;
    button.textContent = "Сохраняю…";
    const latestPointIndex = rawPoints.findIndex(point => point.id === pointId);
    if (latestPointIndex < 0) {
      button.disabled = false;
      button.textContent = originalLabel;
      alert("Эта метка была удалена другим редактором. Закройте окно и обновите карту.");
      return;
    }
    const latestPoint = rawPoints[latestPointIndex];
    const mergedDraft = mergePointEditorDraft(latestPoint, initialPoint, {
      name: String(document.getElementById("pName")?.value || "").trim(),
      desc: String(document.getElementById("pDesc")?.value || "").trim(),
      category: String(document.getElementById("pCategory")?.value || "building").trim() || "building",
      descriptionImage: selectedDescriptionImage || null,
      markerIcon: selectedMarkerIcon || null,
      loot: lootPicker.getItems()
    });
    if (mergedDraft.conflicts.length) {
      button.disabled = false;
      button.textContent = originalLabel;
      const labels = { name: "названии", desc: "описании", category: "категории", descriptionImage: "картинке описания", markerIcon: "иконке", loot: "списке ресурсов" };
      alert("Эту метку одновременно изменил другой редактор в поле: " + mergedDraft.conflicts.map(field => labels[field] || field).join(", ") + ". Скопируйте свой текст, закройте окно и откройте метку заново, чтобы выбрать актуальную версию.");
      return;
    }
    rawPoints[latestPointIndex] = mergedDraft.point;
    enabledCategories.add(mergedDraft.point.category);
    saveLocalState();
    buildCategories(rawPoints);
    applyFiltersAndRender();
    closeModal();
    clearTimeout(cloudSaveTimer);
    cloudSaveTimer = null;
    if (supabaseClient && cloudReady && currentUser && editorAuthorized) {
      globalSaveProgressValue = 0;
      showGlobalSaveProgress("working", "Отправляем изменения в общую карту…");
      void saveCloudState().then(finishGlobalSaveProgress);
    } else {
      globalSaveProgressValue = 100;
      showGlobalSaveProgress("success", "Изменения сохранены на этом устройстве");
      finishGlobalSaveProgress(true);
    }
  });

  document.getElementById("pDeleteBtn")?.addEventListener("click", () => {
    if (!confirm("Удалить точку?")) return;
    rawPoints = rawPoints.filter(x => x.id !== p.id);
    saveLocalState();
    buildCategories(rawPoints);
    applyFiltersAndRender();
    closeModal();
  });
}

function createPointAt(x, y, category = "building", markerType = null) {
  const p = {
    id: crypto.randomUUID(),
    name: markerType?.name || getCategoryTitle(category),
    desc: "",
    category,
    descriptionImage: null,
    markerIcon: markerType?.icon || null,
    loot: markerType?.loot ? parseLootItems(markerType.loot) : [],
    x: Number(x.toFixed(2)),
    y: Number(y.toFixed(2))
  };
  rawPoints.push(p);
  enabledCategories.add(p.category);
  saveLocalState();
  buildCategories(rawPoints);
  applyFiltersAndRender();
  openPointEditor(p.id);
}

function setAdmin(on) {
  if (on && !editorAuthorized) return;
  if (!on && (zoneDrawMode || zoneEditingId || zoneGroupTransform)) stopZoneDrawing();
  isAdmin = !!on;
  updateAccountUI();
  saveLocalState({ syncCloud: false });
  buildCategories(rawPoints);
  applyFiltersAndRender();
}


$pointMoveToggle?.addEventListener("change", () => {
  if (!editorAuthorized || !isAdmin) {
    if ($pointMoveToggle) $pointMoveToggle.checked = false;
    return;
  }
  pointMoveEnabled = !!$pointMoveToggle.checked;
  try { localStorage.setItem(STORAGE_POINT_MOVE_ENABLED, pointMoveEnabled ? "1" : "0"); } catch {}
  schedulePointCanvasDraw();
});
$zonesManagerBtn?.addEventListener("click", openZonesManager);
$finishZoneDrawBtn?.addEventListener("click", finishZoneDrawing);
$cancelZoneDrawBtn?.addEventListener("click", stopZoneDrawing);
$helpButton?.addEventListener("click", openUsageGuide);
$adminToggle?.addEventListener("click", () => {
  if (!currentUser) openAuthModal("login");
  else if (!editorAuthorized) openAccountModal();
  else setAdmin(!isAdmin);
});
$authButton?.addEventListener("click", openAccountModal);
$contributorTopBtn?.addEventListener("click", () => { void openContributorLeaderboard(); });
$registrationBell?.addEventListener("click", () => { void openEditorAccessModal("registrations"); });
$supportTicketBtn?.addEventListener("click", () => openSupportTicketForm());
$changeJournalTopBtn?.addEventListener("click", toggleChangeJournalPanel);
$changeJournalClose?.addEventListener("click", closeChangeJournalPanel);
$authGateSignup?.addEventListener("click", () => openAuthModal("signup"));
$authGateLogin?.addEventListener("click", () => {
  if (currentUser) void refreshCurrentUser(currentUser, false);
  else openAuthModal("login");
});
$authGateGuest?.addEventListener("click", () => {
  guestContinuedThisSession = true;
  try { sessionStorage.setItem(STORAGE_GUEST_CONTINUE, "1"); } catch {}
  updateAuthGate();
});
$authGateBenefitsToggle?.addEventListener("click", () => {
  const expanded = $authGateBenefitsToggle.getAttribute("aria-expanded") !== "true";
  $authGateBenefitsToggle.setAttribute("aria-expanded", String(expanded));
  if ($authGateBenefits) $authGateBenefits.hidden = !expanded;
});
$undoMoveBtn?.addEventListener("click", undoLastMarkerMove);
function handleMapNetworkOffline() {
  if (currentUser && mapApproved && editorAuthorized) {
    setSyncStatus("Нет подключения к сети. Локальные изменения сохранены.", true);
  }
}

async function handleMapNetworkOnline() {
  if (!supabaseClient || !currentUser || !mapApproved || !cloudReady) return;
  setSyncStatus("Связь восстановлена. Проверяю изменения…");
  const oldChannel = realtimeChannel;
  realtimeChannel = null;
  realtimeUserId = null;
  if (oldChannel) {
    try { await supabaseClient.removeChannel(oldChannel); }
    catch (error) { console.warn("Не удалось переподключить канал синхронизации:", error); }
  }
  if (!navigator.onLine || !currentUser || !mapApproved || !cloudReady) return;
  syncRealtimeSubscriptions();
  try {
    await receiveRealtimeMapState();
    if (readMapOperationQueue().length) {
      setSyncStatus("Связь восстановлена. Отправляю накопленные изменения…");
      scheduleCloudSave();
    } else {
      setSyncStatus("Синхронизация восстановлена");
    }
  } catch (error) {
    console.warn("Не удалось восстановить синхронизацию карты:", error);
    setSyncStatus("Связь есть, но синхронизация ещё не восстановлена. Повторите позже.", true);
  }
}

window.addEventListener("offline", handleMapNetworkOffline);
window.addEventListener("online", () => { void handleMapNetworkOnline(); });
window.addEventListener("focus", () => {
  void refreshGuestAccessSetting();
  if (navigator.onLine && supabaseClient && currentUser && mapApproved && cloudReady && !realtimeChannel) {
    void handleMapNetworkOnline();
  }
});
window.addEventListener("keydown", event => {
  if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "z" || event.shiftKey) return;
  const target = event.target;
  if (target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))) return;
  if (!isAdmin || !markerMoveHistory.length) return;
  event.preventDefault();
  undoLastMarkerMove();
});

$uploadMapBtn?.addEventListener("click", () => {
  if (isAdmin) $mapImageInput?.click();
});

$mapImageInput?.addEventListener("change", async (event) => {
  const file = event.target.files?.[0];
  if (!file) return;
  try {
    const dataUrl = await readImageFile(file);
    const { width, height } = await getImageSize(dataUrl);
    if (!width || !height) throw new Error("У изображения не удалось определить размер");
    await saveAsset("mapBackground", dataUrl);
    setMapImage(dataUrl, width, height, true);
    saveLocalState();
    applyFiltersAndRender();
    alert(`Фон карты изменён. Размер: ${width} × ${height}.`);
  } catch (error) {
    alert(`Не удалось установить изображение карты: ${error.message}`);
  } finally {
    event.target.value = "";
  }
});

$backupExportBtn?.addEventListener("click", () => {
  if (!isAdmin) return;
  const backup = {
    format: "ad-map-backup-v1",
    createdAt: new Date().toISOString(),
    points: rawPoints,
    categoryOrder,
    categoryMeta,
    lootCatalog,
    categoryFolders,
    categoryFolderAssignments,
    assets: Object.fromEntries(assetCache.entries())
  };
  downloadJson("map-data.json", backup);
});

$backupImportBtn?.addEventListener("click", () => {
  if (isAdmin) $backupImportInput?.click();
});

$backupImportInput?.addEventListener("change", async (event) => {
  const file = event.target.files?.[0];
  if (!file) return;
  try {
    const backup = JSON.parse(await file.text());
    if (backup.format !== "ad-map-backup-v1" || !Array.isArray(backup.points)) {
      throw new Error("Это не файл копии AD Map.");
    }
    await clearSavedAssets();
    for (const [key, value] of Object.entries(backup.assets || {})) {
      if (typeof value === "string" && (key === "mapBackground" || key.startsWith("custom-icon:") || key.startsWith("custom-description:"))) {
        await saveAsset(key, value);
      }
    }
    rawPoints = preparePoints(backup.points);
    categoryOrder = Array.isArray(backup.categoryOrder) ? backup.categoryOrder : [];
    categoryMeta = backup.categoryMeta && typeof backup.categoryMeta === "object" ? backup.categoryMeta : {};
    lootCatalog = Array.isArray(backup.lootCatalog) ? normalizeLootCatalog(backup.lootCatalog) : [];
    categoryFolders = Array.isArray(backup.categoryFolders) ? backup.categoryFolders : [];
    categoryFolderAssignments = backup.categoryFolderAssignments && typeof backup.categoryFolderAssignments === "object" ? backup.categoryFolderAssignments : {};
    normalizeLootData();
    enabledCategories.clear();
    userForcedNone = true;
    saveLocalState();
    location.reload();
  } catch (error) {
    alert(`Не удалось загрузить копию: ${error.message}`);
  } finally {
    event.target.value = "";
  }
});

$addCategoryBtn?.addEventListener("click", () => {
  if (!isAdmin) return;
  createCategoryFlow();
});

function downloadJson(filename, obj) {
  const payload = JSON.stringify(obj, null, 2);
  const blob = new Blob([payload], { type: "application/json;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

$exportBtn?.addEventListener("click", () => {
  if (!isAdmin) return;
  downloadJson("points.json", rawPoints);
  setTimeout(() => downloadJson("categoryMeta.json", categoryMeta), 150);
  setTimeout(() => downloadJson("categoryOrder.json", categoryOrder), 300);
  setTimeout(() => downloadJson("categoryFolders.json", categoryFolders), 450);
  setTimeout(() => downloadJson("categoryAssignments.json", categoryFolderAssignments), 600);
});
$resetLocalBtn?.addEventListener("click", async () => {
  if (!isAdmin || !initialMapState) return;
  if (!confirm("Вернуть базовые точки, категории и фон карты для всех пользователей? Общие изменения меток будут сброшены.")) return;
  rawPoints = preparePoints(initialMapState.points || []);
  categoryOrder = [...(initialMapState.categoryOrder || [])];
  categoryMeta = { ...(initialMapState.categoryMeta || {}) };
  lootCatalog = normalizeLootCatalog(initialMapState.lootCatalog || []);
  categoryFolders = [...(initialMapState.categoryFolders || [])];
  categoryFolderAssignments = { ...(initialMapState.categoryFolderAssignments || {}) };
  normalizeLootData();
  assetCache.delete("mapBackground");
  dirtyAssetKeys.delete("mapBackground");
  await removeSavedAsset("mapBackground");
  setMapImage("map.webp", 3734, 5600);
  enabledCategories.clear();
  userForcedNone = true;
  clearLocalState();
  buildCategories(rawPoints);
  applyFiltersAndRender();
  cloudReady = true;
  await saveCloudState();
});

// старт
init();

