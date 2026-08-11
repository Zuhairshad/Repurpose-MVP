import { getPublishMode, loadEnv } from "@repurpose/config";
import { CONTRACTS_VERSION, type HealthResponse } from "@repurpose/contracts";
import { withApi } from "@/lib/api/withApi";

export const dynamic = "force-dynamic";

export const GET = withApi<unknown, HealthResponse>(() => {
  const env = loadEnv();
  return {
    status: "ok",
    version: env.APP_VERSION,
    publishMode: getPublishMode(),
    contractsVersion: CONTRACTS_VERSION,
  };
});
