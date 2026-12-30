import { xLength } from "./brief.mjs";

const target = "resettimedaily";

// A single small PNG can be sent in the creation request. No asset read scope or URL polling.
async function uploadChart(request, key, organization, bytes) {
  if (!Buffer.isBuffer(bytes) || bytes.length > 4_900_000 ||
      bytes.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a") throw Error("Expected a PNG chart.");
  const b64 = (s) => Buffer.from(s).toString("base64");
  const r = await request("https://uploads.buffer.com/uploads", {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(25_000),
    headers: { Authorization: "Bearer " + key, "Tus-Resumable": "1.0.0",
      "Content-Type": "application/offset+octet-stream", "Upload-Length": String(bytes.length),
      "Upload-Metadata": "filename " + b64("reset-time.png") + ",organizationId " + b64(organization) },
    body: bytes,
  });
  if (r.status !== 201) throw Error("Buffer chart upload HTTP " + r.status);
  const asset = await r.json();
  if (!asset.id || asset.type !== "image" || asset.mimeType !== "image/png" || asset.status !== "ready")
    throw Error("Buffer chart is not ready.");
  return asset.id;
}

function isTarget(channel) {
  const handle = channel.name?.replace(/^@/, "").toLowerCase();
  if (channel.service !== "twitter" || handle !== target || !channel.id) return false;
  if (channel.externalLink) {
    const match = /^(?:https?:\/\/)?(?:www\.)?(?:x|twitter)\.com\/@?([\w]+)\/?$/i.exec(channel.externalLink);
    if (match?.[1].toLowerCase() !== target) return false;
  }
  return true;
}

export async function connectX(key, request = fetch) {
  if (!key) throw Error("Missing Buffer key");
  async function query(operation, variables = {}) {
    const response = await request("https://api.buffer.com", {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(20_000),
      headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
      body: JSON.stringify({ query: operation, variables }),
    });
    if (!response.ok) throw Error("Buffer HTTP " + response.status);
    const result = await response.json();
    if (result.errors?.length || !result.data) throw Error("Buffer request failed. Check permissions and channel.");
    return result.data;
  }

  const { account } = await query("query { account { organizations { id } } }");
  const matches = [];
  for (const { id } of account.organizations) {
    const { channels } = await query(`query Channels($input: ChannelsInput!) {
      channels(input: $input) { id name service externalLink isDisconnected isLocked isQueuePaused }
    }`, { input: { organizationId: id } });
    matches.push(...channels.filter(isTarget).map((channel) => ({ ...channel, organization: id })));
  }
  if (matches.length !== 1) throw Error("Expected exactly one X channel for @ResetTimeDaily.");
  const channel = matches[0];
  if (channel.isDisconnected || channel.isLocked || channel.isQueuePaused)
    throw Error("@ResetTimeDaily is disconnected, locked or paused.");

  const send = async (text, image) => {
    if (!text || xLength(text) > 280) throw Error("Invalid X post");
    const input = { channelId: channel.id, text, schedulingType: "automatic", mode: "shareNow" };
    if (image) {
      try {
        const id = await send.upload(image);
        input.assets = [{ image: { id } }];
      } catch {
        // Only the pre-publication upload can fall back. Never repeat createPost.
        console.warn("Buffer could not attach the PNG. Sending the report link and figures.");
      }
    }
    const { createPost } = await query(`mutation Publish($input: CreatePostInput!) {
      createPost(input: $input) {
        ... on PostActionSuccess { post { id status } }
        ... on MutationError { message }
      }
    }`, { input });
    const post = createPost?.post;
    if (!post?.id || !post.status || ["error", "failed", "draft"].includes(post.status))
      throw Error("Buffer did not confirm the submission. Inspect Buffer before retrying.");
    return `Buffer accepted ${post.id} for @ResetTimeDaily. Status ${post.status}.`;
  };
  send.upload = (image) => uploadChart(request, key, channel.organization, image);
  return send;
}
