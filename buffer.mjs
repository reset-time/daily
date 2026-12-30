import { xLength } from "./brief.mjs";

const target = "resettimedaily";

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
    matches.push(...channels.filter(isTarget));
  }
  if (matches.length !== 1) throw Error("Expected exactly one X channel for @ResetTimeDaily.");
  const channel = matches[0];
  if (channel.isDisconnected || channel.isLocked || channel.isQueuePaused)
    throw Error("@ResetTimeDaily is disconnected, locked or paused.");

  return async (text) => {
    if (!text || xLength(text) > 280) throw Error("Invalid X post");
    const { createPost } = await query(`mutation Publish($input: CreatePostInput!) {
      createPost(input: $input) {
        ... on PostActionSuccess { post { id status } }
        ... on MutationError { message }
      }
    }`, { input: { channelId: channel.id, text, schedulingType: "automatic", mode: "shareNow" } });
    const post = createPost?.post;
    if (!post?.id || !post.status || ["error", "failed", "draft"].includes(post.status))
      throw Error("Buffer did not confirm the submission. Inspect Buffer before retrying.");
    return `Buffer accepted ${post.id} for @ResetTimeDaily. Status ${post.status}.`;
  };
}
