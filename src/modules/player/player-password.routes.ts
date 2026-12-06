import { Router, type RequestHandler } from "express";
import { z } from "zod";
import { rateLimit } from "../../middlewares/rateLimit.js";
import { sendSuccess } from "../../utils/response.js";
import { PlayerPasswordService } from "./player-password.service.js";

const router = Router();
const asyncRoute = (handler: RequestHandler): RequestHandler => (req, res, next) => {
  Promise.resolve(handler(req, res, next)).catch(next);
};

router.post(
  "/forgot",
  rateLimit({ scope: "player-password-forgot", limit: 5, windowMs: 60 * 60 * 1000 }),
  asyncRoute(async (req, res) => {
    const input = z.object({ email: z.string().email().trim().toLowerCase() }).parse(req.body);
    sendSuccess(res, await PlayerPasswordService.forgot(input.email));
  }),
);
router.post(
  "/verify",
  rateLimit({ scope: "player-password-verify", limit: 20, windowMs: 60 * 60 * 1000 }),
  asyncRoute(async (req, res) => {
    const input = z.object({ resetId: z.string(), code: z.string() }).parse(req.body);
    sendSuccess(res, await PlayerPasswordService.verify(input.resetId, input.code));
  }),
);
router.post(
  "/reset",
  rateLimit({ scope: "player-password-reset", limit: 10, windowMs: 60 * 60 * 1000 }),
  asyncRoute(async (req, res) => {
    const input = z.object({
      resetGrant: z.string().min(1),
      newPassword: z.string(),
      confirmPassword: z.string(),
    }).parse(req.body);
    await PlayerPasswordService.reset(input.resetGrant, input.newPassword, input.confirmPassword);
    sendSuccess(res, null);
  }),
);

export { router as playerPasswordRouter };
