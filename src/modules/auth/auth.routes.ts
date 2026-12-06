// ─────────────────────────────────────────────────────────────────────────────
// src/modules/auth/auth.routes.ts — Routes du module Authentication
// ─────────────────────────────────────────────────────────────────────────────

import { Router } from "express";
import { AuthController } from "./auth.controller.js";
import { authenticate } from "../../middlewares/authenticate.js";
import { AppError } from "../../utils/errors.js";
import { rateLimit } from "../../middlewares/rateLimit.js";

const router = Router();

// ── Routes publiques ──────────────────────────────────────────────────────────
router.post("/register", (_req, _res, next) => {
  next(new AppError(
    410,
    "L'inscription Web passe par /player-auth/registrations et la vérification OTP.",
    "PLAYER_REGISTRATION_REQUIRED",
  ));
});
router.post("/login", rateLimit({ scope: "admin-login", limit: 20, windowMs: 60 * 60 * 1000 }), AuthController.login);
router.post("/refresh", AuthController.refresh);
router.post("/logout", AuthController.logout);
router.post("/verify-email", AuthController.verifyEmail);
router.post("/forgot-password", rateLimit({ scope: "admin-password-forgot", limit: 5, windowMs: 60 * 60 * 1000 }), AuthController.forgotPassword);
router.post("/reset-password", rateLimit({ scope: "admin-password-reset", limit: 10, windowMs: 60 * 60 * 1000 }), AuthController.resetPassword);

// ── Routes protégées ──────────────────────────────────────────────────────────
router.get("/me", authenticate, AuthController.getMe);
router.post("/change-password", authenticate, AuthController.changePassword);

export { router as authRouter };
