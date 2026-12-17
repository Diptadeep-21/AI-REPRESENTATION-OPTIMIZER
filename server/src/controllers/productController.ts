import { Response }
from "express";

import { asyncHandler }
from "../middleware/asyncHandler";

import {

  getAllProductsService,

  createProductService,

  getSingleProductService,

} from "../services/productService";

/*
 =====================================
 GET ALL PRODUCTS
 =====================================
*/

export const getAllProducts = asyncHandler(async (req: any, res: Response) => {
  const page = req.query.page ? Number(req.query.page) : 1;
  const limit = req.query.limit ? Number(req.query.limit) : 100;

  const result = await getAllProductsService(req.user._id, { page, limit });

  res.status(200).json({
    success: true,
    count: result.items.length,
    pagination: result.pagination,
    data: result.items,
  });
});

/*
 =====================================
 CREATE PRODUCT
 =====================================
*/

export const createProduct =
  asyncHandler(

    async (
      req: any,
      res: Response
    ) => {

      const product =
        await createProductService(

          req.user._id,

          req.body
        );

      res.status(201).json({

        success: true,

        data:
          product,
      });
    }
  );

  /*
 =====================================
 GET SINGLE PRODUCT
 =====================================
*/

export const getSingleProduct =
  asyncHandler(

    async (
      req: any,
      res: Response
    ) => {

      const product =
        await getSingleProductService(

          req.user._id,

          req.params.id
        );

      res.status(200).json({

        success: true,

        data:
          product,
      });
    }
  );

  