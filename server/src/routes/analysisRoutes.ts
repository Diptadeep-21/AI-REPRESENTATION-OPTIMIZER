import express from "express";

import {

  runProductAnalysis,

  runAllProductAnalyses,

  getProductAnalysis,

  getStoreOverview,

  getAllAnalyses,

  compareBeforeAfter,

  getProductSnapshots,

  enqueueAnalysisJob,

  getAnalysisJobStatus,

  resumeAnalysisJob,

  streamAnalysisJob,

} from "../controllers/analysisController";

import {
  protect,
} from "../middleware/authMiddleware";

const router =
  express.Router();

/*
 =====================================
 RUN ALL PRODUCT ANALYSES
 =====================================
*/

router.post("/jobs", protect, enqueueAnalysisJob);
router.get("/jobs/:jobId", protect, getAnalysisJobStatus);
router.post("/jobs/:jobId/resume", protect, resumeAnalysisJob);
router.get("/jobs/:jobId/stream", protect, streamAnalysisJob);

router.post(
  "/run-all",

  protect,

  runAllProductAnalyses
);

/*
 =====================================
 STORE OVERVIEW
 =====================================
*/

router.get(
  "/store-overview",

  protect,

  getStoreOverview
);

/*
 =====================================
 ANALYZE SINGLE PRODUCT
 =====================================
*/

router.post(
  "/run/:productId",

  protect,

  runProductAnalysis
);

router.post(
  "/compare/:productId",

  protect,

  compareBeforeAfter
);

router.get(
  "/snapshots/:productId",

  protect,

  getProductSnapshots
);

/*
 =====================================
 GET ALL ANALYSES
 =====================================
*/

router.get(
  "/",

  protect,

  getAllAnalyses
);

/*
 =====================================
 GET SINGLE PRODUCT ANALYSIS
 =====================================
*/

router.get(
  "/:productId",

  protect,

  getProductAnalysis
);

export default router;