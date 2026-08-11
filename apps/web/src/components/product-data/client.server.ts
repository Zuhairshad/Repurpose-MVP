import { getProductDataSource } from "@repurpose/config";
import type { ProductDataClient, ProductResult } from "./types";

const productDataSource = getProductDataSource();

class ProductApiUnavailableError extends Error {
  constructor() {
    super("Product API contracts and /api/product handlers are not available in contracts v1.");
    this.name = "ProductApiUnavailableError";
  }
}

class HttpProductDataClient implements ProductDataClient {
  private unavailable(): never {
    throw new ProductApiUnavailableError();
  }

  getSession = async () => this.unavailable();
  getOnboarding = async () => this.unavailable();
  listConnections = async () => this.unavailable();
  listWorkflows = async () => this.unavailable();
  getWorkflow = async (_id: string) => this.unavailable();
  listContent = async () => this.unavailable();
  getContent = async (_id: string) => this.unavailable();
  listSchedule = async () => this.unavailable();
  listClips = async () => this.unavailable();
  listTemplates = async () => this.unavailable();
  getTemplate = async (_id: string) => this.unavailable();
  listActivity = async () => this.unavailable();
  listTeam = async () => this.unavailable();
  getSecurity = async () => this.unavailable();
  getPrivacy = async () => this.unavailable();
  getUsage = async () => this.unavailable();
  getAdmin = async () => this.unavailable();
}

export async function getProductDataClient(): Promise<ProductDataClient> {
  if (productDataSource === "mock") {
    const { MockProductDataClient } = await import("./mock-client.server");
    return new MockProductDataClient();
  }
  return new HttpProductDataClient();
}

export async function readProductData<T>(read: (client: ProductDataClient) => Promise<T>): Promise<ProductResult<T>> {
  try {
    const client = await getProductDataClient();
    return { ok: true, data: await read(client) };
  } catch (error) {
    return {
      ok: false,
      reason: error instanceof Error ? error.message : "Product data is unavailable.",
    };
  }
}
