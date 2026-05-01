import "dotenv/config";
import cors from "cors";
import express from "express";
import { getProgramFilterOptions, recommendPrograms, recommendationRequestSchema } from "./recommendations";

const app = express();
const port = Number(process.env.PORT ?? 3001);

app.use(cors());
app.use(express.json());

app.get("/api/health", (_request, response) => {
  response.json({ ok: true, service: "unimatch-api" });
});

app.get("/api/program-filters", async (_request, response, next) => {
  try {
    response.json(await getProgramFilterOptions());
  } catch (error) {
    next(error);
  }
});

app.post("/api/recommendations", async (request, response, next) => {
  try {
    const payload = recommendationRequestSchema.parse(request.body);
    const recommendations = await recommendPrograms(payload);
    response.json({ recommendations });
  } catch (error) {
    next(error);
  }
});

app.use((error: unknown, _request: express.Request, response: express.Response, _next: express.NextFunction) => {
  if (error && typeof error === "object" && "issues" in error) {
    response.status(400).json({ error: "Invalid request", details: error });
    return;
  }

  console.error(error);
  response.status(500).json({ error: "Recommendation service failed" });
});

app.listen(port, () => {
  console.log(`UniMatch API listening on http://localhost:${port}`);
});
