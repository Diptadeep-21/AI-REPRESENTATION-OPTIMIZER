import Product
from "../models/Product";

import {
  getCurrentStore,
} from "../utils/getCurrentStore";

/*
 =====================================
 GET ALL PRODUCTS
 =====================================
*/

export const getAllProductsService = async (
  userId: string,
  options: { page?: number; limit?: number } = {}
) => {
  const store = await getCurrentStore(userId);
  const page = Math.max(1, options.page || 1);
  const limit = Math.min(200, Math.max(1, options.limit || 100));
  const skip = (page - 1) * limit;

  const [items, total] = await Promise.all([
    Product.find({ storeId: store._id })
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit),
    Product.countDocuments({ storeId: store._id }),
  ]);

  return {
    items,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    },
  };
};

/*
 =====================================
 CREATE PRODUCT
 =====================================
*/

export const createProductService =
  async (

    userId: string,

    productData: any
  ) => {

    const store =
      await getCurrentStore(
        userId
      );

    return await Product.create({

      ...productData,

      storeId:
        store._id,
    });
  };

  /*
 =====================================
 GET SINGLE PRODUCT
 =====================================
*/

export const getSingleProductService =
  async (

    userId: string,

    productId: string
  ) => {

    const store =
      await getCurrentStore(
        userId
      );

    const product =
      await Product.findOne({

        _id: productId,

        storeId:
          store._id,
      });

    if (!product) {

      throw new Error(
        "Product not found"
      );
    }

    return product;
  };