import Product from "../models/Product";
import Store from "../models/Store";
import { fetchStoreCatalog } from "../integrations/shopifyService";
import { computeProductContentHash, normalizeProduct } from "../utils/normalizeProduct";

export const syncShopifyProductsService = async (userId: string) => {
  const store = await Store.findOne({ owner: userId });
  if (!store) {
    throw new Error("No connected store found");
  }

  const catalog = await fetchStoreCatalog(store.shopifyDomain, store.accessToken);

  store.policies = catalog.policies;
  store.lastSyncedAt = new Date();
  await store.save();

  let syncedCount = 0;
  let updatedCount = 0;
  let failedCount = 0;

  for (const rawProduct of catalog.products) {
    try {
      const normalized = normalizeProduct(rawProduct);
      const contentHash = computeProductContentHash(normalized);

      const existingProduct = await Product.findOne({
        "metadata.shopifyProductId": normalized.shopifyProductId,
        storeId: store._id,
      });

      if (existingProduct) {
        if (existingProduct.contentHash !== contentHash) {
          existingProduct.title = normalized.title;
          existingProduct.description = normalized.description;
          existingProduct.descriptionHtml = normalized.descriptionHtml;
          existingProduct.price = normalized.price;
          existingProduct.currency = normalized.currency;
          existingProduct.variants = normalized.variants;
          existingProduct.images = normalized.images;
          existingProduct.imageDetails = normalized.imageDetails;
          existingProduct.category = normalized.category;
          existingProduct.productType = normalized.productType;
          existingProduct.tags = normalized.tags;
          existingProduct.vendor = normalized.vendor;
          existingProduct.status = normalized.status;
          existingProduct.contentHash = contentHash;
          existingProduct.metadata = normalized.metadata;
          await existingProduct.save();
          updatedCount++;
        }
        continue;
      }

      await Product.create({
        storeId: store._id,
        handle: normalized.handle,
        title: normalized.title,
        description: normalized.description,
        descriptionHtml: normalized.descriptionHtml,
        price: normalized.price,
        currency: normalized.currency,
        variants: normalized.variants,
        images: normalized.images,
        imageDetails: normalized.imageDetails,
        category: normalized.category,
        productType: normalized.productType,
        tags: normalized.tags,
        vendor: normalized.vendor,
        status: normalized.status,
        jsonLd: normalized.jsonLd ?? null,
        contentHash,
        metadata: normalized.metadata,
      });

      syncedCount++;
    } catch (error) {
      failedCount++;
      console.error("Failed to ingest product:", error);
    }
  }

  return {
    mode: catalog.mode,
    emptyCatalog: catalog.emptyCatalog,
    totalFetched: catalog.products.length,
    syncedCount,
    updatedCount,
    failedCount,
    policies: catalog.policies,
  };
};
