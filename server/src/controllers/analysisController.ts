import { Response }
from "express";

import Analysis
from "../models/Analysis";

import Product
from "../models/Product";

import { asyncHandler }
from "../middleware/asyncHandler";

import {
  analyzeProduct,
  compareBeforeAfterService,
}
from "../services/analysisService";

import AnalysisJob from "../models/AnalysisJob";
import { analysisJobQueue } from "../jobs/analysisJobQueue";

import {
  getCurrentStore,
}
from "../utils/getCurrentStore";

/*
 =====================================
 RUN PRODUCT ANALYSIS
 =====================================
*/

export const runProductAnalysis =
  asyncHandler(

    async (
      req: any,
      res: Response
    ) => {

      const productId =
        req.params.productId;

      const analysis =
        await analyzeProduct(

          req.user._id,

          productId
        );

      res.status(200).json({

        success: true,

        message:
          "Product analyzed successfully",

        data:
          analysis,
      });
    }
  );

/*
 =====================================
 RUN ANALYSIS FOR ALL PRODUCTS
 =====================================
*/

export const runAllProductAnalyses =
  asyncHandler(

    async (
      req: any,
      res: Response
    ) => {

      const store =
        await getCurrentStore(
          req.user._id
        );

      const products =
        await Product.find({

          storeId:
            store._id,
        });

      const results = [];

      for (const product of products) {

        try {

          const analysis =
            await analyzeProduct(

              req.user._id,

              product._id.toString()
            );

          results.push(
            analysis
          );

        } catch (error) {

          console.error(

            `Failed to analyze ${product.title}`,

            error
          );
        }
      }

      res.status(200).json({

        success: true,

        message:
          "All products analyzed successfully",

        total:
          results.length,

        data:
          results,
      });
    }
  );

/*
 =====================================
 GET LATEST PRODUCT ANALYSIS
 =====================================
*/

export const getProductAnalysis =
  asyncHandler(

    async (
      req: any,
      res: Response
    ) => {

      const productId =
        req.params.productId;

      const store =
        await getCurrentStore(
          req.user._id
        );

      const analysis =
        await Analysis.findOne({

          productId,

          storeId:
            store._id,
        })

        .populate("productId")

        .sort({
          createdAt: -1,
        });

      if (!analysis) {

        return res.status(404)
          .json({

            success: false,

            message:
              "Analysis not found",
          });
      }

      res.status(200).json({

        success: true,

        data:
          analysis,
      });
    }
  );

/*
 =====================================
 STORE OVERVIEW ANALYTICS
 =====================================
*/

export const getStoreOverview =
  asyncHandler(

    async (
      req: any,
      res: Response
    ) => {

      const store =
        await getCurrentStore(
          req.user._id
        );

      const totalProducts =
        await Product.countDocuments({

          storeId:
            store._id,
        });

      const analyses =
        await Analysis.find({

          storeId:
            store._id,
        });

      const totalAnalyses =
        analyses.length;

      const averageScore =

        totalAnalyses > 0

          ? analyses.reduce(

              (acc, item) =>

                acc +

                item.scores
                  .overallScore,

              0
            ) / totalAnalyses

          : 0;

      res.status(200).json({

        success: true,

        data: {

          totalProducts,

          totalAnalyses,

          averageScore:
            Math.round(
              averageScore
            ),
        },
      });
    }
  );

/*
 =====================================
 GET ALL ANALYSES
 =====================================
*/

export const getAllAnalyses =
  asyncHandler(

    async (
      req: any,
      res: Response
    ) => {

      const store =
        await getCurrentStore(
          req.user._id
        );

      const page = Math.max(1, Number(req.query.page) || 1);
      const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 50));
      const skip = (page - 1) * limit;

      const [analyses, total] = await Promise.all([
        Analysis.find({ storeId: store._id })
          .populate("productId")
          .sort({ createdAt: -1 })
          .skip(skip)
          .limit(limit),
        Analysis.countDocuments({ storeId: store._id }),
      ]);

      res.status(200).json({
        success: true,
        pagination: {
          page,
          limit,
          total,
          totalPages: Math.ceil(total / limit),
        },
        data: analyses,
      });
    }
  );

export const compareBeforeAfter = asyncHandler(async (req: any, res: Response) => {
  const { productId } = req.params;
  const { title, description, tags, vendor } = req.body || {};

  const result = await compareBeforeAfterService(req.user._id, productId, {
    title,
    description,
    tags,
    vendor,
  });

  res.status(200).json({
    success: true,
    message: "Before/after comparison completed",
    data: result,
  });
});

export const getProductSnapshots = asyncHandler(async (req: any, res: Response) => {
  const store = await getCurrentStore(req.user._id);
  const snapshots = await Analysis.find({
    productId: req.params.productId,
    storeId: store._id,
  })
    .sort({ version: -1, createdAt: -1 })
    .limit(20)
    .lean();

  res.status(200).json({
    success: true,
    data: snapshots,
  });
});

export const enqueueAnalysisJob = asyncHandler(async (req: any, res: Response) => {
  const store = await getCurrentStore(req.user._id);
  const idempotencyKey =
    (req.headers["idempotency-key"] as string) || req.body?.idempotencyKey;

  const { job, deduplicated } = await analysisJobQueue.enqueueStoreAnalysis({
    userId: req.user._id.toString(),
    storeId: store._id.toString(),
    idempotencyKey,
    productIds: Array.isArray(req.body?.productIds) ? req.body.productIds : undefined,
  });

  res.status(deduplicated ? 200 : 202).json({
    success: true,
    deduplicated,
    jobId: job.jobId,
    data: job,
  });
});

export const getAnalysisJobStatus = asyncHandler(async (req: any, res: Response) => {
  const store = await getCurrentStore(req.user._id);
  const job = await AnalysisJob.findOne({
    jobId: req.params.jobId,
    storeId: store._id,
  }).lean();

  if (!job) {
    return res.status(404).json({
      success: false,
      code: "NOT_FOUND",
      message: "Analysis job not found",
    });
  }

  res.status(200).json({ success: true, data: job });
});

export const resumeAnalysisJob = asyncHandler(async (req: any, res: Response) => {
  const store = await getCurrentStore(req.user._id);
  const existing = await AnalysisJob.findOne({
    jobId: req.params.jobId,
    storeId: store._id,
  }).lean();

  if (!existing) {
    return res.status(404).json({
      success: false,
      code: "NOT_FOUND",
      message: "Analysis job not found",
    });
  }

  const job = await analysisJobQueue.resumeJob(req.params.jobId);
  res.status(202).json({ success: true, jobId: job?.jobId, data: job });
});

export const streamAnalysisJob = async (req: any, res: Response) => {
  const store = await getCurrentStore(req.user._id);
  const job = await AnalysisJob.findOne({
    jobId: req.params.jobId,
    storeId: store._id,
  }).lean();

  if (!job) {
    return res.status(404).json({ success: false, code: "NOT_FOUND", message: "Job not found" });
  }

  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.flushHeaders?.();

  res.write(`data: ${JSON.stringify({ type: "snapshot", job })}\n\n`);

  if (["completed", "failed", "budget_exceeded"].includes(job.status)) {
    res.end();
    return;
  }

  const onProgress = (payload: any) => {
    res.write(`data: ${JSON.stringify(payload)}\n\n`);
    if (payload.type === "completed" || payload.type === "failed") {
      cleanup();
      res.end();
    }
  };

  const eventName = `progress:${req.params.jobId}`;
  analysisJobQueue.on(eventName, onProgress);

  const cleanup = () => {
    analysisJobQueue.off(eventName, onProgress);
  };
  req.on("close", cleanup);
};