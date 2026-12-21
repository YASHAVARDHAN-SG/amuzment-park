import cors from "cors";
import express, { type ErrorRequestHandler } from "express";
import { getErrorDetails } from "./error-details.js";
import { apiRouter, handleStripeWebhook } from "./routes.js";

const webOrigin = process.env.WEB_ORIGIN ?? "http://localhost:5500";
export const app = express();

app.use(cors({ origin: webOrigin }));
app.post("/api/webhooks/stripe", express.raw({ type: "application/json" }), (req, res, next) => {
  void handleStripeWebhook(req, res).catch(next);
});
app.use(express.json({ limit: "32kb" }));
app.use("/api", apiRouter);

const errorHandler: ErrorRequestHandler = (error, _req, res, _next) => {
  console.error(JSON.stringify({
    level: "error",
    message: "API request failed",
    error: getErrorDetails(error)
  }));
  res.status(500).json({ error: "The server could not complete the request. Please try again." });
};
app.use(errorHandler);
