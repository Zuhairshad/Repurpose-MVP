import type { HttpClient } from "@repurpose/config";

import { META_GRAPH_BASE, META_GRAPH_VERSION, graphPostForm } from "./http";

export interface MetaSubscriptionRequest {
  object: string;
  fields: readonly string[];
}

/**
 * Register app-level Graph webhook subscriptions during provider installation.
 * App credentials stay in the form body, never the URL. The caller supplies
 * the reviewed object/field list so this adapter does not silently subscribe
 * to new data when Meta adds fields.
 */
export async function registerMetaSubscriptions(input: {
  http: HttpClient;
  appId: string;
  appSecret: string;
  callbackUrl: string;
  verifyToken: string;
  subscriptions: readonly MetaSubscriptionRequest[];
}): Promise<void> {
  const callback = new URL(input.callbackUrl);
  if (
    callback.protocol !== "https:" ||
    callback.username ||
    callback.password ||
    callback.hash ||
    (callback.port && callback.port !== "443")
  ) {
    throw new Error("Meta webhook callback must be credential-free HTTPS on port 443");
  }
  if (!input.verifyToken || input.subscriptions.length === 0) {
    throw new Error("Meta webhook verify token and subscriptions are required");
  }

  for (const subscription of input.subscriptions) {
    if (!/^[a-z_]+$/.test(subscription.object) || subscription.fields.length === 0) {
      throw new Error("Meta subscription object and fields are invalid");
    }
    const fields = [...new Set(subscription.fields)];
    if (fields.some((field) => !/^[a-z0-9_]+$/.test(field))) {
      throw new Error("Meta subscription object and fields are invalid");
    }
    const response = await graphPostForm<{ success?: boolean }>(
      input.http,
      `${META_GRAPH_BASE}/${META_GRAPH_VERSION}/${encodeURIComponent(input.appId)}/subscriptions`,
      {
        object: subscription.object,
        callback_url: callback.toString(),
        verify_token: input.verifyToken,
        fields: fields.join(","),
        access_token: `${input.appId}|${input.appSecret}`,
      },
    );
    if (response.success !== true) throw new Error("Meta subscription registration failed");
  }
}
