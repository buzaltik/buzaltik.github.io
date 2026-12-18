const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const test = require("node:test");
const assert = require("node:assert/strict");

const source = fs.readFileSync(path.join(process.cwd(), "docs/app.js"), "utf8");
const start = source.indexOf("function normalizeMapOperationQueueRecord(value) {");
const end = source.indexOf("\nfunction scheduleCloudSave()", start);
assert.ok(start >= 0 && end > start, "operation helpers must be present in docs/app.js");

let sequence = 0;
const sandbox = { crypto: { randomUUID: () => `test-op-${++sequence}` } };
vm.runInNewContext(`${source.slice(start, end)}\nglobalThis.mapSyncTestApi = { buildMapOperations, applyMapOperationsToPayload, rebaseQueuedMapOperations, collectUnqueuedLocalChanges, normalizeMapOperationQueueRecord, selectMapOperationQueueRecord, hasPendingMapSyncChanges, hasPendingCategoryConfigChanges, mergePointEditorDraft, resolveEditorMode };`, sandbox);
const { buildMapOperations, applyMapOperationsToPayload, rebaseQueuedMapOperations, collectUnqueuedLocalChanges, normalizeMapOperationQueueRecord, selectMapOperationQueueRecord, hasPendingMapSyncChanges, hasPendingCategoryConfigChanges, mergePointEditorDraft, resolveEditorMode } = sandbox.mapSyncTestApi;
const clone = value => JSON.parse(JSON.stringify(value));

test("an authorized editor stays in editor mode after a same-account auth refresh", () => {
  assert.equal(resolveEditorMode("user-a", "user-a", true, true, false), true);
});

test("auth refresh does not unexpectedly open editor mode", () => {
  assert.equal(resolveEditorMode("user-a", "user-a", false, true, false), false);
  assert.equal(resolveEditorMode(null, "user-a", false, true, false), false);
});

test("switching accounts or losing editor access closes editor mode", () => {
  assert.equal(resolveEditorMode("user-a", "user-b", true, true, false), false);
  assert.equal(resolveEditorMode("user-a", "user-a", true, false, false), false);
});

test("explicit editor entry opens editor mode only for an authorized user", () => {
  assert.equal(resolveEditorMode("user-a", "user-a", false, true, true), true);
  assert.equal(resolveEditorMode("user-a", "user-a", false, false, true), false);
});

test("UI-only changes do not schedule cloud map synchronization", () => {
  const base = {
    points: [{ id: "p1", name: "Base" }],
    categoryFolders: [{ id: "f1", name: "One" }],
    categoryOrder: ["medical"],
    categoryMeta: {},
    categoryFolderAssignments: {}
  };
  const uiOnlyLocalPayload = clone(base);
  assert.equal(hasPendingMapSyncChanges(base, uiOnlyLocalPayload, []), false);
});

test("local-only folder collapse does not create a pending category configuration save", () => {
  const base = {
    categoryOrder: ["medical", "food"],
    categoryMeta: { medical: { title: "Medical" }, food: { title: "Food" } },
    lootCatalog: ["A", "B"],
    categoryFolders: [{ id: "f1", name: "One" }],
    categoryFolderAssignments: { medical: "f1" }
  };
  const unchangedConfig = clone(base);
  assert.equal(hasPendingCategoryConfigChanges(base, unchangedConfig), false);
});

test("real category configuration edits remain recoverable until cloud acknowledgement", () => {
  const base = {
    categoryOrder: ["medical"],
    categoryMeta: { medical: { title: "Medical" } },
    lootCatalog: [],
    categoryFolders: [],
    categoryFolderAssignments: {}
  };
  const changed = clone(base);
  changed.categoryFolders = [{ id: "f1", name: "New folder" }];
  assert.equal(hasPendingCategoryConfigChanges(base, changed), true);
  assert.equal(hasPendingCategoryConfigChanges(null, changed), true);
});

test("actual map edits and queued offline operations keep cloud sync scheduled", () => {
  const base = { points: [{ id: "p1", name: "Base" }] };
  const edited = { points: [{ id: "p1", name: "Changed" }] };
  assert.equal(hasPendingMapSyncChanges(base, edited, []), true);
  assert.equal(hasPendingMapSyncChanges(base, clone(base), [{ operation_id: "queued" }]), true);
});

test("unknown cloud baseline is treated conservatively as sync work", () => {
  assert.equal(hasPendingMapSyncChanges(null, { points: [] }, []), true);
});

test("two description edits create exactly two point operations even when the loaded map has legacy fields and numeric strings", () => {
  const base = {
    points: [
      { id: "p1", name: "One", desc: "", category: "other", x: "10", y: "20", loot: "A, B", icon: "legacy", transient: true },
      { id: "p2", name: "Two", desc: "", category: "building", x: "30", y: "40", loot: ["A", "B"], icon: "legacy" }
    ]
  };
  const local = clone(base);
  local.points[0].desc = "тест";
  local.points[1].desc = "тест";
  const operations = buildMapOperations(base, local);
  assert.equal(operations.length, 2);
  assert.deepEqual(clone(operations.map(operation => operation.point_id)), ["p1", "p2"]);
  assert.deepEqual(clone(operations.map(operation => operation.changes)), [{ desc: "тест" }, { desc: "тест" }]);
});

test("normalization-only differences do not create point operations", () => {
  const base = {
    points: [{ id: "p1", name: null, desc: null, category: "other", x: "10", y: "20", loot: "B, A", icon: "legacy", transient: true }]
  };
  const normalized = {
    points: [{ id: "p1", name: "", desc: "", category: "building", x: 10, y: 20, loot: ["A", "B"] }]
  };
  assert.equal(buildMapOperations(base, normalized).length, 0);
});

test("point editor applies only fields changed in the open form onto the latest Realtime point", () => {
  const initial = { id: "p1", name: "Old name", desc: "Old description", category: "building", loot: ["A"] };
  const latest = { id: "p1", name: "Old name", desc: "Remote description", category: "building", loot: ["A", "B"], markerIcon: "remote-icon" };
  const result = mergePointEditorDraft(latest, initial, {
    name: "New name", desc: "Old description", category: "building",
    descriptionImage: null, markerIcon: null, loot: ["A"]
  });
  assert.deepEqual(clone(result.changedFields), ["name"]);
  assert.deepEqual(clone(result.point), {
    id: "p1", name: "New name", desc: "Remote description", category: "building",
    loot: ["A", "B"], markerIcon: "remote-icon"
  });
});

test("point editor detects a same-field Realtime conflict instead of silently overwriting it", () => {
  const initial = { id: "p1", desc: "Before", category: "building", name: "" };
  const latest = { id: "p1", desc: "Remote description", category: "building", name: "" };
  const result = mergePointEditorDraft(latest, initial, {
    name: "", desc: "My description", category: "building",
    descriptionImage: null, markerIcon: null, loot: []
  });
  assert.deepEqual(clone(result.conflicts), ["desc"]);
  assert.equal(result.point.desc, "Remote description");
});

test("point editor does not lose edits when the open point object was replaced by Realtime", () => {
  const initial = { id: "p1", name: "Old", desc: "Before", category: "building", loot: [], descriptionImage: null, markerIcon: null };
  const latest = { id: "p1", name: "Remote name", desc: "Before", category: "building", loot: [], descriptionImage: null, markerIcon: null };
  const result = mergePointEditorDraft(latest, initial, {
    name: "Old", desc: "My edit", category: "building",
    descriptionImage: null, markerIcon: null, loot: []
  });
  assert.deepEqual(clone(result.changedFields), ["desc"]);
  assert.equal(result.point.desc, "My edit");
  assert.equal(result.point.name, "Remote name");
});

test("different fields of the same point combine without overwriting", () => {
  const base = { points: [{ id: "p1", name: "Old", desc: "Old" }] };
  const local = clone(base);
  local.points[0].name = "Local name";
  const remote = clone(base);
  remote.points[0].desc = "Remote description";
  const ops = buildMapOperations(base, local);
  const merged = applyMapOperationsToPayload(remote, ops);
  assert.deepEqual(clone(merged.points[0]), { id: "p1", name: "Local name", desc: "Remote description" });
});

test("retries do not generate operations already represented by the queue", () => {
  const base = { points: [{ id: "p1", name: "Old" }] };
  const local = { points: [{ id: "p1", name: "Changed" }] };
  const queued = buildMapOperations(base, local);
  const projected = applyMapOperationsToPayload(base, queued);
  assert.equal(buildMapOperations(projected, local).length, 0);
});

test("category metadata changes are property granular", () => {
  const base = { categoryMeta: { medical: { title: "Medical", description: "Old" } } };
  const local = clone(base);
  local.categoryMeta.medical.description = "Local description";
  const remote = clone(base);
  remote.categoryMeta.medical.title = "Remote title";
  const ops = buildMapOperations(base, local);
  assert.equal(ops.length, 1);
  assert.equal(ops[0].type, "category_meta_patch");
  const merged = applyMapOperationsToPayload(remote, ops);
  assert.deepEqual(clone(merged.categoryMeta.medical), { title: "Remote title", description: "Local description" });
});

test("folder assignments for different categories are independent", () => {
  const base = { categoryFolderAssignments: {} };
  const local = { categoryFolderAssignments: { medical: "folder-a" } };
  const remote = { categoryFolderAssignments: { food: "folder-b" } };
  const merged = applyMapOperationsToPayload(remote, buildMapOperations(base, local));
  assert.deepEqual(clone(merged.categoryFolderAssignments), { medical: "folder-a", food: "folder-b" });
});

test("independent folder additions are retained", () => {
  const base = { categoryFolders: [] };
  const local = { categoryFolders: [{ id: "local", name: "Local" }] };
  const remote = { categoryFolders: [{ id: "remote", name: "Remote" }] };
  const merged = applyMapOperationsToPayload(remote, buildMapOperations(base, local));
  assert.deepEqual(clone(merged.categoryFolders.map(folder => folder.id).sort()), ["local", "remote"]);
});

test("catalog additions from separate editors are retained", () => {
  const base = { lootCatalog: ["Old"] };
  const local = { lootCatalog: ["Local", "Old"] };
  const remote = { lootCatalog: ["Old", "Remote"] };
  const merged = applyMapOperationsToPayload(remote, buildMapOperations(base, local));
  assert.deepEqual(clone(merged.lootCatalog.sort()), ["Local", "Old", "Remote"]);
});

test("category additions coexist without moving an already-present category", () => {
  const base = { categoryOrder: ["a"] };
  const local = { categoryOrder: ["a", "local"] };
  const remote = { categoryOrder: ["a", "remote"] };
  const merged = applyMapOperationsToPayload(remote, buildMapOperations(base, local));
  assert.deepEqual(clone(merged.categoryOrder), ["a", "local", "remote"]);
});

test("new journal entries preserve newest-first order", () => {
  const base = { changeLog: [{ id: "old", label: "old" }] };
  const next = { changeLog: [{ id: "new-2", label: "newest" }, { id: "new-1", label: "older new" }, { id: "old", label: "old" }] };
  const merged = applyMapOperationsToPayload(base, buildMapOperations(base, next));
  assert.deepEqual(clone(merged.changeLog.map(entry => entry.id)), ["new-2", "new-1", "old"]);
});

test("removing a point field is encoded as an explicit removal", () => {
  const base = { points: [{ id: "p1", name: "Name", desc: "Description" }] };
  const next = { points: [{ id: "p1", name: "Name" }] };
  const [operation] = buildMapOperations(base, next);
  assert.equal(operation.type, "point_patch");
  assert.deepEqual(clone(operation.remove), ["desc"]);
  const merged = applyMapOperationsToPayload(base, [operation]);
  assert.equal(Object.hasOwn(merged.points[0], "desc"), false);
});

test("category metadata field removal does not replace the whole category", () => {
  const base = { categoryMeta: { medical: { title: "Medical", description: "Old", icon: "icon" } } };
  const next = { categoryMeta: { medical: { title: "Medical", icon: "icon" } } };
  const [operation] = buildMapOperations(base, next);
  const remote = { categoryMeta: { medical: { title: "Remote title", description: "Old", icon: "icon" } } };
  const merged = applyMapOperationsToPayload(remote, [operation]);
  assert.deepEqual(clone(merged.categoryMeta.medical), { title: "Remote title", icon: "icon" });
});

test("conflict resolution rebases an explicit local choice on the latest remote field", () => {
  const base = { points: [{ id: "p1", name: "Old" }] };
  const local = { points: [{ id: "p1", name: "My local name" }] };
  const queue = buildMapOperations(base, local);
  const remote = { points: [{ id: "p1", name: "Other editor name" }] };
  const rebased = rebaseQueuedMapOperations(remote, queue);
  const merged = applyMapOperationsToPayload(remote, rebased);
  assert.deepEqual(clone(merged.points[0]), { id: "p1", name: "My local name" });
  assert.equal(rebased[0].base.name, "Other editor name");
  assert.notEqual(rebased[0].operation_id, queue[0].operation_id);
});

test("conflict resolution can retain a local category property without replacing remote properties", () => {
  const base = { categoryMeta: { medical: { title: "Old title", description: "Old description" } } };
  const local = clone(base);
  local.categoryMeta.medical.description = "My description";
  const queue = buildMapOperations(base, local);
  const remote = { categoryMeta: { medical: { title: "Remote title", description: "Other description" } } };
  const rebased = rebaseQueuedMapOperations(remote, queue);
  const merged = applyMapOperationsToPayload(remote, rebased);
  assert.deepEqual(clone(merged.categoryMeta.medical), { title: "Remote title", description: "My description" });
  assert.equal(rebased[0].base_values.description, "Other description");
});

test("category reorder preserves a concurrent new category", () => {
  const base = { categoryOrder: ["a", "b"] };
  const local = { categoryOrder: ["b", "local", "a"] };
  const remote = { categoryOrder: ["a", "b", "remote"] };
  const operations = buildMapOperations(base, local);
  const reorder = operations.find(operation => operation.type === "category_order_reorder");
  assert.deepEqual(clone(reorder.base_order), ["a", "local", "b"]);
  assert.deepEqual(clone(reorder.order), ["b", "local", "a"]);
  const merged = applyMapOperationsToPayload(remote, operations);
  assert.deepEqual(clone(merged.categoryOrder), ["b", "local", "a", "remote"]);
});

test("folder reorder retains a separate folder added by another editor", () => {
  const base = { categoryFolders: [{ id: "f1", name: "One" }, { id: "f2", name: "Two" }] };
  const local = { categoryFolders: [{ id: "f2", name: "Two" }, { id: "fl", name: "Local" }, { id: "f1", name: "One" }] };
  const remote = { categoryFolders: [{ id: "f1", name: "One" }, { id: "f2", name: "Two" }, { id: "fr", name: "Remote" }] };
  const operations = buildMapOperations(base, local);
  const reorder = operations.find(operation => operation.type === "category_folder_reorder");
  assert.deepEqual(clone(reorder.base_order), ["f1", "fl", "f2"]);
  const merged = applyMapOperationsToPayload(remote, operations);
  assert.deepEqual(clone(merged.categoryFolders.map(folder => folder.id)), ["f2", "fl", "f1", "fr"]);
});

test("keeping a local point edit restores the full point if the other editor deleted it", () => {
  const base = { points: [{ id: "p1", name: "Old", desc: "Description", category: "medical", x: 10, y: 20 }] };
  const local = clone(base);
  local.points[0].name = "My edit";
  const queue = buildMapOperations(base, local);
  const remote = { points: [] };
  const rebased = rebaseQueuedMapOperations(remote, queue);
  assert.equal(rebased.length, 1);
  assert.equal(rebased[0].type, "point_add");
  const merged = applyMapOperationsToPayload(remote, rebased);
  assert.deepEqual(clone(merged.points[0]), { id: "p1", name: "My edit", desc: "Description", category: "medical", x: 10, y: 20 });
});

test("startup recovery captures offline edits without duplicating already queued changes", () => {
  const base = { points: [{ id: "p1", name: "Base", desc: "Old" }] };
  const pending = [{
    operation_id: "queued-name",
    type: "point_patch",
    point_id: "p1",
    base_point: { id: "p1", name: "Base", desc: "Old" },
    base: { name: "Base" },
    base_present: ["name"],
    changes: { name: "Queued name" },
    remove: []
  }];
  const local = { points: [{ id: "p1", name: "Queued name", desc: "Offline description" }] };
  const recovered = collectUnqueuedLocalChanges(base, pending, local);
  assert.equal(recovered.length, 2);
  assert.equal(recovered[0].operation_id, "queued-name");
  assert.equal(recovered[1].type, "point_patch");
  assert.deepEqual(clone(recovered[1].changes), { desc: "Offline description" });
});

test("startup recovery does not invent local edits when local state matches the acknowledged base", () => {
  const base = { points: [{ id: "p1", name: "Base" }] };
  const recovered = collectUnqueuedLocalChanges(base, [], clone(base));
  assert.equal(recovered.length, 0);
});

test("the map background remains a narrow scalar patch", () => {
  const base = { mapBackground: null, points: [{ id: "p1", name: "Unchanged" }] };
  const next = { mapBackground: "mapBackground", points: [{ id: "p1", name: "Unchanged" }] };
  const operations = buildMapOperations(base, next);
  assert.equal(operations.length, 1);
  assert.equal(operations[0].type, "payload_patch");
  assert.deepEqual(clone(operations[0].changes), { mapBackground: "mapBackground" });
  const merged = applyMapOperationsToPayload(base, operations);
  assert.equal(merged.mapBackground, "mapBackground");
});

test("map background distinguishes an absent key from an explicit JSON null", () => {
  const base = { points: [], categoryMeta: {} };
  const next = { points: [], categoryMeta: {}, mapBackground: null };
  const [operation] = buildMapOperations(base, next);
  assert.equal(operation.type, "payload_patch");
  assert.deepEqual(clone(operation.base_present), []);
  assert.deepEqual(clone(operation.remove), []);
  const merged = applyMapOperationsToPayload(base, [operation]);
  assert.equal(Object.hasOwn(merged, "mapBackground"), true);
  assert.equal(merged.mapBackground, null);
});

test("conflict resolution rebases map-background key presence onto the remote base", () => {
  const localBase = { points: [] };
  const local = { points: [], mapBackground: null };
  const queued = buildMapOperations(localBase, local);
  const remote = { points: [], mapBackground: "remote-image" };
  const rebased = rebaseQueuedMapOperations(remote, queued);
  assert.deepEqual(clone(rebased[0].base_present), ["mapBackground"]);
  assert.deepEqual(clone(rebased[0].base), { mapBackground: "remote-image" });
  const merged = applyMapOperationsToPayload(remote, rebased);
  assert.equal(merged.mapBackground, null);
});

test("folder deletion also clears concurrent assignments to that folder", () => {
  const payload = {
    categoryFolders: [{ id: "f1", name: "One" }, { id: "f-del", name: "Delete" }],
    categoryFolderAssignments: { medical: "f-del", food: "f1" }
  };
  const merged = applyMapOperationsToPayload(payload, [{
    operation_id: "delete-folder",
    type: "category_folder_delete",
    folder_id: "f-del"
  }]);
  assert.deepEqual(clone(merged.categoryFolders), [{ id: "f1", name: "One" }]);
  assert.deepEqual(clone(merged.categoryFolderAssignments), { food: "f1" });
});

test("new folder is queued before the category assignment that references it", () => {
  const base = { categoryFolders: [], categoryFolderAssignments: {} };
  const next = {
    categoryFolders: [{ id: "new-folder", name: "New folder" }],
    categoryFolderAssignments: { medical: "new-folder" }
  };
  const operations = buildMapOperations(base, next);
  const folderIndex = operations.findIndex(operation => operation.type === "category_folder_upsert");
  const assignmentIndex = operations.findIndex(operation => operation.type === "folder_assignment");
  assert.ok(folderIndex >= 0);
  assert.ok(assignmentIndex > folderIndex);
  assert.deepEqual(clone(operations[assignmentIndex].folder_snapshot), { id: "new-folder", name: "New folder" });
});

test("local conflict choice restores a folder deleted remotely before restoring its assignment", () => {
  const base = {
    categoryFolders: [{ id: "f1", name: "Clinics" }],
    categoryFolderAssignments: {}
  };
  const local = {
    categoryFolders: [{ id: "f1", name: "Clinics" }],
    categoryFolderAssignments: { medical: "f1" }
  };
  const queued = buildMapOperations(base, local);
  const remote = { categoryFolders: [], categoryFolderAssignments: {} };
  const rebased = rebaseQueuedMapOperations(remote, queued);
  assert.equal(rebased[0].type, "category_folder_upsert");
  assert.equal(rebased[1].type, "folder_assignment");
  const merged = applyMapOperationsToPayload(remote, rebased);
  assert.deepEqual(clone(merged.categoryFolders), [{ id: "f1", name: "Clinics" }]);
  assert.deepEqual(clone(merged.categoryFolderAssignments), { medical: "f1" });
});

test("a newer empty queue tombstone is not resurrected by a stale IndexedDB copy", () => {
  const localClear = { format: "buzmap-operation-queue-v1", version: 8, queue: [] };
  const staleDb = { format: "buzmap-operation-queue-v1", version: 7, queue: [{ operation_id: "already-saved" }] };
  const selected = selectMapOperationQueueRecord(localClear, staleDb);
  assert.deepEqual(clone(selected.queue), []);
  assert.equal(selected.version, 8);
});

test("a newer IndexedDB queue wins over a stale localStorage copy", () => {
  const staleLocal = { format: "buzmap-operation-queue-v1", version: 2, queue: [{ operation_id: "old" }] };
  const indexed = { format: "buzmap-operation-queue-v1", version: 3, queue: [{ operation_id: "new" }] };
  const selected = selectMapOperationQueueRecord(staleLocal, indexed);
  assert.deepEqual(clone(selected.queue.map(operation => operation.operation_id)), ["new"]);
  assert.equal(selected.version, 3);
});

test("legacy unversioned queues are merged once during migration", () => {
  const local = [{ operation_id: "local" }];
  const indexed = [{ operation_id: "indexed" }, { operation_id: "local" }];
  const selected = selectMapOperationQueueRecord(local, indexed);
  assert.equal(selected.legacy, true);
  assert.deepEqual(clone(selected.queue.map(operation => operation.operation_id).sort()), ["indexed", "local"]);
});

test("point ID collisions remap subsequent queued edits to the recovered local point", () => {
  const remote = { points: [{ id: "shared-id", name: "Remote point" }] };
  const queue = [
    { operation_id: "add-local", type: "point_add", point: { id: "shared-id", name: "Local point", desc: "" } },
    {
      operation_id: "patch-local",
      type: "point_patch",
      point_id: "shared-id",
      base_point: { id: "shared-id", name: "Local point", desc: "" },
      base: { desc: "" },
      base_present: ["desc"],
      changes: { desc: "Local description" },
      remove: []
    }
  ];
  const rebased = rebaseQueuedMapOperations(remote, queue);
  assert.equal(rebased[0].type, "point_add");
  assert.notEqual(rebased[0].point.id, "shared-id");
  assert.equal(rebased[1].point_id, rebased[0].point.id);
  const merged = applyMapOperationsToPayload(remote, rebased);
  assert.deepEqual(clone(merged.points.map(point => point.name).sort()), ["Local point", "Remote point"]);
  const localPoint = merged.points.find(point => point.name === "Local point");
  assert.equal(localPoint.desc, "Local description");
});
