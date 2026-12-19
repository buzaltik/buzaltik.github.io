import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { readFile, writeFile, mkdir, unlink } from "node:fs/promises";
import { resolve, extname, sep } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { chromium } from "playwright";

const apiUrl = process.env.API_URL;
const anonKey = process.env.ANON_KEY;
const serviceRoleKey = process.env.SERVICE_ROLE_KEY;
assert.ok(apiUrl && anonKey && serviceRoleKey, "Supabase local environment is incomplete");

const runId = randomUUID();
const password = `Atlas-E2E-${randomUUID()}-aA9!`;
const ownerEmail = `atlas-browser-owner-${runId}@example.test`;
const editorEmail = `atlas-browser-editor-${runId}@example.test`;
const contributorEmail = `atlas-browser-contributor-${runId}@example.test`;
const ownerNickname = `Owner${runId.slice(0, 8)}`;
const editorNickname = `Editor${runId.slice(0, 8)}`;
const contributorNickname = `Contributor${runId.slice(0, 8)}`;

const admin = createClient(apiUrl, serviceRoleKey, {
  auth: { autoRefreshToken: false, persistSession: false }
});

const docsRoot = resolve(process.cwd(), "docs");
const indexPath = resolve(docsRoot, "index.html");
const vendorDir = resolve(docsRoot, "vendor");
const vendorBundlePath = resolve(vendorDir, "supabase.js");
const originalIndexHtml = await readFile(indexPath, "utf8");
const configPath = resolve(docsRoot, "supabase-config.js");
const originalSupabaseConfig = await readFile(configPath, "utf8");
// Write the local endpoint and key in this process so the browser test does not
// depend on a previous Actions step having modified the checked-out config file.
await writeFile(configPath, `window.PUTEVOY_SUPABASE = ${JSON.stringify({
  url: apiUrl,
  publishableKey: anonKey
})};\n`);
const supabaseUmdPath = resolve(process.cwd(), "node_modules/@supabase/supabase-js/dist/umd/supabase.js");
const supabaseUmd = await readFile(supabaseUmdPath, "utf8");
const cdnSupabaseTag = '<script src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2"></script>';
assert.ok(originalIndexHtml.includes(cdnSupabaseTag), "Atlas index must include its Supabase client script");
await mkdir(vendorDir, { recursive: true });
await writeFile(vendorBundlePath, supabaseUmd);
await writeFile(indexPath, originalIndexHtml.replace(
  cdnSupabaseTag,
  '<script src="./vendor/supabase.js"></script>'
));

const mimeTypes = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webp": "image/webp",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon"
};

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url || "/", "http://127.0.0.1:8000");
    const pathname = decodeURIComponent(url.pathname === "/" ? "/index.html" : url.pathname);
    const filePath = resolve(docsRoot, `.${pathname}`);
    if (filePath !== docsRoot && !filePath.startsWith(docsRoot + sep)) {
      res.writeHead(403).end("Forbidden");
      return;
    }
    const body = await readFile(filePath);
    res.writeHead(200, {
      "Content-Type": mimeTypes[extname(filePath).toLowerCase()] || "application/octet-stream",
      "Cache-Control": "no-store"
    });
    res.end(body);
  } catch {
    res.writeHead(404).end("Not found");
  }
});

let browser;
let ownerId;
let editorId;
let contributorId;
let ownerPage;
let editorPage;
let contributorPage;
let guestPage;

async function createConfirmedUser(email) {
  const { data, error } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true
  });
  assert.ifError(error);
  assert.ok(data.user?.id, `Auth did not create ${email}`);
  return data.user.id;
}

async function readMapState() {
  const { data, error } = await admin
    .from("map_state")
    .select("payload,revision")
    .eq("id", "main")
    .single();
  assert.ifError(error);
  return data;
}

async function waitFor(description, check, timeoutMs = 15000) {
  const started = Date.now();
  let lastError = null;
  while (Date.now() - started < timeoutMs) {
    try {
      const result = await check();
      if (result) return result;
    } catch (error) {
      lastError = error;
    }
    await new Promise(resolve => setTimeout(resolve, 150));
  }
  throw new Error(`Timed out waiting for ${description}${lastError ? `: ${lastError.message}` : ""}`);
}

async function signInAsEditor(page, userId, email, expectOwner = false) {
  await page.goto("http://127.0.0.1:8000/", { waitUntil: "domcontentloaded" });
  await page.locator("#authGateLogin").waitFor({ state: "visible", timeout: 20000 });
  await page.waitForFunction(() => typeof openAuthModal === "function", null, { timeout: 20000 });
  const runtime = await page.evaluate(() => ({
    configLoaded: Boolean(window.PUTEVOY_SUPABASE?.url && window.PUTEVOY_SUPABASE?.publishableKey),
    supabaseGlobalLoaded: typeof window.supabase?.createClient === "function",
    supabaseClientReady: typeof supabaseClient !== "undefined" && Boolean(supabaseClient),
    authHandlerReady: typeof openAuthModal === "function"
  }));
  assert.ok(runtime.supabaseClientReady,
    `Atlas Supabase client did not initialize in the browser: ${JSON.stringify(runtime)}`);
  await page.locator("#authGateLogin").click();
  const emailField = page.locator("#authEmail");
  const formOpened = await emailField.waitFor({ state: "visible", timeout: 10000 }).then(() => true).catch(() => false);
  if (!formOpened) {
    const diagnostic = await page.evaluate(() => ({
      modalExists: Boolean(document.getElementById("adminModal")),
      modalVisible: document.getElementById("adminModal")?.getAttribute("aria-hidden") === "false",
      modalTitle: document.getElementById("adminModalTitle")?.textContent || "",
      modalBody: document.getElementById("adminModalBody")?.innerText?.slice(0, 500) || "",
      authEmailExists: Boolean(document.getElementById("authEmail")),
      authGateVisible: document.getElementById("authGate")?.getAttribute("aria-hidden") === "false",
      supabaseClientReady: typeof supabaseClient !== "undefined" && Boolean(supabaseClient)
    }));
    throw new Error(`Atlas login form did not open after clicking its login button: ${JSON.stringify(diagnostic)}`);
  }
  await emailField.fill(email);
  await page.locator("#authPassword").fill(password);
  await page.locator("#authSubmit").click();

  try {
    await page.waitForFunction(expectedId => (
      typeof currentUser !== "undefined"
      && currentUser?.id === expectedId
      && editorAuthorized === true
      && cloudReady === true
    ), userId, { timeout: 30000 });
  } catch (error) {
    const diagnostic = await page.evaluate(() => ({
      currentUserId: typeof currentUser !== "undefined" ? currentUser?.id || null : "undefined",
      editorAuthorized: typeof editorAuthorized !== "undefined" ? editorAuthorized : null,
      isAdmin: typeof isAdmin !== "undefined" ? isAdmin : null,
      cloudReady: typeof cloudReady !== "undefined" ? cloudReady : null,
      accessStatus: typeof mapAccessStatus !== "undefined" ? mapAccessStatus : null,
      role: typeof currentRole !== "undefined" ? currentRole : null,
      authNotice: document.getElementById("authNotice")?.textContent || "",
      syncStatus: document.getElementById("syncStatus")?.textContent || ""
    }));
    throw new Error(`Atlas browser sign-in did not establish editor access: ${JSON.stringify(diagnostic)}; ${error.message}`);
  }

  if (expectOwner) {
    await page.locator("#adminToggle").click();
    try {
      await page.waitForFunction(() => isAdmin === true, null, { timeout: 10000 });
    } catch (error) {
      const diagnostic = await page.evaluate(() => ({
        currentUserId: typeof currentUser !== "undefined" ? currentUser?.id || null : "undefined",
        editorAuthorized: typeof editorAuthorized !== "undefined" ? editorAuthorized : null,
        isAdmin: typeof isAdmin !== "undefined" ? isAdmin : null,
        currentRole: typeof currentRole !== "undefined" ? currentRole : null,
        adminToggleHidden: document.getElementById("adminToggle")?.hidden,
        adminToggleText: document.getElementById("adminToggle")?.textContent || "",
        authNotice: document.getElementById("authNotice")?.textContent || "",
        syncStatus: document.getElementById("syncStatus")?.textContent || ""
      }));
      throw new Error(`Atlas owner admin mode did not activate: ${JSON.stringify(diagnostic)}; ${error.message}`);
    }
  } else {
    try {
      await page.waitForFunction(() => editorAuthorized === true && isAdmin === false && currentRole === "editor", null, { timeout: 10000 });
    } catch (error) {
      const diagnostic = await page.evaluate(() => ({
        currentUserId: typeof currentUser !== "undefined" ? currentUser?.id || null : "undefined",
        editorAuthorized: typeof editorAuthorized !== "undefined" ? editorAuthorized : null,
        isAdmin: typeof isAdmin !== "undefined" ? isAdmin : null,
        currentRole: typeof currentRole !== "undefined" ? currentRole : null,
        mapApproved: typeof mapApproved !== "undefined" ? mapApproved : null,
        cloudReady: typeof cloudReady !== "undefined" ? cloudReady : null,
        authNotice: document.getElementById("authNotice")?.textContent || "",
        syncStatus: document.getElementById("syncStatus")?.textContent || ""
      }));
      throw new Error(`Atlas editor role state is unexpected: ${JSON.stringify(diagnostic)}; ${error.message}`);
    }
  }
}

async function signInAsRegisteredUser(page, userId, email) {
  await page.goto("http://127.0.0.1:8000/", { waitUntil: "domcontentloaded" });
  await page.locator("#authGateLogin").waitFor({ state: "visible", timeout: 20000 });
  await page.locator("#authGateLogin").click();
  await page.locator("#authEmail").fill(email);
  await page.locator("#authPassword").fill(password);
  await page.locator("#authSubmit").click();
  await page.waitForFunction(expectedId => (
    typeof currentUser !== "undefined"
    && currentUser?.id === expectedId
    && mapApproved === true
    && editorAuthorized === false
    && cloudReady === true
    && Boolean(currentProfile?.nickname)
  ), userId, { timeout: 30000 });
}

async function editMapField(page, field, value) {
  return page.evaluate(async ({ field, value }) => {
    if (!editorAuthorized || !isAdmin || !cloudReady) {
      throw new Error("Editor is not ready to save map changes");
    }
    const point = rawPoints.find(item => item.id === "ci-point");
    if (!point) throw new Error("The shared CI point is missing in the browser map");
    point[field] = value;
    saveLocalState();
    clearTimeout(cloudSaveTimer);
    cloudSaveTimer = null;
    return await saveCloudState();
  }, { field, value });
}

async function readBrowserPoint(page) {
  return page.evaluate(() => {
    const point = rawPoints.find(item => item.id === "ci-point");
    return point ? { name: point.name, desc: point.desc, isAdmin, editorAuthorized } : null;
  });
}

try {
  const userIds = await Promise.all([
    createConfirmedUser(ownerEmail),
    createConfirmedUser(editorEmail),
    createConfirmedUser(contributorEmail)
  ]);
  [ownerId, editorId, contributorId] = userIds;

  const { error: ownerRoleError } = await admin
    .from("map_editors")
    .insert({ user_id: ownerId, role: "owner" });
  assert.ifError(ownerRoleError);

  const { error: approvalError } = await admin
    .from("map_access_requests")
    .upsert({
      user_id: editorId,
      status: "approved",
      reviewed_at: new Date().toISOString(),
      reviewed_by: ownerId
    });
  assert.ifError(approvalError);

  const { error: editorRoleError } = await admin
    .from("map_editors")
    .insert({ user_id: editorId, role: "editor" });
  assert.ifError(editorRoleError);

  const { error: contributorApprovalError } = await admin
    .from("map_access_requests")
    .upsert({
      user_id: contributorId,
      status: "approved",
      reviewed_at: new Date().toISOString(),
      reviewed_by: ownerId
    });
  assert.ifError(contributorApprovalError);

  const { error: profilesError } = await admin.from("map_profiles").upsert([
    { user_id: ownerId, nickname: ownerNickname },
    { user_id: editorId, nickname: editorNickname },
    { user_id: contributorId, nickname: contributorNickname }
  ], { onConflict: "user_id" });
  assert.ifError(profilesError);

  const initialPayload = {
    format: "putevoy-atlas-state-v1",
    points: [{
      id: "ci-point",
      name: "Browser baseline name",
      desc: "Browser baseline description",
      category: "medical",
      x: 40,
      y: 40,
      loot: []
    }, {
      id: "ci-point-second",
      name: "Second browser point",
      desc: "Second baseline description",
      category: "medical",
      x: 45,
      y: 45,
      loot: []
    }],
    categoryOrder: ["medical", "resources"],
    categoryMeta: { medical: { title: "Medical", icon: "icons/medicine.png" }, resources: { title: "Resources" } },
    lootCatalog: ["Browser saved ore"],
    categoryFolders: [{ id: "folder-ci", name: "Browser CI folder" }],
    categoryFolderAssignments: { medical: "folder-ci" },
    changeLog: [],
    mapBackground: null
  };
  const { error: stateError } = await admin.from("map_state").upsert({
    id: "main",
    payload: initialPayload,
    revision: 1
  });
  assert.ifError(stateError);

  server.listen(8000, "127.0.0.1");
  await waitFor("the local Atlas web server", async () => {
    const response = await fetch("http://127.0.0.1:8000/");
    return response.ok;
  });

  browser = await chromium.launch({ headless: true });
  const ownerContext = await browser.newContext();
  const editorContext = await browser.newContext();
  const contributorContext = await browser.newContext();
  ownerPage = await ownerContext.newPage();
  editorPage = await editorContext.newPage();
  contributorPage = await contributorContext.newPage();

  const pageErrors = [];
  ownerPage.on("pageerror", error => pageErrors.push(`owner: ${error.message}`));
  editorPage.on("pageerror", error => pageErrors.push(`editor: ${error.message}`));
  contributorPage.on("pageerror", error => pageErrors.push(`contributor: ${error.message}`));

  await Promise.all([
    signInAsEditor(ownerPage, ownerId, ownerEmail, true),
    signInAsEditor(editorPage, editorId, editorEmail, false),
    signInAsRegisteredUser(contributorPage, contributorId, contributorEmail)
  ]);

  // New map zones must require a normal map category, save that link, and
  // follow the same category toggle as point markers.
  await ownerPage.evaluate(() => {
    zoneDrawMode = true;
    zoneDraftPoints = [{ x: 20, y: 20 }, { x: 32, y: 20 }, { x: 32, y: 34 }];
    finishZoneDrawing();
  });
  await ownerPage.locator("#zoneName").fill("Browser category-linked zone");
  await ownerPage.locator("#zoneDescription").fill("Zone category filter smoke test");
  await ownerPage.locator("#zoneMapCategory").selectOption("resources");
  await ownerPage.locator("#zoneSaveBtn").click();
  const createdZone = await waitFor("new zone saved with the chosen map category", async () => {
    const { data, error } = await admin.from("map_zones").select("payload").eq("id", "main").maybeSingle();
    assert.ifError(error);
    return data?.payload?.zones?.find(zone => zone.name === "Browser category-linked zone" && zone.categoryId === "resources") || null;
  });
  assert.equal(createdZone.categoryId, "resources");
  await ownerPage.waitForFunction(() => zoneLayer.getLayers().length === 0, null, { timeout: 10000 });
  await ownerPage.locator('input[type="checkbox"][data-cat="resources"]').check();
  await ownerPage.waitForFunction(() => zoneLayer.getLayers().length === 1, null, { timeout: 10000 });
  await ownerPage.locator('input[type="checkbox"][data-cat="resources"]').uncheck();
  await ownerPage.waitForFunction(() => zoneLayer.getLayers().length === 0, null, { timeout: 10000 });

  await ownerPage.evaluate(() => openZonesManager());
  await ownerPage.locator(`[data-zone-edit="${createdZone.id}"]`).click();
  await ownerPage.locator("#zoneEditMapCategory").selectOption("medical");
  await ownerPage.locator("#zoneEditSaveBtn").click();
  const editedZone = await waitFor("zone category reassignment saved", async () => {
    const { data, error } = await admin.from("map_zones").select("payload").eq("id", "main").maybeSingle();
    assert.ifError(error);
    return data?.payload?.zones?.find(zone => zone.id === createdZone.id && zone.categoryId === "medical") || null;
  });
  assert.equal(editedZone.categoryId, "medical");
  await ownerPage.waitForFunction(() => zoneLayer.getLayers().length === 1, null, { timeout: 10000 });

  // Zone groups inherit shared category, color, icon mode and resource metadata.
  await ownerPage.evaluate(() => openZonesManager());
  await ownerPage.locator("#zoneGroupCreateBtn").click();
  await ownerPage.locator("#zoneGroupName").fill("Browser scanner group");
  await ownerPage.locator("#zoneGroupCategory").selectOption("medical");
  await ownerPage.locator("#zoneGroupColor").fill("#7a55cc");
  await ownerPage.locator("#zoneGroupIconMode").selectOption("category");
  await ownerPage.locator("#zoneGroupDescription").fill("Shared scanner field description");
  await ownerPage.locator("#zoneGroupResources").fill("Обсидиан\nЖелезо");
  await ownerPage.locator("#zoneGroupEditorNotes").fill("Only visible to map editors");
  await ownerPage.locator("#zoneGroupSaveBtn").click();
  const createdGroup = await waitFor("zone group saved with resource metadata", async () => {
    const { data, error } = await admin.from("map_zones").select("payload").eq("id", "main").maybeSingle();
    assert.ifError(error);
    return data?.payload?.groups?.find(group => group.name === "Browser scanner group" && group.resources?.includes("Обсидиан")) || null;
  });
  assert.equal(createdGroup.categoryId, "medical");
  assert.equal(createdGroup.color, "#7a55cc");
  assert.deepEqual(createdGroup.resources, ["Обсидиан", "Железо"]);
  assert.equal(createdGroup.editorNotes, "Only visible to map editors");
  const autoAssignedZone = await waitFor("all free zones of the selected category auto-assigned to the new group", async () => {
    const { data, error } = await admin.from("map_zones").select("payload").eq("id", "main").maybeSingle();
    assert.ifError(error);
    return data?.payload?.zones?.find(zone => zone.id === createdZone.id && zone.groupId === createdGroup.id) || null;
  });
  assert.equal(autoAssignedZone.categoryId, "medical");

  await ownerPage.evaluate(() => openZonesManager());
  await ownerPage.locator(`[data-zone-edit="${createdZone.id}"]`).click();
  await ownerPage.locator("#zoneEditGroup").selectOption(createdGroup.id);
  await ownerPage.locator("#zoneEditResources").fill("Медь\nРедкий кристалл");
  await ownerPage.locator("#zoneEditEditorNotes").fill("Per-zone editor note");
  await ownerPage.locator("#zoneEditSaveBtn").click();
  const groupedZone = await waitFor("existing zone linked to a zone group", async () => {
    const { data, error } = await admin.from("map_zones").select("payload").eq("id", "main").maybeSingle();
    assert.ifError(error);
    return data?.payload?.zones?.find(zone =>
      zone.id === createdZone.id &&
      zone.groupId === createdGroup.id &&
      JSON.stringify(zone.resources || []) === JSON.stringify(["Медь", "Редкий кристалл"]) &&
      zone.editorNotes === "Per-zone editor note"
    ) || null;
  });
  assert.equal(groupedZone.categoryId, "medical");
  assert.deepEqual(groupedZone.resources, ["Медь", "Редкий кристалл"]);
  assert.equal(groupedZone.editorNotes, "Per-zone editor note");
  await ownerPage.waitForFunction(zoneId => {
    const layer = zonePolygonLayers.get(zoneId);
    const polygon = layer?.getLayers?.().find(item => item instanceof L.Polygon);
    return zoneLayer.getLayers().length === 1 && polygon?.getPopup?.()?.getContent?.().includes("Медь");
  }, createdZone.id, { timeout: 10000 });
  const groupedAppearance = await ownerPage.evaluate(zoneId => {
    const layer = zonePolygonLayers.get(zoneId);
    const layers = layer?.getLayers?.() || [];
    const polygon = layers.find(item => item instanceof L.Polygon);
    const iconMarker = layers.find(item => item instanceof L.Marker);
    return {
      topLevelLayers: zoneLayer.getLayers().length,
      color: polygon?.options?.fillColor,
      inheritedIcon: iconMarker?.options?.icon?.options?.html || "",
      popup: polygon?.getPopup()?.getContent() || ""
    };
  }, createdZone.id);
  assert.equal(groupedAppearance.topLevelLayers, 1);
  assert.equal(groupedAppearance.color, "#7a55cc");
  assert.match(groupedAppearance.inheritedIcon, /icons\/medicine\.png/);
  assert.match(groupedAppearance.popup, /Обсидиан/);
  assert.match(groupedAppearance.popup, /Медь/);
  assert.match(groupedAppearance.popup, /Browser category-linked zone/);
  assert.doesNotMatch(groupedAppearance.popup, /Browser scanner group|Medical/);

  // Zone folders can be collapsed and expanded without losing their contents.
  await ownerPage.evaluate(() => openZonesManager());
  await ownerPage.locator(`[data-zone-group-collapse="${createdGroup.id}"]`).click();
  assert.equal(await ownerPage.locator(".zoneGroupCard__body").first().evaluate(element => element.hidden), true);
  await ownerPage.locator(`[data-zone-group-collapse="${createdGroup.id}"]`).click();
  assert.equal(await ownerPage.locator(".zoneGroupCard__body").first().evaluate(element => element.hidden), false);
  await ownerPage.evaluate(() => closeModal());

  await ownerPage.locator('input[type="checkbox"][data-cat="medical"]').uncheck();
  await ownerPage.waitForFunction(() => zoneLayer.getLayers().length === 0, null, { timeout: 10000 });
  await ownerPage.locator('input[type="checkbox"][data-cat="medical"]').check();
  await ownerPage.waitForFunction(() => zoneLayer.getLayers().length === 1, null, { timeout: 10000 });

  // Moving the folder translates every polygon while keeping their relative layout.
  const beforeGroupMove = (await admin.from("map_zones").select("payload").eq("id", "main").single());
  assert.ifError(beforeGroupMove.error);
  const oldFirstPoint = beforeGroupMove.data.payload.zones.find(zone => zone.id === createdZone.id).points[0];
  await ownerPage.evaluate(groupId => {
    startZoneGroupTransform(groupId, "move");
    const handle = zoneEditHandlesLayer.getLayers()[0];
    const current = handle.getLatLng();
    handle.setLatLng([current.lat + 3, current.lng + 5]);
    handle.fire("drag", { target: handle });
    finishZoneDrawing();
  }, createdGroup.id);
  const movedZonePayload = await waitFor("group move persisted", async () => {
    const { data, error } = await admin.from("map_zones").select("payload").eq("id", "main").maybeSingle();
    assert.ifError(error);
    const zone = data?.payload?.zones?.find(item => item.id === createdZone.id);
    return zone && Math.abs(zone.points[0].x - (oldFirstPoint.x + 5)) < 0.02 && Math.abs(zone.points[0].y - (oldFirstPoint.y + 3)) < 0.02 ? zone : null;
  });
  assert.ok(movedZonePayload);

  // Scaling a folder changes all its polygon dimensions around the shared center.
  const beforeScale = movedZonePayload.points;
  await ownerPage.evaluate(groupId => {
    startZoneGroupTransform(groupId, "scale");
    const handle = zoneEditHandlesLayer.getLayers()[0];
    const current = handle.getLatLng();
    handle.setLatLng([current.lat + 4, current.lng + 4]);
    handle.fire("drag", { target: handle });
    finishZoneDrawing();
  }, createdGroup.id);
  const scaledZone = await waitFor("group scale persisted", async () => {
    const { data, error } = await admin.from("map_zones").select("payload").eq("id", "main").maybeSingle();
    assert.ifError(error);
    const zone = data?.payload?.zones?.find(item => item.id === createdZone.id);
    return zone && (Math.abs(zone.points[1].x - beforeScale[1].x) > 0.1 || Math.abs(zone.points[2].y - beforeScale[2].y) > 0.1) ? zone : null;
  });
  assert.ok(scaledZone);
  await ownerPage.waitForFunction(() => zoneLayer.getLayers().length === 1, null, { timeout: 10000 });

  // The actual right-click menu exposes single-zone move, resize and append-point tools.
  await ownerPage.evaluate(zoneId => {
    const layer = zonePolygonLayers.get(zoneId);
    const polygon = layer?.getLayers?.().find(item => item instanceof L.Polygon);
    polygon.fire("contextmenu", {
      originalEvent: new MouseEvent("contextmenu", { bubbles: true, cancelable: true })
    });
  }, createdZone.id);
  await ownerPage.locator("#zoneContextMoveBtn").click();
  const beforeSingleMove = (await admin.from("map_zones").select("payload").eq("id", "main").single());
  assert.ifError(beforeSingleMove.error);
  const oldSingleMovePoint = beforeSingleMove.data.payload.zones.find(zone => zone.id === createdZone.id).points[0];
  await ownerPage.evaluate(() => {
    const handle = zoneEditHandlesLayer.getLayers()[0];
    const current = handle.getLatLng();
    handle.setLatLng([current.lat + 2, current.lng + 3]);
    handle.fire("drag", { target: handle });
    finishZoneDrawing();
  });
  const singleMovedZone = await waitFor("right-click move persisted for a single zone", async () => {
    const { data, error } = await admin.from("map_zones").select("payload").eq("id", "main").maybeSingle();
    assert.ifError(error);
    const zone = data?.payload?.zones?.find(item => item.id === createdZone.id);
    return zone && Math.abs(zone.points[0].x - (oldSingleMovePoint.x + 3)) < 0.02 && Math.abs(zone.points[0].y - (oldSingleMovePoint.y + 2)) < 0.02 ? zone : null;
  });
  assert.ok(singleMovedZone);

  await ownerPage.evaluate(zoneId => {
    const polygon = zonePolygonLayers.get(zoneId)?.getLayers?.().find(item => item instanceof L.Polygon);
    polygon.fire("contextmenu", { originalEvent: new MouseEvent("contextmenu", { bubbles: true, cancelable: true }) });
  }, createdZone.id);
  await ownerPage.locator("#zoneContextScaleBtn").click();
  const beforeSingleScale = singleMovedZone.points;
  await ownerPage.evaluate(() => {
    const handle = zoneEditHandlesLayer.getLayers()[0];
    const current = handle.getLatLng();
    handle.setLatLng([current.lat + 5, current.lng + 5]);
    handle.fire("drag", { target: handle });
    finishZoneDrawing();
  });
  const singleScaledZone = await waitFor("right-click resize persisted for a single zone", async () => {
    const { data, error } = await admin.from("map_zones").select("payload").eq("id", "main").maybeSingle();
    assert.ifError(error);
    const zone = data?.payload?.zones?.find(item => item.id === createdZone.id);
    return zone && zone.points.some((point, index) =>
      Math.abs(point.x - beforeSingleScale[index].x) > 0.1 || Math.abs(point.y - beforeSingleScale[index].y) > 0.1
    ) ? zone : null;
  });
  assert.ok(singleScaledZone);

  await ownerPage.evaluate(zoneId => {
    const polygon = zonePolygonLayers.get(zoneId)?.getLayers?.().find(item => item instanceof L.Polygon);
    polygon.fire("contextmenu", { originalEvent: new MouseEvent("contextmenu", { bubbles: true, cancelable: true }) });
  }, createdZone.id);
  await ownerPage.locator("#zoneContextAppendBtn").click();
  const appendPoint = {
    x: (singleScaledZone.points[0].x + singleScaledZone.points[1].x) / 2,
    y: (singleScaledZone.points[0].y + singleScaledZone.points[1].y) / 2 + 0.3
  };
  await ownerPage.evaluate(point => {
    map.fire("click", { latlng: L.latLng(point.y, point.x) });
    finishZoneDrawing();
  }, appendPoint);
  const appendedZone = await waitFor("right-click append point persisted on a single zone", async () => {
    const { data, error } = await admin.from("map_zones").select("payload").eq("id", "main").maybeSingle();
    assert.ifError(error);
    const zone = data?.payload?.zones?.find(item => item.id === createdZone.id);
    return zone?.points?.length === singleScaledZone.points.length + 1 ? zone : null;
  });
  assert.ok(appendedZone);
  assert.equal(appendedZone.points.some(point => Math.abs(point.x - appendPoint.x) < 0.02 && Math.abs(point.y - appendPoint.y) < 0.02), true);

  // Redrawing replaces only the selected polygon's geometry, not its group or metadata.
  await ownerPage.evaluate(() => openZonesManager());
  await ownerPage.locator(`[data-zone-edit="${createdZone.id}"]`).click();
  await ownerPage.locator("#zoneEditRedrawBtn").click();
  await ownerPage.evaluate(() => {
    zoneDraftPoints = [{ x: 70, y: 70 }, { x: 82, y: 70 }, { x: 82, y: 84 }];
    finishZoneDrawing();
  });
  await waitFor("redrawn zone geometry persisted", async () => {
    const { data, error } = await admin.from("map_zones").select("payload").eq("id", "main").maybeSingle();
    assert.ifError(error);
    const zone = data?.payload?.zones?.find(item => item.id === createdZone.id && item.groupId === createdGroup.id);
    return zone?.points?.[0]?.x === 70 && zone?.points?.[0]?.y === 70 ? zone : null;
  });

  await Promise.all([
    ownerPage.evaluate(() => openPointEditor("ci-point")),
    editorPage.evaluate(() => openPointEditor("ci-point"))
  ]);
  await Promise.all([
    ownerPage.locator("#pName").fill("Owner browser edit"),
    editorPage.locator("#pDesc").fill("Editor browser edit")
  ]);

  await Promise.all([
    ownerPage.locator("#pSaveBtn").click(),
    editorPage.locator("#pSaveBtn").click()
  ]);

  const mergedState = await waitFor("both browser edits to merge in the shared map", async () => {
    const state = await readMapState();
    const point = state.payload.points.find(item => item.id === "ci-point");
    return point?.name === "Owner browser edit" && point?.desc === "Editor browser edit"
      ? state
      : null;
  }, 20000);
  assert.equal(mergedState.payload.points[0].name, "Owner browser edit");
  assert.equal(mergedState.payload.points[0].desc, "Editor browser edit");
  await ownerPage.waitForFunction(() => document.getElementById("globalSaveProgress")?.classList.contains("globalSaveProgress--success"));
  assert.equal(await ownerPage.locator("#globalSaveProgress").evaluate(element => getComputedStyle(element).pointerEvents), "none",
    "A completed success notification must not intercept clicks on editor controls");

  await Promise.all([
    ownerPage.waitForFunction(() => {
      const point = rawPoints.find(item => item.id === "ci-point");
      return point?.desc === "Editor browser edit";
    }, null, { timeout: 15000 }),
    editorPage.waitForFunction(() => {
      const point = rawPoints.find(item => item.id === "ci-point");
      return point?.name === "Owner browser edit";
    }, null, { timeout: 15000 })
  ]);

  await waitFor("browser operation queues to clear", async () => {
    const [ownerQueue, editorQueue] = await Promise.all([
      ownerPage.evaluate(() => readMapOperationQueue().length),
      editorPage.evaluate(() => readMapOperationQueue().length)
    ]);
    return ownerQueue === 0 && editorQueue === 0;
  });

  // Two different point editors can be saved back-to-back while the first
  // network request is still in flight. Hold the first RPC, save the second
  // point, then release the first request and require both descriptions on the
  // server. This reproduces the rapid consecutive-save case from production.
  await ownerPage.evaluate(() => {
    const originalRpc = supabaseClient.rpc.bind(supabaseClient);
    window.__firstMapSaveRpcStarted = false;
    let releaseFirstRpc;
    window.__releaseFirstMapSaveRpc = () => releaseFirstRpc?.();
    let holdFirst = true;
    supabaseClient.rpc = async (...args) => {
      if (holdFirst && args[0] === "apply_map_operations") {
        holdFirst = false;
        window.__firstMapSaveRpcStarted = true;
        await new Promise(resolve => { releaseFirstRpc = resolve; });
      }
      return originalRpc(...args);
    };
  });
  await ownerPage.evaluate(() => openPointEditor("ci-point"));
  await ownerPage.locator("#pDesc").fill("First rapid description");
  await ownerPage.locator("#pSaveBtn").click();
  await ownerPage.waitForFunction(() => window.__firstMapSaveRpcStarted === true, null, { timeout: 10000 });
  assert.equal(await ownerPage.locator("#globalSaveProgress").evaluate(element => getComputedStyle(element).pointerEvents), "none",
    "An in-progress save notification must not block a second editor save");

  await ownerPage.evaluate(() => openPointEditor("ci-point-second"));
  await ownerPage.locator("#pDesc").fill("Second rapid description");
  await ownerPage.locator("#pSaveBtn").click();
  await ownerPage.evaluate(() => window.__releaseFirstMapSaveRpc?.());

  const rapidSaveState = await waitFor("both consecutive point saves to reach the shared map", async () => {
    const state = await readMapState();
    const first = state.payload.points.find(item => item.id === "ci-point");
    const second = state.payload.points.find(item => item.id === "ci-point-second");
    return first?.desc === "First rapid description" && second?.desc === "Second rapid description"
      ? state
      : null;
  }, 20000);
  assert.equal(rapidSaveState.payload.points.find(item => item.id === "ci-point").desc, "First rapid description");
  assert.equal(rapidSaveState.payload.points.find(item => item.id === "ci-point-second").desc, "Second rapid description");
  await waitFor("the consecutive-save operation queue to clear", async () =>
    ownerPage.evaluate(() => readMapOperationQueue().length === 0)
  );

  // A contributor can reposition a new marker before submitting its proposal.
  const newMarkerName = `Browser positioned marker ${runId.slice(0, 8)}`;
  const newMarkerIcon = `custom-icon:ci-proposal-specific-${runId.slice(0, 8)}`;
  await contributorPage.evaluate(({ name, markerIcon }) => {
    openProposalForm("add", {
      coordinates: { x: 90, y: 80 },
      category: "medical",
      markerType: { name, icon: markerIcon, loot: [] }
    });
  }, { name: newMarkerName, markerIcon: newMarkerIcon });
  await contributorPage.locator("#proposalMoveBtn").waitFor({ state: "visible", timeout: 10000 });
  await contributorPage.locator("#proposalMoveBtn").click();
  await contributorPage.locator("#proposalMoveMode").waitFor({ state: "visible", timeout: 5000 });
  await contributorPage.evaluate(() => {
    if (!proposalMoveMarker) throw new Error("New marker move mode did not create a draggable marker");
    proposalMoveMarker.setLatLng([123.45, 234.56]);
    proposalMoveMarker.fire("dragend");
  });
  await contributorPage.locator("#proposalMoveMode").waitFor({ state: "visible", timeout: 5000 });
  assert.equal(await contributorPage.locator("#proposalName").count(), 0,
    "Dropping the marker must not reopen the proposal form automatically");
  await contributorPage.locator("#proposalMoveCancel").click();
  await contributorPage.locator("#proposalName").waitFor({ state: "visible", timeout: 5000 });
  assert.equal(await contributorPage.locator("#proposalName").inputValue(), newMarkerName,
    "The new marker name must survive the move flow");
  assert.equal(await contributorPage.locator("#proposalPositionLabel").innerText(), "Новое место выбрано на карте");
  await contributorPage.locator("#proposalDescription").fill("Positioned by contributor before submission");
  await contributorPage.locator("#proposalSubmitBtn").click();
  const addProposal = await waitFor("the positioned new-marker proposal to be stored", async () => {
    const { data, error } = await admin.from("map_proposals")
      .select("id,kind,name,x,y,status,user_id,marker_icon")
      .eq("kind", "add")
      .eq("name", newMarkerName)
      .eq("status", "pending")
      .limit(1)
      .maybeSingle();
    assert.ifError(error);
    return data || null;
  });
  assert.equal(addProposal.user_id, contributorId);
  assert.equal(addProposal.marker_icon, newMarkerIcon, "The new marker proposal must retain its individual marker icon");
  assert.equal(addProposal.x, 234.56);
  assert.equal(addProposal.y, 123.45);
  assert.ok(!(await readMapState()).payload.points.some(point => point.name === newMarkerName),
    "A new marker proposal must not modify the public map before owner approval");

  // Leaflet CRS.Simple stores Y upward, while image pixel rows run downward.
  // Also force a different category icon to ensure the marker's own icon wins.
  const overviewPlacement = await ownerPage.evaluate(async proposal => {
    const previousCategoryMeta = categoryMeta[proposal.category] ? { ...categoryMeta[proposal.category] } : null;
    categoryMeta[proposal.category] = { ...(categoryMeta[proposal.category] || {}), icon: "category-icon:ci-preview-fallback" };
    try {
      await renderProposalModal("inbox");
      const detail = document.querySelector(`[data-proposal-preview="${proposal.id}"]`);
      const overview = detail?.parentElement?.querySelector(".proposalMapPreview__overviewStage");
      const marker = overview?.querySelector(".proposalMapPreview__overviewMarker--new");
      const detailMarker = detail?.querySelector(".proposalMapPreview__marker--new");
      const detailIcon = detailMarker?.querySelector("img");
      if (!marker || !detailMarker || !detailIcon) {
        throw new Error("New marker preview did not render overview, detail marker, and individual icon");
      }
      const width = Math.max(220, detail.clientWidth || 320);
      const height = Math.max(130, detail.clientHeight || 156);
      const scale = Math.max(0.015, Math.min(0.42, (width - 72) / 520, (height - 62) / 260));
      const backgroundPosition = detail.style.backgroundPosition.split(/\s+/);
      return {
        left: Number.parseFloat(marker.style.left),
        top: Number.parseFloat(marker.style.top),
        expectedLeft: Number(proposal.x) / IMG_W * 100,
        expectedTop: (IMG_H - Number(proposal.y)) / IMG_H * 100,
        detailMarkerTop: Number.parseFloat(detailMarker.style.top),
        expectedDetailMarkerTop: height / 2,
        detailBackgroundY: Number.parseFloat(backgroundPosition[1]),
        expectedDetailBackgroundY: height / 2 - (IMG_H - Number(proposal.y)) * scale,
        actualMarkerIcon: detailIcon.getAttribute("src"),
        expectedMarkerIcon: assetCache.get(proposal.marker_icon) || proposal.marker_icon
      };
    } finally {
      if (previousCategoryMeta) categoryMeta[proposal.category] = previousCategoryMeta;
      else delete categoryMeta[proposal.category];
      closeModal();
    }
  }, {
    id: addProposal.id, x: addProposal.x, y: addProposal.y,
    category: addProposal.category, marker_icon: addProposal.marker_icon
  });
  assert.ok(Math.abs(overviewPlacement.left - overviewPlacement.expectedLeft) < 0.001,
    "The proposal overview must show the marker at its true horizontal map coordinate");
  assert.ok(Math.abs(overviewPlacement.top - overviewPlacement.expectedTop) < 0.001,
    "The proposal overview must invert Leaflet Y into top-down image rows");
  assert.ok(Math.abs(overviewPlacement.detailMarkerTop - overviewPlacement.expectedDetailMarkerTop) < 0.01,
    "The detail marker must stay aligned with the selected map coordinate");
  assert.ok(Math.abs(overviewPlacement.detailBackgroundY - overviewPlacement.expectedDetailBackgroundY) < 0.1,
    "The zoomed map crop must be centered on the same geographic point using inverted image Y");
  assert.equal(overviewPlacement.actualMarkerIcon, overviewPlacement.expectedMarkerIcon,
    "A new marker proposal preview must use the marker-specific icon instead of the category icon");

  const movedPreviewPlacement = await ownerPage.evaluate(() => {
    const point = { id: "preview-before", x: 900, y: 1200, category: "medical" };
    const proposal = { kind: "edit", x: 1120, y: 1640, category: "medical" };
    const container = document.createElement("div");
    container.style.cssText = "position:fixed;left:-10000px;top:0;width:640px";
    container.innerHTML = `<div class="proposalMapPreview__overviewStage"></div><div class="proposalMapPreview__stage" data-proposal-preview="test-edit"></div>`;
    document.body.appendChild(container);
    mountProposalMapPreview(container, proposal, point);
    const overview = container.querySelector(".proposalMapPreview__overviewStage");
    const detail = container.querySelector(".proposalMapPreview__stage");
    const oldOverview = overview.querySelector(".proposalMapPreview__overviewMarker--old");
    const newOverview = overview.querySelector(".proposalMapPreview__overviewMarker--new");
    const oldDetail = detail.querySelector(".proposalMapPreview__marker--old");
    const newDetail = detail.querySelector(".proposalMapPreview__marker--new");
    const detailLine = detail.querySelector(".proposalMapPreview__connector line");
    const overviewLine = overview.querySelector(".proposalMapPreview__overviewConnector line");
    if (![oldOverview, newOverview, oldDetail, newDetail, detailLine, overviewLine].every(Boolean)) {
      throw new Error("Moved marker preview did not render both positions and connectors");
    }
    const width = Math.max(220, detail.clientWidth || 320);
    const height = Math.max(130, detail.clientHeight || 156);
    const worldY = (point.y + proposal.y) / 2;
    const scale = Math.max(0.015, Math.min(0.42, (width - 72) / Math.max(Math.abs(point.x - proposal.x), 520), (height - 62) / Math.max(Math.abs(point.y - proposal.y), 260)));
    const result = {
      oldOverviewTop: Number.parseFloat(oldOverview.style.top),
      expectedOldOverviewTop: (IMG_H - point.y) / IMG_H * 100,
      newOverviewTop: Number.parseFloat(newOverview.style.top),
      expectedNewOverviewTop: (IMG_H - proposal.y) / IMG_H * 100,
      oldDetailTop: Number.parseFloat(oldDetail.style.top),
      expectedOldDetailTop: height / 2 + (worldY - point.y) * scale,
      newDetailTop: Number.parseFloat(newDetail.style.top),
      expectedNewDetailTop: height / 2 + (worldY - proposal.y) * scale,
      detailLineY1: Number(detailLine.getAttribute("y1")),
      expectedDetailLineY1: height / 2 + (worldY - point.y) * scale,
      detailLineY2: Number(detailLine.getAttribute("y2")),
      expectedDetailLineY2: height / 2 + (worldY - proposal.y) * scale,
      overviewLineY1: Number(overviewLine.getAttribute("y1")),
      expectedOverviewLineY1: (IMG_H - point.y) / IMG_H * 100,
      overviewLineY2: Number(overviewLine.getAttribute("y2")),
      expectedOverviewLineY2: (IMG_H - proposal.y) / IMG_H * 100
    };
    container.remove();
    return result;
  });
  for (const [actualKey, expectedKey] of [
    ["oldOverviewTop", "expectedOldOverviewTop"], ["newOverviewTop", "expectedNewOverviewTop"],
    ["oldDetailTop", "expectedOldDetailTop"], ["newDetailTop", "expectedNewDetailTop"],
    ["detailLineY1", "expectedDetailLineY1"], ["detailLineY2", "expectedDetailLineY2"],
    ["overviewLineY1", "expectedOverviewLineY1"], ["overviewLineY2", "expectedOverviewLineY2"]
  ]) {
    assert.ok(Math.abs(movedPreviewPlacement[actualKey] - movedPreviewPlacement[expectedKey]) < 0.1,
      `Moved proposal preview Y transform mismatch: ${actualKey}`);
  }

  // Loot edits are part of the existing point-correction proposal.
  // There must not be a separate "suggest resource" action or proposal kind.
  await contributorPage.evaluate(() => {
    const point = rawPoints.find(item => item.id === "ci-point");
    if (!point) throw new Error("Contributor browser has not loaded the target point");
    if (!currentUser || !mapApproved || editorAuthorized || !currentProfile?.nickname) {
      throw new Error(`Contributor proposal permissions are not ready: ${JSON.stringify({
        user: Boolean(currentUser), mapApproved, editorAuthorized,
        nickname: currentProfile?.nickname || null, cloudReady
      })}`);
    }
    const popup = getPointPopupHtml(point);
    if (popup.includes('data-point-proposal="loot"') || popup.includes("Предложить ресурс")) {
      throw new Error("A separate loot proposal button is still present");
    }
    openProposalForm("edit", { point });
  });
  await contributorPage.locator("#proposalLootInput").waitFor({ state: "visible", timeout: 10000 });
  assert.equal(await contributorPage.locator("#proposalLootSuggestions").count(), 1,
    "The correction form must show the saved resource/item dropdown");
  await contributorPage.locator("#proposalLootInput").fill("Browser saved");
  await contributorPage.locator(".lootEntrySuggestion").first().waitFor({ state: "visible", timeout: 5000 });
  assert.equal((await contributorPage.locator(".lootEntrySuggestion").allTextContents()).join(" ").trim(), "Browser saved ore",
    "The dropdown must contain saved resource names only, without category labels");
  // The suggestion list is intentionally rebuilt on input/blur. Dispatch
  // the delegated click directly so this test checks selection behavior,
  // rather than racing Playwright's pointer sequence against a detached node.
  await contributorPage.locator(".lootEntrySuggestion").first().evaluate(element => {
    element.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
  });
  await contributorPage.locator("#proposalLootInput").fill("Browser suggested ore");
  await contributorPage.locator("#proposalLootAddBtn").click();
  await contributorPage.locator("#proposalSubmitBtn").click();
  await contributorPage.waitForTimeout(1500);
  const proposalSubmissionDiagnostic = await contributorPage.evaluate(() => ({
    notice: document.getElementById("proposalFormNotice")?.textContent || "",
    modalTitle: document.getElementById("adminModalTitle")?.textContent || "",
    lootItems: document.querySelectorAll("#proposalLootList .lootChip").length,
    inputValue: document.getElementById("proposalLootInput")?.value || "",
    userId: currentUser?.id || null,
    profileNickname: currentProfile?.nickname || null
  }));
  if (proposalSubmissionDiagnostic.notice.startsWith("Не удалось")) {
    throw new Error(`Browser correction submission failed: ${JSON.stringify(proposalSubmissionDiagnostic)}`);
  }
  const editProposal = await waitFor("the registered user's point correction with its proposed loot list to be stored", async () => {
    const { data, error } = await admin.from("map_proposals")
      .select("id,kind,point_id,name,status,loot_items")
      .eq("kind", "edit")
      .eq("point_id", "ci-point")
      .eq("status", "pending")
      .order("created_at", { ascending: false })
      .limit(10);
    assert.ifError(error);
    return data?.find(item => Array.isArray(item.loot_items) && item.loot_items.includes("Browser suggested ore")) || null;
  }, 15000);
  assert.equal(editProposal.status, "pending");
  assert.ok(editProposal.loot_items.includes("Browser suggested ore"));
  assert.ok(!(await readMapState()).payload.points.find(item => item.id === "ci-point")?.loot?.includes("Browser suggested ore"),
    "A correction proposal must not modify the public map before owner approval");

  const revisionBeforeProposalApproval = (await readMapState()).revision;
  await ownerPage.evaluate(() => renderProposalModal("inbox"));
  const approveEdit = ownerPage.locator(`[data-proposal-review="approved"][data-proposal-id="${editProposal.id}"]`);
  await approveEdit.waitFor({ state: "visible", timeout: 10000 });
  ownerPage.once("dialog", dialog => dialog.accept());
  await approveEdit.click();
  const lootApprovedState = await waitFor("owner approval to apply the loot list from the point correction", async () => {
    const state = await readMapState();
    return state.payload.points.find(item => item.id === "ci-point")?.loot?.includes("Browser suggested ore")
      ? state
      : null;
  }, 20000);
  assert.ok(lootApprovedState.payload.points.find(item => item.id === "ci-point").loot.includes("Browser suggested ore"));
  assert.ok(lootApprovedState.revision > revisionBeforeProposalApproval,
    "Approving a point proposal must increment map_state.revision so stale editor saves cannot overwrite it");
  const { data: leaderboardRows, error: leaderboardError } = await admin.rpc("get_contributor_leaderboard");
  assert.ifError(leaderboardError);
  const contributorRanking = leaderboardRows.find(row => row.nickname === contributorNickname);
  assert.ok(contributorRanking, "An author with an accepted edit proposal must appear in the contributor leaderboard");
  assert.ok(Number(contributorRanking.accepted_count) >= 1, "The accepted proposal must count toward the author's score");
  try {
    await contributorPage.waitForFunction(() =>
      rawPoints.find(item => item.id === "ci-point")?.loot?.includes("Browser suggested ore"),
    null, { timeout: 15000 });
  } catch (error) {
    const syncDiagnostic = await contributorPage.evaluate(async () => {
      const { data, error: stateError } = await supabaseClient.from("map_state").select("payload,revision").eq("id", "main").single();
      const localPoint = rawPoints.find(item => item.id === "ci-point");
      const basePoint = cloudSyncedPayload?.points?.find(item => item.id === "ci-point");
      const serverPoint = data?.payload?.points?.find(item => item.id === "ci-point");
      return {
        userId: currentUser?.id || null,
        role: currentRole,
        mapApproved,
        editorAuthorized,
        cloudReady,
        realtimeUserId,
        channelState: realtimeChannel?.state || null,
        mapRevision,
        serverRevision: data?.revision ?? null,
        stateError: stateError?.message || null,
        localLoot: localPoint?.loot || null,
        baseLoot: basePoint?.loot || null,
        serverLoot: serverPoint?.loot || null,
        queueLength: readMapOperationQueue().length,
        syncStatus: document.getElementById("syncStatus")?.textContent || ""
      };
    });
    throw new Error(`Contributor missed the approved live map update: ${JSON.stringify(syncDiagnostic)}; ${error.message}`);
  }

  // A registered user can suggest loot for the whole category, not just one point.
  await contributorPage.evaluate(() => openProposalForm("edit", { point: rawPoints.find(item => item.id === "ci-point") }));
  await contributorPage.locator('label[for="proposalLootScope"]').click();
  await contributorPage.waitForFunction(() => !document.querySelector("#proposalLootScope")?.checked);
  await contributorPage.locator("#proposalLootInput").fill("Category flower");
  await contributorPage.locator("#proposalLootAddBtn").click();
  await contributorPage.locator("#proposalSubmitBtn").click();
  const categoryLootProposal = await waitFor("category-wide loot proposal to be stored", async () => {
    const { data, error } = await admin.from("map_proposals").select("id,kind,category,point_id,loot_items,status")
      .eq("kind", "category_loot").eq("status", "pending").order("created_at", { ascending: false }).limit(5);
    assert.ifError(error);
    return data?.find(item => item.loot_items?.includes("Category flower")) || null;
  });
  assert.equal(categoryLootProposal.point_id, null);
  assert.equal(categoryLootProposal.category, "medical");
  await ownerPage.evaluate(() => renderProposalModal("inbox"));
  const acceptCategoryLoot = ownerPage.locator(`[data-proposal-review="approved"][data-proposal-id="${categoryLootProposal.id}"]`);
  await acceptCategoryLoot.waitFor({ state: "visible", timeout: 10000 });
  ownerPage.once("dialog", dialog => dialog.accept());
  await acceptCategoryLoot.click();
  const categoryLootState = await waitFor("category loot to be applied to category metadata", async () => {
    const state = await readMapState();
    return state.payload.categoryMeta?.medical?.loot?.includes("Category flower") ? state : null;
  });
  assert.ok(categoryLootState.payload.categoryMeta.medical.loot.includes("Category flower"));

  // The author can withdraw their own pending proposal and submit a replacement.
  await contributorPage.evaluate(() => openProposalForm("edit", { point: rawPoints.find(item => item.id === "ci-point") }));
  await contributorPage.locator("#proposalLootInput").fill("Typo resource");
  await contributorPage.locator("#proposalLootAddBtn").click();
  await contributorPage.locator("#proposalSubmitBtn").click();
  const cancellableProposal = await waitFor("a new pending point proposal to be stored", async () => {
    const { data, error } = await admin.from("map_proposals").select("id").eq("kind", "edit").eq("status", "pending")
      .eq("user_id", contributorId).order("created_at", { ascending: false }).limit(5);
    assert.ifError(error);
    return data?.[0] || null;
  });
  // Wait for the submit handler to finish before opening the proposal list.
  // The database row can become visible slightly before the UI switches to its
  // "sent" confirmation, so opening the list immediately creates a race.
  await contributorPage.locator("#proposalDoneBtn").waitFor({ state: "visible", timeout: 10000 });
  await contributorPage.locator("#proposalDoneBtn").click();
  await contributorPage.evaluate(() => renderProposalModal("mine"));
  const cancelProposalButton = contributorPage.locator(`[data-proposal-cancel="${cancellableProposal.id}"]`);
  try {
    await cancelProposalButton.waitFor({ state: "visible", timeout: 10000 });
  } catch (error) {
    const diagnostic = await contributorPage.evaluate(async proposalId => {
      const rpc = await supabaseClient.rpc("list_map_proposals", { p_pending_only: false });
      return {
        currentUserId: currentUser?.id || null,
        mapApproved,
        currentRole,
        activeProposalView,
        modalTitle: document.getElementById("adminModalTitle")?.textContent || "",
        modalText: document.getElementById("adminModalBody")?.innerText?.slice(0, 1800) || "",
        rpcError: rpc.error?.message || null,
        rpcProposal: rpc.data?.find(item => item.id === proposalId) || null,
        rpcCount: rpc.data?.length || 0
      };
    }, cancellableProposal.id);
    throw new Error(`Author cancellation button did not render: ${JSON.stringify(diagnostic)}; ${error.message}`);
  }
  contributorPage.once("dialog", dialog => dialog.accept());
  await cancelProposalButton.click();
  await waitFor("the author's pending proposal to be deleted", async () => {
    const { data, error } = await admin.from("map_proposals").select("id").eq("id", cancellableProposal.id);
    assert.ifError(error);
    return data.length === 0;
  });


  // Proposal review leaves the admin modal open. Close both modal layers
  // before exercising the map-level conflict resolver underneath them.
  await Promise.all([ownerPage, editorPage, contributorPage].map(async page => {
    await page.evaluate(() => closeModal());
    await page.waitForFunction(() => {
      const modal = document.getElementById("adminModal");
      return !modal || modal.getAttribute("aria-hidden") === "true";
    }, null, { timeout: 10000 });
  }));

  // Exercise a true same-field collision through the real browser app save
  // pipeline, bypassing form-level draft merging. This isolates the operation
  // queue and server-side base-value guard from pointer/form timing.
  // Reconcile both tabs to one stable server revision before disabling Realtime.
  // The collision test must freeze an identical acknowledged base; otherwise it
  // may accidentally test an earlier missed notification instead of a true race.
  let beforeSameFieldConflict = await readMapState();
  let conflictBaseReady = false;
  let conflictBaseDiagnostic = null;
  for (let attempt = 0; attempt < 5 && !conflictBaseReady; attempt++) {
    await Promise.all([
      ownerPage.evaluate(() => receiveRealtimeMapState()),
      editorPage.evaluate(() => receiveRealtimeMapState())
    ]);
    // First let each tab finish any legitimate save already queued before
    // choosing the baseline. A save may advance the database revision while
    // the tabs are reconciling; that is progress, not a synchronization error.
    await Promise.all([ownerPage, editorPage].map(page => page.waitForFunction(() => (
      readMapOperationQueue().length === 0
      && !cloudSaveInFlight
      && !cloudSaveTimer
    ), null, { timeout: 30000 })));
    const latestBase = await readMapState();
    const expectedBase = {
      revision: latestBase.revision,
      name: latestBase.payload.points.find(point => point.id === "ci-point")?.name
    };
    const tabStates = await Promise.all([ownerPage, editorPage].map(async page => {
      try {
        await page.waitForFunction(expected => (
          mapRevision === expected.revision
          && cloudSyncedPayload?.points?.find(point => point.id === "ci-point")?.name === expected.name
          && rawPoints.find(point => point.id === "ci-point")?.name === expected.name
          && readMapOperationQueue().length === 0
          && !cloudSaveInFlight
          && !cloudSaveTimer
        ), expectedBase, { timeout: 15000 });
        return { ready: true };
      } catch {
        return await page.evaluate(() => ({
          ready: false,
          mapRevision,
          localPoint: rawPoints.find(point => point.id === "ci-point")?.name ?? null,
          syncedPoint: cloudSyncedPayload?.points?.find(point => point.id === "ci-point")?.name ?? null,
          queueLength: readMapOperationQueue().length,
          cloudSaveInFlight,
          cloudSaveTimerActive: Boolean(cloudSaveTimer),
          lastCloudSaveError
        }));
      }
    }));
    const verifiedBase = await readMapState();
    conflictBaseDiagnostic = { expectedBase, tabStates, actualRevision: verifiedBase.revision };
    if (verifiedBase.revision === expectedBase.revision && tabStates.every(item => item.ready)) {
      beforeSameFieldConflict = verifiedBase;
      conflictBaseReady = true;
    } else {
      beforeSameFieldConflict = verifiedBase;
    }
  }
  assert.ok(conflictBaseReady,
    `Both editor tabs must settle on one stable server revision before creating a conflict: ${JSON.stringify(conflictBaseDiagnostic)}`);
  const conflictBases = await Promise.all([
    ownerPage.evaluate(async () => {
      const snapshot = {
        revision: mapRevision,
        baseName: cloudSyncedPayload?.points?.find(point => point.id === "ci-point")?.name,
        localName: rawPoints.find(point => point.id === "ci-point")?.name
      };
      const channel = realtimeChannel;
      realtimeChannel = null;
      realtimeUserId = null;
      if (channel) await supabaseClient.removeChannel(channel);
      return snapshot;
    }),
    editorPage.evaluate(async () => {
      const snapshot = {
        revision: mapRevision,
        baseName: cloudSyncedPayload?.points?.find(point => point.id === "ci-point")?.name,
        localName: rawPoints.find(point => point.id === "ci-point")?.name
      };
      const channel = realtimeChannel;
      realtimeChannel = null;
      realtimeUserId = null;
      if (channel) await supabaseClient.removeChannel(channel);
      return snapshot;
    })
  ]);
  assert.equal(conflictBases[0].revision, conflictBases[1].revision,
    "Both editors must start from the same acknowledged map revision");
  assert.equal(conflictBases[0].baseName, conflictBases[1].baseName,
    "Both editors must start from the same server-side point value");
  assert.equal(conflictBases[0].localName, conflictBases[0].baseName,
    "Owner must have no unqueued local edits before the conflict test");
  assert.equal(conflictBases[1].localName, conflictBases[1].baseName,
    "Editor must have no unqueued local edits before the conflict test");

  const saveResults = await Promise.all([
    ownerPage.evaluate(async () => {
      const point = rawPoints.find(item => item.id === "ci-point");
      point.name = "Owner same-field edit";
      persistCloudPayloadLocally();
      return await saveCloudState();
    }),
    editorPage.evaluate(async () => {
      const point = rawPoints.find(item => item.id === "ci-point");
      point.name = "Editor same-field edit";
      persistCloudPayloadLocally();
      return await saveCloudState();
    })
  ]);
  assert.equal(saveResults.filter(Boolean).length, 1,
    "Exactly one browser app save pipeline must receive a successful server acknowledgement");

  const afterSameFieldConflict = await waitFor("one accepted write and one rejected same-field write", async () => {
    const state = await readMapState();
    const name = state.payload.points.find(item => item.id === "ci-point")?.name;
    return name === "Owner same-field edit" || name === "Editor same-field edit" ? state : null;
  }, 20000);
  assert.equal(afterSameFieldConflict.revision, beforeSameFieldConflict.revision + 1,
    "Exactly one same-field write must be accepted");
  const ownerHasConflict = await waitFor("a visible same-field conflict resolver", async () => {
    const [ownerCount, editorCount] = await Promise.all([
      ownerPage.locator("#mapConflictResolveBtn").count(),
      editorPage.locator("#mapConflictResolveBtn").count()
    ]);
    if (ownerCount) return "owner";
    if (editorCount) return "editor";
    return null;
  }, 15000);
  const conflictPage = ownerHasConflict === "owner" ? ownerPage : editorPage;
  const winningPage = ownerHasConflict === "owner" ? editorPage : ownerPage;
  const localConflictPoint = await readBrowserPoint(conflictPage);
  assert.ok(localConflictPoint, "The conflicted editor lost the local point");
  assert.notEqual(localConflictPoint.name, afterSameFieldConflict.payload.points[0].name,
    "The losing editor's local version must remain available before the user resolves the conflict");
  assert.ok(await conflictPage.evaluate(() => readMapOperationQueue().length > 0),
    "The losing editor's rejected operation must remain in its local queue");

  await conflictPage.locator("#mapConflictResolveBtn").click();
  await conflictPage.locator("#mapConflictKeepLocalBtn").waitFor({ state: "visible", timeout: 10000 });
  await conflictPage.locator("#mapConflictKeepLocalBtn").click();

  let resolvedState;
  try {
    resolvedState = await waitFor("the user's explicit local conflict choice to be saved", async () => {
      const state = await readMapState();
      return state.payload.points.find(item => item.id === "ci-point")?.name === localConflictPoint.name
        ? state
        : null;
    }, 20000);
  } catch (error) {
    const [state, conflictSnapshot] = await Promise.all([
      readMapState(),
      conflictPage.evaluate(() => ({
        point: rawPoints.find(item => item.id === "ci-point") || null,
        queue: readMapOperationQueue(),
        status: document.getElementById("syncStatus")?.textContent || "",
        saveError: typeof lastCloudSaveError !== "undefined" ? lastCloudSaveError : "",
        conflictDraft: localStorage.getItem(mapConflictDraftStorageKey())
      }))
    ]);
    throw new Error(`Local conflict choice failed: ${JSON.stringify({
      expectedLocalName: localConflictPoint.name,
      serverRevision: state.revision,
      serverPoint: state.payload.points.find(item => item.id === "ci-point") || null,
      conflictSnapshot
    })}; ${error.message}`);
  }
  assert.equal(resolvedState.revision, afterSameFieldConflict.revision + 1,
    "Choosing to keep the local version must create one new accepted revision");

  // Reconnect through the same recovery path used by the browser online event.
  // It rejoins Realtime and explicitly reconciles each tab with the server snapshot.
  await Promise.all([
    ownerPage.waitForFunction(() => cloudSaveInFlight === false, null, { timeout: 10000 }),
    editorPage.waitForFunction(() => cloudSaveInFlight === false, null, { timeout: 10000 })
  ]);
  await Promise.all([
    ownerPage.evaluate(() => handleMapNetworkOnline()),
    editorPage.evaluate(() => handleMapNetworkOnline())
  ]);
  await waitFor("both browser tabs to show the explicitly chosen conflict resolution", async () => {
    const [conflictPoint, winningPoint] = await Promise.all([
      readBrowserPoint(conflictPage),
      readBrowserPoint(winningPage)
    ]);
    return conflictPoint?.name === localConflictPoint.name && winningPoint?.name === localConflictPoint.name;
  }, 15000);
  await waitFor("both browser operation queues to clear after conflict resolution", async () => {
    const [ownerQueue, editorQueue] = await Promise.all([
      ownerPage.evaluate(() => readMapOperationQueue().length),
      editorPage.evaluate(() => readMapOperationQueue().length)
    ]);
    return ownerQueue === 0 && editorQueue === 0;
  });
  assert.equal(await conflictPage.locator("#mapConflictResolveBtn").count(), 0,
    "The conflict action must disappear after the local queue is resolved");

  // If a server update arrives while another editor has the point form open,
  // show a live warning before that editor submits its draft.
  await Promise.all([
    editorPage.evaluate(() => openPointEditor("ci-point")),
    ownerPage.evaluate(() => openPointEditor("ci-point"))
  ]);
  await ownerPage.locator("#pDesc").fill("Remote update while the other editor is typing");
  await ownerPage.locator("#pSaveBtn").click();
  await waitFor("the remote description edit to be committed", async () => {
    const state = await readMapState();
    return state.payload.points.find(point => point.id === "ci-point")?.desc === "Remote update while the other editor is typing"
      ? state
      : null;
  });
  const liveNotice = editorPage.locator("#pointEditorRemoteNotice");
  await liveNotice.waitFor({ state: "visible", timeout: 10000 });
  assert.match(await liveNotice.textContent(), /Общая версия этой метки обновилась/,
    "An editor must be warned when the point changes while its form is open");
  await editorPage.keyboard.press("Escape");
  await ownerPage.waitForFunction(() =>
    cloudSaveInFlight === false && cloudSaveTimer === null && readMapOperationQueue().length === 0,
  null, { timeout: 10000 });
  // Let any already-scheduled debounced save settle before taking the baseline.
  await new Promise(resolve => setTimeout(resolve, 500));
  await ownerPage.waitForFunction(() =>
    cloudSaveInFlight === false && cloudSaveTimer === null && readMapOperationQueue().length === 0,
  null, { timeout: 10000 });

  const beforeUiOnlyChange = await readMapState();
  await ownerPage.locator('[data-folder-collapse="folder-ci"]').click();
  await new Promise(resolve => setTimeout(resolve, 1200));
  await ownerPage.waitForFunction(() =>
    cloudSaveInFlight === false && cloudSaveTimer === null && readMapOperationQueue().length === 0,
  null, { timeout: 10000 });
  const afterUiOnlyChange = await readMapState();
  assert.equal(afterUiOnlyChange.revision, beforeUiOnlyChange.revision,
    "Collapsing a category folder must not create a cloud map save");

  await editorPage.bringToFront();
  await ownerPage.bringToFront();
  // The guest-entry switch is shared globally and can be changed by an editor.
  guestPage = await (await browser.newContext()).newPage();
  await guestPage.goto("http://127.0.0.1:8000/", { waitUntil: "domcontentloaded" });
  await guestPage.locator("#authGateGuest").waitFor({ state: "visible", timeout: 10000 });
  await editorPage.evaluate(() => openAccountModal());
  await editorPage.locator("#guestAccessToggleBtn").waitFor({ state: "visible", timeout: 10000 });
  assert.match(await editorPage.locator("#guestAccessToggleBtn").textContent(), /включён/);
  await editorPage.locator("#guestAccessToggleBtn").click();
  await waitFor("guest access to be disabled in the shared settings", async () => {
    const { data, error } = await admin.from("map_site_settings").select("guest_access_enabled").eq("id", "main").single();
    assert.ifError(error);
    return data.guest_access_enabled === false;
  });
  await guestPage.reload({ waitUntil: "domcontentloaded" });
  await guestPage.waitForFunction(() => document.getElementById("authGateGuest")?.hidden === true, null, { timeout: 10000 });
  await editorPage.locator("#guestAccessToggleBtn").click();
  await waitFor("guest access to be re-enabled", async () => {
    const { data, error } = await admin.from("map_site_settings").select("guest_access_enabled").eq("id", "main").single();
    assert.ifError(error);
    return data.guest_access_enabled === true;
  });
  await guestPage.bringToFront();
  await guestPage.evaluate(() => refreshGuestAccessSetting());
  await guestPage.waitForFunction(() => document.getElementById("authGateGuest")?.hidden === false, null, { timeout: 10000 });

  // Registered account rows use the live profile nickname returned by the owner-only RPC. This run also validates the globally shared guest switch.
  const listedUsers = await ownerPage.evaluate(async () => {
    const { data, error } = await supabaseClient.rpc("list_registered_map_users");
    if (error) throw error;
    return data;
  });
  assert.equal(listedUsers.find(user => user.email === contributorEmail)?.nickname, contributorNickname);
  const updatedContributorNickname = `Updated${runId.slice(0, 8)}`;
  const { error: nicknameUpdateError } = await admin.from("map_profiles")
    .update({ nickname: updatedContributorNickname }).eq("user_id", contributorId);
  assert.ifError(nicknameUpdateError);
  const refreshedUsers = await ownerPage.evaluate(async () => {
    const { data, error } = await supabaseClient.rpc("list_registered_map_users");
    if (error) throw error;
    return data;
  });
  assert.equal(refreshedUsers.find(user => user.email === contributorEmail)?.nickname, updatedContributorNickname);
  await ownerPage.evaluate(() => openEditorAccessModal("accounts"));
  await ownerPage.locator(".accessList").waitFor({ state: "visible", timeout: 10000 });
  assert.match(await ownerPage.locator(".accessList").innerText(), new RegExp(updatedContributorNickname));

  // An editor can force-update a registered user's nickname from the account list.
  await editorPage.evaluate(() => openAccountModal());
  await editorPage.locator("#registeredAccountsBtn").click();
  const forceNicknameButton = editorPage.locator(`[data-force-nickname="${contributorEmail}"]`);
  await forceNicknameButton.waitFor({ state: "visible", timeout: 10000 });
  const forcedNickname = `Forced${runId.slice(0, 8)}`;
  editorPage.once("dialog", dialog => dialog.accept(forcedNickname));
  await forceNicknameButton.click();
  await editorPage.waitForFunction(async ({ email, nickname }) => {
    const { data, error } = await supabaseClient.rpc("list_registered_map_users");
    if (error) return false;
    return data.find(user => user.email === email)?.nickname === nickname;
  }, { email: contributorEmail, nickname: forcedNickname }, { timeout: 15000 });
  const forcedProfile = await admin.from("map_profiles").select("nickname").eq("user_id", contributorId).single();
  assert.ifError(forcedProfile.error);
  assert.equal(forcedProfile.data.nickname, forcedNickname);


  const refreshResult = await ownerPage.evaluate(async () => {
    const activeUser = currentUser;
    await refreshCurrentUser(activeUser, false);
    return { isAdmin, editorAuthorized, userId: currentUser?.id };
  });
  assert.deepEqual(refreshResult, { isAdmin: true, editorAuthorized: true, userId: ownerId },
    "A same-account auth refresh must not close editor mode");

  const afterAuthRefresh = await readMapState();
  assert.equal(afterAuthRefresh.revision, afterUiOnlyChange.revision,
    "An auth refresh without map edits must not save the map");

  // Close the account dialog so it does not intercept clicks on the map controls.
  await ownerPage.evaluate(() => closeModal());

  // Map display controls must always expose their action and current state as text.
  const displayControls = ownerPage.locator(".buzmapZoomMotion__button");
  await displayControls.nth(0).waitFor({ state: "visible" });
  assert.equal(await displayControls.nth(0).locator(".buzmapZoomMotion__label").textContent(), "Анимация меток");
  assert.equal(await displayControls.nth(0).locator(".buzmapZoomMotion__state").textContent(), "Вкл.");
  assert.equal(await displayControls.nth(0).getAttribute("aria-pressed"), "true");
  assert.equal(await displayControls.nth(1).locator(".buzmapZoomMotion__label").textContent(), "Группировать метки");
  assert.equal(await displayControls.nth(1).locator(".buzmapZoomMotion__state").textContent(), "Выкл.");
  assert.equal(await displayControls.nth(1).getAttribute("aria-pressed"), "false");
  await displayControls.nth(0).click();
  assert.equal(await displayControls.nth(0).locator(".buzmapZoomMotion__state").textContent(), "Выкл.");
  await displayControls.nth(0).click();
  assert.equal(await displayControls.nth(0).locator(".buzmapZoomMotion__state").textContent(), "Вкл.");
  await displayControls.nth(1).click();
  assert.equal(await displayControls.nth(1).locator(".buzmapZoomMotion__state").textContent(), "Вкл.");
  await displayControls.nth(1).click();
  assert.equal(await displayControls.nth(1).locator(".buzmapZoomMotion__state").textContent(), "Выкл.");

  assert.deepEqual(pageErrors, [], "Browser pages must not report uncaught JavaScript errors");
  console.log("Browser E2E passed: two real editor sessions merged separate point fields; same-field collisions preserved the losing local edit and required an explicit conflict choice; Realtime updated both pages; local-only folder UI changes and same-account auth refresh did not increment map revision.");
} finally {
  await browser?.close().catch(() => {});
  await new Promise(resolve => server.close(resolve)).catch(() => {});
  await writeFile(indexPath, originalIndexHtml).catch(() => {});
  await writeFile(configPath, originalSupabaseConfig).catch(() => {});
  await unlink(vendorBundlePath).catch(() => {});
  if (editorId) await admin.auth.admin.deleteUser(editorId).catch(() => {});
  if (ownerId) await admin.auth.admin.deleteUser(ownerId).catch(() => {});
}
