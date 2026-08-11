import { NextResponse } from "next/server";
import { getPublishMode, loadEnv } from "@repurpose/config";
import { CONTRACTS_VERSION, type HealthResponse } from "@repurpose/contracts";

export const dynamic = "force-dynamic";

export function GET() {
  const env = loadEnv();
  const body: HealthResponse = {
    status: "ok",
    version: env.APP_VERSION,
    publishMode: getPublishMode(),
    contractsVersion: CONTRACTS_VERSION,
  };
  return NextResponse.json(body);
}
