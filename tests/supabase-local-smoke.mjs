import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";

const apiUrl = process.env.API_URL;
const anonKey = process.env.ANON_KEY;
const serviceRoleKey = process.env.SERVICE_ROLE_KEY;

assert.ok(apiUrl && anonKey && serviceRoleKey, "Supabase local API environment is incomplete");

const id = randomUUID();
const password = `Atlas-CI-${randomUUID()}-aA9!`;
const ownerEmail = `atlas-owner-${id}@example.test`;
const editorEmail = `atlas-editor-${id}@example.test`;

const admin = createClient(apiUrl, serviceRoleKey, {
  auth: { autoRefreshToken: false, persistSession: false }
});
const ownerClient = createClient(apiUrl, anonKey, {
  auth: { autoRefreshToken: false, persistSession: false }
});
const editorClient = createClient(apiUrl, anonKey, {
  auth: { autoRefreshToken: false, persistSession: false }
});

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

const ownerId = await createConfirmedUser(ownerEmail);
const editorId = await createConfirmedUser(editorEmail);

// The auth.users registration trigger must have created a pending request.
// The account-provisioning flow later updates this exact row to approved.
const { data: autoCreatedRequest, error: autoCreatedRequestError } = await admin
  .from("map_access_requests")
  .select("status")
  .eq("user_id", editorId)
  .single();
assert.ifError(autoCreatedRequestError);
assert.equal(autoCreatedRequest.status, "pending",
  "Registration trigger must create one pending map access request");

const { error: ownerRoleError } = await admin
  .from("map_editors")
  .insert({ user_id: ownerId, role: "owner" });
assert.ifError(ownerRoleError);

const { error: approvalError } = await admin
  .from("map_access_requests")
  .upsert({ user_id: editorId, status: "approved", reviewed_at: new Date().toISOString(), reviewed_by: ownerId });
assert.ifError(approvalError);
const { data: approvedRequest, error: approvedRequestError } = await admin
  .from("map_access_requests")
  .select("status, reviewed_by")
  .eq("user_id", editorId)
  .single();
assert.ifError(approvedRequestError);
assert.equal(approvedRequest.status, "approved",
  "Provisioning must update the registration trigger's pending request");
assert.equal(approvedRequest.reviewed_by, ownerId);

const { error: editorRoleError } = await admin
  .from("map_editors")
  .insert({ user_id: editorId, role: "editor" });
assert.ifError(editorRoleError);

const initialPayload = {
  format: "putevoy-atlas-state-v1",
  points: [{
    id: "ci-point",
    name: "Base name",
    desc: "Base description",
    category: "medical",
    x: 10,
    y: 20,
    loot: []
  }],
  categoryOrder: ["medical"],
  categoryMeta: {},
  lootCatalog: [],
  categoryFolders: [],
  categoryFolderAssignments: {},
  changeLog: []
};

const { error: stateError } = await admin.from("map_state").upsert({
  id: "main",
  payload: initialPayload,
  revision: 1
});
assert.ifError(stateError);

for (const [client, email] of [[ownerClient, ownerEmail], [editorClient, editorEmail]]) {
  const { data, error } = await client.auth.signInWithPassword({ email, password });
  assert.ifError(error);
  assert.ok(data.session?.access_token, `Auth sign-in failed for ${email}`);
}

const contributorNickname = `Tester-${id.slice(0, 8)}`;
const { error: profileError } = await admin.from("map_profiles").insert({
  user_id: editorId,
  nickname: contributorNickname
});
assert.ifError(profileError);

const { error: acceptedProposalError } = await admin.from("map_proposals").insert({
  user_id: editorId,
  kind: "add",
  x: 10,
  y: 20,
  category: "medical",
  name: "CI accepted proposal",
  description: "",
  status: "approved"
});
assert.ifError(acceptedProposalError);

const { data: registeredUsers, error: registeredUsersError } = await ownerClient.rpc("list_registered_map_users");
assert.ifError(registeredUsersError);
const registeredEditor = registeredUsers.find(user => user.user_id === editorId);
assert.ok(registeredEditor, "Owner account list did not expose the registered user id");
assert.equal(registeredEditor.nickname, contributorNickname);

const { data: editorLeaderboard, error: editorLeaderboardError } = await editorClient.rpc("get_contributor_leaderboard_admin");
assert.ok(editorLeaderboardError, "A non-owner unexpectedly accessed leaderboard administration");

const { data: adminLeaderboard, error: adminLeaderboardError } = await ownerClient.rpc("get_contributor_leaderboard_admin");
assert.ifError(adminLeaderboardError);
assert.ok(adminLeaderboard.some(row => row.user_id === editorId && row.is_hidden === false),
  "Owner leaderboard view did not include the contributor");

const { data: publicLeaderboard, error: publicLeaderboardError } = await ownerClient.rpc("get_contributor_leaderboard");
assert.ifError(publicLeaderboardError);
assert.ok(publicLeaderboard.some(row => row.nickname === contributorNickname),
  "Public leaderboard omitted a visible contributor");

const { error: hideContributorError } = await ownerClient.rpc("set_contributor_leaderboard_hidden", {
  p_user_id: editorId,
  p_hidden: true
});
assert.ifError(hideContributorError);

const { data: hiddenPublicLeaderboard, error: hiddenPublicLeaderboardError } = await ownerClient.rpc("get_contributor_leaderboard");
assert.ifError(hiddenPublicLeaderboardError);
assert.ok(!hiddenPublicLeaderboard.some(row => row.nickname === contributorNickname),
  "Hidden contributor remained in public leaderboard");

const { data: ownerHiddenLeaderboard, error: ownerHiddenLeaderboardError } = await ownerClient.rpc("get_contributor_leaderboard_admin");
assert.ifError(ownerHiddenLeaderboardError);
assert.ok(ownerHiddenLeaderboard.some(row => row.user_id === editorId && row.is_hidden === true),
  "Owner leaderboard view did not show the hidden contributor");

const { error: restoreContributorError } = await ownerClient.rpc("set_contributor_leaderboard_hidden", {
  p_user_id: editorId,
  p_hidden: false
});
assert.ifError(restoreContributorError);

const { data: restoredLeaderboard, error: restoredLeaderboardError } = await ownerClient.rpc("get_contributor_leaderboard");
assert.ifError(restoredLeaderboardError);
assert.ok(restoredLeaderboard.some(row => row.nickname === contributorNickname),
  "Restored contributor did not return to public leaderboard");

function patchOperation({ operationId, field, base, value }) {
  return {
    operation_id: operationId,
    type: "point_patch",
    point_id: "ci-point",
    base: { [field]: base },
    base_present: [field],
    changes: { [field]: value },
    remove: []
  };
}

const { data: ownerPatch, error: ownerPatchError } = await ownerClient.rpc("apply_map_operations", {
  p_operations: [patchOperation({
    operationId: randomUUID(),
    field: "name",
    base: "Base name",
    value: "Owner edit"
  })]
});
assert.ifError(ownerPatchError);
assert.equal(ownerPatch?.ok, true, "Owner operation was not accepted");

const { data: editorPatch, error: editorPatchError } = await editorClient.rpc("apply_map_operations", {
  p_operations: [patchOperation({
    operationId: randomUUID(),
    field: "desc",
    base: "Base description",
    value: "Editor edit"
  })]
});
assert.ifError(editorPatchError);
assert.equal(editorPatch?.ok, true, "Editor's independent field operation was not accepted");

const { data: savedState, error: readError } = await admin
  .from("map_state")
  .select("payload,revision")
  .eq("id", "main")
  .single();
assert.ifError(readError);
assert.equal(savedState.payload.points[0].name, "Owner edit");
assert.equal(savedState.payload.points[0].desc, "Editor edit");
assert.equal(savedState.revision, 3, "Each accepted batch must increment revision");

const { error: conflictError } = await editorClient.rpc("apply_map_operations", {
  p_operations: [patchOperation({
    operationId: randomUUID(),
    field: "name",
    base: "Base name",
    value: "Conflicting editor value"
  })]
});
assert.ok(conflictError, "A stale same-field write unexpectedly succeeded");

const { data: afterConflict, error: afterConflictError } = await admin
  .from("map_state")
  .select("payload,revision")
  .eq("id", "main")
  .single();
assert.ifError(afterConflictError);
assert.equal(afterConflict.payload.points[0].name, "Owner edit", "A conflicting writer overwrote the accepted value");
assert.equal(afterConflict.revision, 3, "A rejected operation must not increment revision");

const { data: editorCanReadMap, error: editorReadError } = await editorClient
  .from("map_state")
  .select("id,revision")
  .eq("id", "main")
  .single();
assert.ifError(editorReadError);
assert.equal(editorCanReadMap.id, "main", "Approved editor cannot read the public map state");

const storagePath = `ci-smoke/${id}.png`;
const onePixelPng = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l2cAAAAASUVORK5CYII=",
  "base64"
);
const { error: uploadError } = await editorClient.storage
  .from("map-assets")
  .upload(storagePath, onePixelPng, { contentType: "image/png" });
assert.ifError(uploadError);

const { data: publicUrlData } = editorClient.storage.from("map-assets").getPublicUrl(storagePath);
const imageResponse = await fetch(publicUrlData.publicUrl);
assert.equal(imageResponse.status, 200, "Uploaded map asset was not publicly readable");
await imageResponse.arrayBuffer();

const { error: removeError } = await editorClient.storage.from("map-assets").remove([storagePath]);
assert.ifError(removeError);

let realtimeEvent = null;
let realtimeResolve = null;
let postgresChangesReadyResolve;
const postgresChangesReady = new Promise(resolve => {
  postgresChangesReadyResolve = resolve;
});
const channel = editorClient
  .channel(`atlas-ci-${id}`)
  .on("system", "*", payload => {
    if (payload?.extension === "postgres_changes" && payload?.status === "ok") {
      postgresChangesReadyResolve(payload);
    }
  })
  .on("postgres_changes", {
    event: "UPDATE",
    schema: "public",
    table: "map_state"
  }, payload => {
    realtimeEvent = payload;
    realtimeResolve?.(payload);
  });

const subscribeStatus = await new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error("Realtime subscription timed out")), 25000);
  channel.subscribe((status, error) => {
    if (status === "SUBSCRIBED") {
      clearTimeout(timer);
      resolve(status);
    } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
      clearTimeout(timer);
      reject(error || new Error(`Realtime subscription status: ${status}`));
    }
  });
});
assert.equal(subscribeStatus, "SUBSCRIBED");
console.log("Realtime WebSocket subscribed; waiting for postgres_changes readiness.");
await Promise.race([
  postgresChangesReady,
  new Promise((_, reject) => setTimeout(() => reject(new Error("Realtime postgres_changes readiness was not acknowledged")), 15000))
]);
console.log("Realtime postgres_changes extension ready.");

function waitForRealtimeEvent(timeoutMs, label) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      if (realtimeResolve === wrappedResolve) realtimeResolve = null;
      reject(new Error(`Realtime ${label} event timed out`));
    }, timeoutMs);
    const wrappedResolve = payload => {
      clearTimeout(timer);
      if (realtimeResolve === wrappedResolve) realtimeResolve = null;
      resolve(payload);
    };
    realtimeResolve = wrappedResolve;
  });
}

// First prove that the local Realtime service can deliver a table update at all.
// This separates a transport/publication problem from a problem inside the RPC.
const probePromise = waitForRealtimeEvent(15000, "direct table");
const probeTimestamp = new Date().toISOString();
const { error: probeError } = await admin
  .from("map_state")
  .update({ updated_at: probeTimestamp })
  .eq("id", "main");
assert.ifError(probeError);
const probeEvent = await probePromise;
assert.equal(new Date(probeEvent.new.updated_at).getTime(), new Date(probeTimestamp).getTime());
console.log("Realtime direct map_state update received.");

const operationRealtimePromise = waitForRealtimeEvent(15000, "operation RPC");
const { error: realtimePatchError } = await ownerClient.rpc("apply_map_operations", {
  p_operations: [patchOperation({
    operationId: randomUUID(),
    field: "desc",
    base: "Editor edit",
    value: "Realtime verified"
  })]
});
assert.ifError(realtimePatchError);

const received = await operationRealtimePromise;
assert.equal(received.new.payload.points[0].desc, "Realtime verified");
console.log("Realtime map operation update received.");
await editorClient.removeChannel(channel);
await ownerClient.auth.signOut();
await editorClient.auth.signOut();
await admin.auth.admin.deleteUser(editorId);
await admin.auth.admin.deleteUser(ownerId);

console.log("Supabase local smoke tests passed: Auth x2, granular merge, same-field conflict, Storage upload/read/delete, Realtime update.");
