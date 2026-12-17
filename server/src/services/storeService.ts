import Store from "../models/Store";
import { validateAndNormalizeStoreUrl } from "../utils/ssrf";

export const createStoreService = async (userId: string, storeData: any) => {
  const existingStore = await Store.findOne({ owner: userId });
  if (existingStore) {
    throw new Error("Merchant already has a store");
  }

  const normalized = await validateAndNormalizeStoreUrl(
    storeData.shopifyDomain || storeData.storeUrl || ""
  );

  return await Store.create({
    storeName: storeData.storeName || normalized.hostname,
    shopifyDomain: normalized.hostname,
    accessToken: storeData.accessToken || "",
    isConnected: true,
    owner: userId,
  });
};

export const getAllStoresService = async (userId: string) => {
  return await Store.find({ owner: userId }).select("-accessToken");
};
